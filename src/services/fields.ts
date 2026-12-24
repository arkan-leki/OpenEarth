import * as maplibregl from 'maplibre-gl';
import { Box, FIELDS, Field, FieldId, modelNumbers } from './forecast';
import { Numbers, RadarReply, run } from './radarTiles';
import { RainAnswer, RainSource, rainReady, rainState } from './rainTiles';
import { sampler } from './sampler';

/** Forecast fields and rain for the page: kept here, but worked out and painted in the workers. */
const fields = new Map<string, Field>();
const loading = new Map<string, Promise<Field>>();
const FIELDS_MAX = 40;

const keyOf = (id: FieldId, time: number, box: Box) => [id, time, box.west, box.south, box.east, box.north, box.cols].join('_');
function once(key: string, make: () => Promise<Field>): Promise<Field> {
  const known = fields.get(key);
  if (known) return Promise.resolve(known);
  let job = loading.get(key);
  if (!job) {
    job = make().finally(() => loading.delete(key));
    loading.set(key, job);
  }
  return job;
}
export const loadField = (id: FieldId, time: number, box: Box): Promise<Field> => {
  const key = keyOf(id, time, box);
  return once(key, () => makeField(key, id, time, box, true));
};

/** The whole Earth in coarse numbers. */
const WORLD: Box = { west: -180, east: 180, south: -85, north: 85, cols: 480, rows: 227 };
const worldKey = (id: FieldId, time: number) => `${keyOf(id, time, WORLD)}_world`;
export const loadWorld = (id: FieldId, time: number): Promise<Field> => {
  const key = worldKey(id, time);
  // Rain and cloud as the model has them: the satellites that correct them take much longer.
  return once(key, () => makeField(key, id, time, WORLD, false));
};

let partial = 0;
async function makeField(wanted: string, id: FieldId, time: number, box: Box, corrected: boolean): Promise<Field> {
  let key = wanted;
  let grids: Float32Array[];
  if (id === 'precipitation') {
    const past = corrected && time <= Date.now();
    if (past) await rainReady().catch(() => {});
    const reply = await run({ type: 'precipitation', time, box, corrected: past, state: rainState() });
    grids = reply.grids ?? [];
    // A source that did not answer gets another chance next time: keep this one under a name of its own.
    if (!reply.whole) key = `${wanted}_part${partial++}`;
  } else grids = await modelNumbers(id, time, box);
  const raw = sampler(box, grids);
  const field: Field = {
    key, id, time, box, grids, raw,
    value: (lon, lat) => {
      const v = raw(lon, lat);
      return v && FIELDS[id].value(v);
    }
  };
  fields.set(key, field);
  if (fields.size > FIELDS_MAX) fields.delete(fields.keys().next().value as string);
  return field;
}

const numbersOf = ({ id, time, box, grids }: Field): Numbers => ({ id, time, box, grids });
const drawn = ({ bitmap }: RadarReply) => {
  if (!bitmap) throw new Error('empty tile');
  return { data: bitmap };
};
const placeOf = (z: string, x: string, y: string) => ({ z: Number(z), x: Number(x), y: Number(y) });

const FORECAST = 'fcst';
const RAIN = 'rain';
let registered = false;
export function registerFields(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(FORECAST, async ({ url }, abort) => {
    const [key, z, x, y] = url.slice(FORECAST.length + 3).split('/');
    const field = fields.get(key);
    if (!field) throw new Error('forecast no longer loaded');
    const world = fields.get(worldKey(field.id, field.time));
    const behind = world && world !== field ? numbersOf(world) : null;
    return drawn(await run({ type: 'paint', field: numbersOf(field), behind, ...placeOf(z, x, y) }, abort.signal));
  });
  maplibregl.addProtocol(RAIN, async ({ url }, abort) => {
    const [kind, key, z, x, y] = url.slice(RAIN.length + 3).split('/');
    const at = placeOf(z, x, y);
    const state = rainState();
    if (kind !== 'model') return drawn(await run({ type: 'rain', source: { kind: kind as RainSource['kind'], time: Number(key) }, state, ...at }, abort.signal));
    const field = models.get(key);
    if (!field) throw new Error('forecast no longer loaded');
    return drawn(await run({ type: 'rain-model', field: numbersOf(field), state, ...at }, abort.signal));
  });
}
export const forecastTiles = (field: Field): string => `${FORECAST}://${field.key}/{z}/{x}/{y}`;

const raster = (tiles: string, tileSize: number, maxzoom: number): maplibregl.RasterSourceSpecification => ({ type: 'raster', tiles: [tiles], tileSize, maxzoom });
export const measuredRain = ({ kind, time }: RainSource) =>
  raster(`${RAIN}://${kind}/${time}/{z}/{x}/{y}`, kind === 'radar' ? 512 : 256, kind === 'radar' ? 7 : 6);
const models = new Map<string, Field>();
export function modelRain(field: Field) {
  models.set(field.key, field);
  if (models.size > 6) models.delete(models.keys().next().value as string);
  return raster(`${RAIN}://model/${field.key}/{z}/{x}/{y}`, 512, 6);
}

/** Rain at one place, and who says so. */
export async function rainAt(lon: number, lat: number, time: number, model: Field | null): Promise<RainAnswer | null> {
  await rainReady();
  return (await run({ type: 'rain-at', lon, lat, time, model: model?.raw(lon, lat) ?? null, state: rainState() })).rain ?? null;
}
