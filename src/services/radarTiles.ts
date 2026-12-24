import * as maplibregl from 'maplibre-gl';
import type { Box, FieldId } from './forecast';
import type { WeatherKind } from './radarClassify';
import type { RainAnswer, RainSource, RainState } from './rainTiles';

/**
 * Radar weather as map tiles: only what is on screen is downloaded, and zooming in asks the
 * satellites for that smaller area at full detail (about 1 km).
 */
export interface Reading {
  kind: WeatherKind;
  /** Cloud-top height above sea level; null when there is no cloud. */
  metres: number | null;
  /** At night: the fog picture shows water droplets near the ground, so fog or low cloud. */
  droplets: boolean;
}
/**
 * 'live' is the picture of all satellites together; 'live-beyond' only the part Meteosat cannot see.
 * 'weather-night' is the weather with its clouds dimmed where it is dark; 'night' is the ground,
 * and 'night-shade' only its darkness, to lie over the coloured forecast maps. 'snow' is snow lying
 * on the ground, 'snow-day' the same for the daily photo.
 */
export type RadarLayer = 'live' | 'live-beyond' | 'weather' | 'weather-night' | 'night' | 'night-shade' | 'snow' | 'snow-day';
/** The numbers of a forecast field, without its helpers, as a worker gets them. */
export interface Numbers {
  id: FieldId;
  time: number;
  box: Box;
  grids: Float32Array[];
}
interface At {
  z: number;
  x: number;
  y: number;
}
export type Job =
  | ({ type: RadarLayer; time: number } & At)
  | { type: 'identify'; lon: number; lat: number; time: number }
  | { type: 'snow-at'; lon: number; lat: number; time: number }
  | ({ type: 'rain'; source: RainSource; state: RainState } & At)
  | ({ type: 'rain-model'; field: Numbers; state: RainState } & At)
  | { type: 'rain-at'; lon: number; lat: number; time: number; model: number[] | null; state: RainState }
  | ({ type: 'paint'; field: Numbers; behind: Numbers | null } & At)
  /** Rain and cloud numbers: the model alone, or for past hours corrected by satellites. */
  | { type: 'precipitation'; time: number; box: Box; corrected: boolean; state: RainState };
export type RadarRequest = (Job & { id: number }) | { type: 'abort'; id: number };
export interface RadarReply {
  id: number;
  bitmap?: ImageBitmap;
  packed?: Blob;
  /** False when a satellite did not answer: show it, but do not keep it. */
  whole?: boolean;
  reading?: Reading;
  snow?: number | null;
  rain?: RainAnswer | null;
  grids?: Float32Array[];
  error?: string;
}

/** What the two Meteosats and MTG can see, west/south/east/north. */
export const RADAR_BOUNDS: [number, number, number, number] = [-70, -70, 116, 70];
export const RADAR_MAX_ZOOM = 7;

const waiting = new Map<number, (reply: RadarReply) => void>();
const workers: Worker[] = [];
let nextId = 0;
/** Two draw pictures; the third unpacks forecast files, which would hold the pictures up for seconds. */
const PAINTERS = 2;
const NUMBERS = PAINTERS;

function workerFor(job: Job, id: number): Worker {
  let n = id % PAINTERS;
  if (job.type === 'precipitation') n = NUMBERS;
  // Tiles judged by the same radar pictures go to the same worker, which remembers its verdict.
  else if (job.type === 'rain' || job.type === 'rain-model') {
    const up = Math.max(0, job.z - 6);
    n = ((job.x >> up) + (job.y >> up)) % PAINTERS;
  }
  let worker = workers[n];
  if (!worker) {
    worker = workers[n] = new Worker(new URL('./radarTiles.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<RadarReply>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  return worker;
}

/** Heavy work happens in workers, so that the page itself never stands still. */
export function run(job: Job, signal?: AbortSignal): Promise<RadarReply> {
  const id = nextId++;
  const worker = workerFor(job, id);
  return new Promise((resolve, reject) => {
    waiting.set(id, (reply) => (reply.error ? reject(new Error(reply.error)) : resolve(reply)));
    signal?.addEventListener('abort', () => worker.postMessage({ type: 'abort', id }));
    worker.postMessage({ ...job, id });
  });
}

/** Finished live tiles, oldest first: enough for a 24-frame loop on a large screen. */
const packed = new Map<string, Blob>();
const PACKED_MAX = 200;

const pending = new Map<string, Promise<Blob>>();

const jobOf = (url: string): Extract<Job, { type: RadarLayer }> => {
  const [type, time, z, x, y] = url.slice('radarwx://'.length).split('/');
  return { type: type as RadarLayer, time: Number(time), z: Number(z), x: Number(x), y: Number(y) };
};

function packedTile(url: string, signal?: AbortSignal): Promise<Blob> {
  const ready = packed.get(url);
  if (ready) return Promise.resolve(ready);
  const started = pending.get(url);
  if (started) return started;
  const job = run(jobOf(url), signal)
    .then(({ packed: blob, whole }) => {
      if (!blob) throw new Error('empty tile');
      if (whole) packed.set(url, blob);
      if (packed.size > PACKED_MAX) packed.delete(packed.keys().next().value as string);
      return blob;
    })
    .finally(() => pending.delete(url));
  pending.set(url, job);
  return job;
}

/** Get a later frame of the loop ready while the current one is on screen. */
export function prepareLive(time: number, tiles: Array<{ z: number; x: number; y: number }>): void {
  for (const { z, x, y } of tiles) packedTile(`radarwx://live/${time}/${z}/${x}/${y}`).catch(() => {});
}

// ---- One full cover first, then the detail ---------------------------------------------------------
/**
 * One small picture of the whole Earth is quick. It fills every part of the view whose sharp tile
 * is not in yet; MapLibre exchanges each piece in place as soon as its detail arrives.
 */
const COVER = '0/0/0';
let cover: { time: number; ready: Promise<ImageBitmap> } | null = null;
/** Clouds move little in this time: such a cover will do until the sharp tiles are in. */
const NEAR = 35 * 60_000;
const covers = (time: number) => cover !== null && Math.abs(cover.time - time) <= NEAR;
export function prepareCover(time: number): void {
  if (covers(time)) return;
  const old = cover;
  const ready = packedTile(`radarwx://live/${time}/${COVER}`).then((blob) => createImageBitmap(blob));
  cover = { time, ready };
  ready.catch(() => {
    if (cover?.ready === ready) cover = null;
  });
  old?.ready.then((bitmap) => bitmap.close()).catch(() => {});
}

/** The part of the cover under a tile, enlarged by the map itself. */
async function fromCover(url: string): Promise<ImageBitmap | null> {
  const { time, z, x, y } = jobOf(url);
  if (!cover || !covers(time)) return null;
  const whole = await cover.ready;
  const side = whole.width / 2 ** z;
  return createImageBitmap(whole, x * side, y * side, side, side);
}

/** Sharp tiles on their way while a piece of the cover stands in for them. */
const arriving = new Map<string, { sharp: Promise<Blob>; stop: AbortController }>();
export const isSharp = (time: number): boolean => {
  for (const url of arriving.keys()) if (jobOf(url).time === time) return false;
  return true;
};
/** Asked again this soon, MapLibre meets the sharp tile on its way. */
const SOON = 250;
const RETRY = 20_000;
const later = (ms: number) => new Date(Date.now() + ms);
/** A tile that was provisional keeps its old end date unless it gets a new one. */
const FINAL = 86_400_000;

async function livePicture(url: string, signal: AbortSignal): Promise<{ data: ImageBitmap; expires: Date }> {
  const sharp = async (blob: Promise<Blob>) => ({ data: await createImageBitmap(await blob), expires: later(FINAL) });
  const known = arriving.get(url);
  if (known) {
    const stop = () => {
      known.stop.abort();
      arriving.delete(url);
    };
    signal.addEventListener('abort', stop);
    try {
      return await sharp(known.sharp);
    } catch (err) {
      const standIn = signal.aborted ? null : await fromCover(url).catch(() => null);
      if (!standIn) throw err;
      return { data: standIn, expires: later(RETRY) };
    } finally {
      signal.removeEventListener('abort', stop);
      arriving.delete(url);
    }
  }
  if (packed.has(url) || !covers(jobOf(url).time)) return sharp(packedTile(url, signal));
  const stop = new AbortController();
  const detail = packedTile(url, stop.signal);
  const early = fromCover(url).then((data) => {
    if (!data) throw new Error('no cover');
    return { data, expires: later(SOON) };
  });
  const cancel = () => stop.abort();
  signal.addEventListener('abort', cancel);
  const first = await Promise.any([sharp(detail).then((r) => ({ ...r, sharp: true })), early.then((r) => ({ ...r, sharp: false }))]).finally(() =>
    signal.removeEventListener('abort', cancel)
  );
  if (!first.sharp && !signal.aborted) {
    const entry = { sharp: detail, stop };
    arriving.set(url, entry);
    // The tile may have left the screen before asking again: do not wait for it for ever.
    detail.catch(() => {}).then(() => setTimeout(() => arriving.get(url) === entry && arriving.delete(url), 3_000));
  }
  return { data: first.data, expires: first.expires };
}

let registered = false;
export function registerRadarTiles(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol('radarwx', async ({ url }, abort) => {
    if (url.startsWith('radarwx://live/')) return livePicture(url, abort.signal);
    if (url.startsWith('radarwx://live')) return { data: await createImageBitmap(await packedTile(url, abort.signal)) };
    return { data: (await run(jobOf(url), abort.signal)).bitmap };
  });
}

export const radarTileUrl = (type: RadarLayer, frame: Date): string =>
  `radarwx://${type}/${frame.getTime()}/{z}/{x}/{y}`;

export async function identifyWeather(lon: number, lat: number, frame: Date): Promise<Reading | null> {
  return (await run({ type: 'identify', lon, lat, time: frame.getTime() })).reading ?? null;
}

/** When snow was last seen lying there, in ms, or null. */
export async function snowOnGround(lon: number, lat: number, time: number): Promise<number | null> {
  return (await run({ type: 'snow-at', lon, lat, time })).snow ?? null;
}
