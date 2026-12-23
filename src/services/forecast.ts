import * as maplibregl from 'maplibre-gl';
import { ecmwfGrids } from './ecmwf';
import { joinRain } from './joinedRain';
import { NIGHT_LIGHT, darkness } from './radarClassify';
import { RAIN, snowColour } from './rainTiles';

/**
 * Forecast maps from the Canadian global model (GDPS, 15 km, ten days ahead). Rain and cloud come
 * from the European model instead, joined with satellites for hours that have passed.
 *
 * The weather service hands out the numbers themselves, not pictures, for any box of the world.
 * One download per quantity covers the view and a margin, so panning and zooming are free, city
 * values are exact, and the colours are ours.
 */
const SERVICE = 'https://geo.weather.gc.ca/geomet';
const PROTOCOL = 'fcst';
export const FORECAST_CREDIT = 'Environment and Climate Change Canada, GDPS 15 km';

export type FieldId =
  | 'precipitation' | 'wind-speed' | 'wind-gusts' | 'temperature' | 'feels-like'
  | 'humidity' | 'dew-point' | 'wet-bulb' | 'pressure';

type Stop = [value: number, colour: string];

export interface FieldDef {
  id: FieldId;
  about: string;
  quantity: 'rain' | 'speed' | 'temperature' | 'percent' | 'pressure';
  /** Model layers to download; `value` gets one number from each. */
  layers: string[];
  value: (v: number[]) => number;
  stops: Stop[];
  /** Values named on the colour bar. */
  ticks: number[];
}

const TEMPERATURE: Stop[] = [
  [-50, '#e8e4f4'], [-40, '#b79bd8'], [-30, '#8a5cc0'], [-20, '#55309a'], [-10, '#3f51b0'], [0, '#3f8fd0'],
  [6, '#49bcc0'], [12, '#74cc84'], [18, '#c5dc6a'], [23, '#f3d95c'], [28, '#f5a840'], [34, '#ea5f30'],
  [40, '#c42a30'], [46, '#821c38'], [52, '#48102c']
];
const WIND: Stop[] = [
  [0, '#5a4aa0'], [12, '#5268b8'], [25, '#4a92c8'], [38, '#56b8a8'], [50, '#96cc74'], [62, '#ecd860'],
  [78, '#ee9a48'], [95, '#d85048'], [115, '#a02c58'], [140, '#5c1c48']
];
const KMH = 3.6;

/** Stull 2011: wet-bulb temperature from air temperature and relative humidity. */
const wetBulb = (t: number, rh: number) =>
  t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(t + rh) - Math.atan(rh - 1.676331) +
  0.00391838 * rh ** 1.5 * Math.atan(0.023101 * rh) - 4.686035;
/** Steadman: how warm the air feels with its humidity and wind (m/s). */
const apparent = (t: number, rh: number, wind: number) =>
  t + 0.33 * (rh / 100) * 6.105 * Math.exp((17.27 * t) / (237.7 + t)) - 0.7 * wind - 4;

const T = 'AirTemp_2m';
const RH = 'RelativeHumidity_2m';
export const FIELDS: Record<FieldId, FieldDef> = {
  precipitation: {
    id: 'precipitation', about: 'Rain, snow and cloud. Past hours: satellites and model joined. Coming hours: the forecast.', quantity: 'rain',
    layers: [] /* see rainField */, value: ([rate]) => rate * 3600,
    stops: RAIN.map(([rate, rgb]) => [rate, `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`]),
    ticks: [] // drawn by the radar map's own scale
  },
  'wind-speed': {
    id: 'wind-speed', about: 'Average wind speed 10 m above the ground.', quantity: 'speed',
    layers: ['WindSpeed_10m', 'WindDir_10m'], value: ([u, v]) => Math.hypot(u, v) * KMH, stops: WIND,
    ticks: [0, 20, 40, 60, 80, 100, 120]
  },
  'wind-gusts': {
    id: 'wind-gusts', about: 'Strongest short gusts 10 m above the ground.', quantity: 'speed',
    layers: ['WindGust_10m'], value: ([g]) => g * KMH, stops: WIND, ticks: [0, 20, 40, 60, 80, 100, 120]
  },
  temperature: {
    id: 'temperature', about: 'Air temperature 2 m above the ground.', quantity: 'temperature',
    layers: [T], value: ([t]) => t, stops: TEMPERATURE, ticks: [-30, -20, -10, 0, 10, 20, 30, 40, 50]
  },
  'feels-like': {
    id: 'feels-like', about: 'How warm it feels, from temperature, humidity and wind.', quantity: 'temperature',
    layers: [T, RH, 'WindSpeed_10m'], value: ([t, rh, w]) => apparent(t, rh, w), stops: TEMPERATURE,
    ticks: [-30, -20, -10, 0, 10, 20, 30, 40, 50]
  },
  humidity: {
    id: 'humidity', about: 'Relative humidity 2 m above the ground.', quantity: 'percent',
    layers: [RH], value: ([rh]) => Math.min(100, rh),
    stops: [[0, '#8a4a24'], [20, '#c98a4c'], [40, '#ecd9a4'], [55, '#d8e6d0'], [70, '#86c8c8'], [85, '#3f8fc0'], [100, '#254a98']],
    ticks: [0, 20, 40, 60, 80, 100]
  },
  'dew-point': {
    id: 'dew-point', about: 'Temperature at which dew forms: above 20° feels sticky.', quantity: 'temperature',
    layers: ['DewPoint_2m'], value: ([d]) => d, stops: TEMPERATURE, ticks: [-30, -20, -10, 0, 10, 20, 30]
  },
  'wet-bulb': {
    id: 'wet-bulb', about: 'Heat stress: above about 31° the body can no longer cool itself.', quantity: 'temperature',
    layers: [T, RH], value: ([t, rh]) => wetBulb(t, Math.min(100, rh)), stops: TEMPERATURE,
    ticks: [-30, -20, -10, 0, 10, 20, 30]
  },
  pressure: {
    id: 'pressure', about: 'Air pressure at sea level, with isobars every 4 hPa.', quantity: 'pressure',
    layers: ['Pressure_MSL'], value: ([p]) => p / 100,
    stops: [[960, '#26307c'], [975, '#2f62b4'], [988, '#4aa8cc'], [1000, '#a4dce0'], [1010, '#f2f0ea'], [1020, '#eeb898'], [1032, '#d8604c'], [1045, '#a02430'], [1060, '#5c1428']],
    ticks: [970, 985, 1000, 1015, 1030, 1045]
  }
};

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Colours for a scale, looked up by position in its range. Rain spreads small amounts out. */
const LUT = 512;
const scalePos = (def: FieldDef, value: number) => {
  const lo = def.stops[0][0];
  const hi = def.stops[def.stops.length - 1][0];
  return def.quantity === 'rain'
    ? Math.log(Math.max(value, lo) / lo) / Math.log(hi / lo)
    : (value - lo) / (hi - lo);
};
const luts = new Map<FieldId, Uint8ClampedArray>();
function lutOf(def: FieldDef): Uint8ClampedArray {
  let lut = luts.get(def.id);
  if (lut) return lut;
  lut = new Uint8ClampedArray(LUT * 3);
  const at = def.stops.map(([v]) => scalePos(def, v));
  const colours = def.stops.map(([, c]) => rgbOf(c));
  for (let n = 0, s = 1; n < LUT; n++) {
    const pos = n / (LUT - 1);
    while (s < at.length - 1 && pos > at[s]) s++;
    const t = (pos - at[s - 1]) / (at[s] - at[s - 1]);
    for (let c = 0; c < 3; c++) lut[n * 3 + c] = colours[s - 1][c] * (1 - t) + colours[s][c] * t;
  }
  luts.set(def.id, lut);
  return lut;
}
const lutIndex = (def: FieldDef, value: number) =>
  3 * Math.round(Math.min(1, Math.max(0, scalePos(def, value))) * (LUT - 1));

export function colourOf(id: FieldId, value: number): [number, number, number] {
  const lut = lutOf(FIELDS[id]);
  const i = lutIndex(FIELDS[id], value);
  return [lut[i], lut[i + 1], lut[i + 2]];
}
export const gradientOf = (id: FieldId, from: number, to: number): string =>
  `linear-gradient(to right, ${Array.from({ length: 13 }, (_, n) => {
    const def = FIELDS[id];
    const t = n / 12;
    const v = def.quantity === 'rain' ? from * (to / from) ** t : from + (to - from) * t;
    return `rgb(${colourOf(id, v).join(',')})`;
  }).join(',')})`;

// ---- Which hours exist ---------------------------------------------------------------------------
export interface ForecastTimes {
  times: number[];
  run: number;
}
let timesAt = 0;
let timesPromise: Promise<ForecastTimes> | null = null;
export function forecastTimes(): Promise<ForecastTimes> {
  if (timesPromise && Date.now() - timesAt < 30 * 60_000) return timesPromise;
  timesAt = Date.now();
  timesPromise = fetch(`${SERVICE}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities&LAYER=GDPS_15km_AirTemp_2m`)
    .then((res) => res.text())
    .then((xml) => {
      const times = (/<Dimension name="time"[^>]*>([^<]+)</.exec(xml)?.[1] ?? '').split(',').map((t) => Date.parse(t)).filter(Number.isFinite);
      if (!times.length) throw new Error('forecast hours unavailable');
      return { times, run: Date.parse(/<Dimension name="reference_time"[^>]*default="([^"]+)"/.exec(xml)?.[1] ?? '') };
    });
  timesPromise.catch(() => (timesPromise = null));
  return timesPromise;
}

// ---- Grids ---------------------------------------------------------------------------------------
export interface Box {
  west: number;
  south: number;
  /** May pass 180 when the box crosses the date line. */
  east: number;
  north: number;
  cols: number;
  rows: number;
}

/** A box around the view with room to pan, on round numbers so that small moves reuse it. */
export function boxFor(map: maplibregl.Map): Box {
  const b = map.getBounds();
  const lonSpan = Math.min(360, b.getEast() - b.getWest());
  const latSpan = b.getNorth() - b.getSouth();
  const step = 2 ** Math.round(Math.log2(Math.max(lonSpan, latSpan, 1) / 8));
  const down = (v: number) => Math.floor(v / step) * step;
  const up = (v: number) => Math.ceil(v / step) * step;
  let west = down(b.getWest() - lonSpan * 0.15);
  let east = up(b.getEast() + lonSpan * 0.15);
  if (east - west >= 360) [west, east] = [-180, 180];
  const turn = Math.floor((west + 180) / 360) * 360;
  west -= turn;
  east -= turn;
  const south = Math.max(-85, down(b.getSouth() - latSpan * 0.15));
  const north = Math.min(85, up(b.getNorth() + latSpan * 0.15));
  // The model has a value every 0.15 degrees: asking for more would only repeat them.
  const most = window.innerWidth < 700 ? 420 : 640;
  const cell = Math.max(0.15, (east - west) / most, (north - south) / most);
  return { west, south, east, north, cols: Math.round((east - west) / cell), rows: Math.round((north - south) / cell) };
}

/** Still good: covers the view, and not much coarser than a fresh one would be. */
export function boxServes(box: Box, map: maplibregl.Map): boolean {
  const b = map.getBounds();
  const span = b.getEast() - b.getWest();
  if (span >= 360 !== box.east - box.west >= 360) return false;
  const west = box.west + ((((b.getWest() - box.west) % 360) + 360) % 360);
  const covers = box.east - box.west >= 360 || west + span <= box.east;
  const fresh = boxFor(map);
  return (
    covers && Math.max(-85, b.getSouth()) >= box.south && Math.min(85, b.getNorth()) <= box.north &&
    (box.east - box.west) / box.cols <= ((fresh.east - fresh.west) / fresh.cols) * 1.6
  );
}

/** Reads the uncompressed 32-bit GeoTIFF that the service sends. */
function readTiff(buf: ArrayBuffer): { cols: number; rows: number; values: Float32Array } {
  const view = new DataView(buf);
  if (view.byteLength < 8 || view.getUint16(0) !== 0x4949) throw new Error('forecast grid unavailable');
  const ifd = view.getUint32(4, true);
  const tags = new Map<number, { count: number; at: number }>();
  for (let n = 0, count = view.getUint16(ifd, true); n < count; n++) {
    const entry = ifd + 2 + n * 12;
    tags.set(view.getUint16(entry, true), { count: view.getUint32(entry + 4, true), at: entry + 8 });
  }
  const short = (tag: number) => view.getUint16(tags.get(tag)?.at ?? 0, true);
  const cols = short(256);
  const rows = short(257);
  const strips = tags.get(273);
  if (!strips || short(258) !== 32 || short(259) !== 1) throw new Error('unexpected forecast grid');
  const list = strips.count === 1 ? strips.at : view.getUint32(strips.at, true);
  const perStrip = tags.has(278) ? short(278) : rows;
  const values = new Float32Array(cols * rows);
  for (let s = 0; s < strips.count; s++) {
    const from = view.getUint32(list + s * 4, true);
    const first = s * perStrip * cols;
    const count = Math.min(perStrip * cols, values.length - first);
    for (let i = 0; i < count; i++) values[first + i] = view.getFloat32(from + i * 4, true);
  }
  return { cols, rows, values };
}

const grids = new Map<string, Promise<Float32Array>>();
const GRIDS_MAX = 60;
function grid(layer: string, time: number, box: Box): Promise<Float32Array> {
  const url =
    `${SERVICE}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=GDPS_15km_${layer}&SUBSETTINGCRS=EPSG:4326` +
    `&SUBSET=x(${box.west},${box.east})&SUBSET=y(${box.south},${box.north})&SCALESIZE=x(${box.cols}),y(${box.rows})` +
    `&FORMAT=image/tiff&TIME=${new Date(time).toISOString().slice(0, 19)}Z`;
  let found = grids.get(url);
  if (!found) {
    found = fetch(url)
      .then((res) => res.arrayBuffer())
      .then((buf) => {
        const tiff = readTiff(buf);
        if (tiff.cols !== box.cols || tiff.rows !== box.rows) throw new Error('forecast grid has the wrong size');
        return tiff.values;
      });
    grids.set(url, found);
    found.catch(() => grids.delete(url));
    if (grids.size > GRIDS_MAX) grids.delete(grids.keys().next().value as string);
  }
  return found;
}

export interface Field {
  key: string;
  id: FieldId;
  time: number;
  box: Box;
  grids: Float32Array[];
  /** One number per model layer at a place; null outside the box. */
  raw: (lon: number, lat: number) => number[] | null;
  value: (lon: number, lat: number) => number | null;
}

const fields = new Map<string, Field>();
const loading = new Map<string, Promise<Field>>();
export function loadField(id: FieldId, time: number, box: Box): Promise<Field> {
  const key = [id, time, box.west, box.south, box.east, box.north, box.cols].join('_');
  const known = fields.get(key);
  if (known) return Promise.resolve(known);
  let job = loading.get(key);
  if (!job) {
    job = makeField(key, id, time, box).finally(() => loading.delete(key));
    loading.set(key, job);
  }
  return job;
}

let partial = 0;
async function makeField(wanted: string, id: FieldId, time: number, box: Box): Promise<Field> {
  const def = FIELDS[id];
  let key = wanted;
  let data: Float32Array[];
  if (id === 'precipitation') {
    const [rate, temperature, cover, water, ice] = await ecmwfGrids(['tprate', '2t', 'tcc', 'tclw', 'tciw'], time, box);
    const model = {
      rate, temperature,
      cloud: cover.map((c) => c * 100),
      // Water and ice in the column, kg/m2: a trace is a veil, half a kilogram hides the sun.
      thick: water.map((w, p) => smooth(Math.log10(w + ice[p] + 1e-4), -2.4, -0.4))
    };
    const { grids: g, whole } = time <= Date.now() ? await joinRain(time, box, model) : { grids: model, whole: true };
    data = [g.rate, g.temperature, g.cloud, g.thick];
    // A source that did not answer gets another chance next time: keep this one under a name of its own.
    if (!whole) key = `${wanted}_part${partial++}`;
  } else data = await Promise.all(def.layers.map((layer) => grid(layer, time, box)));
  if (id === 'wind-speed') {
    // Speed and "blowing from" direction, to eastward and northward parts: those can be averaged.
    const [speed, from] = data;
    const u = new Float32Array(speed.length);
    const v = new Float32Array(speed.length);
    for (let i = 0; i < speed.length; i++) {
      const a = (from[i] * Math.PI) / 180;
      u[i] = -speed[i] * Math.sin(a);
      v[i] = -speed[i] * Math.cos(a);
    }
    data = [u, v];
  }
  const raw = (lon: number, lat: number) => {
    const { west, north, cols, rows } = box;
    const span = box.east - west;
    const x = (((((lon - west) % 360) + 360) % 360) / span) * cols - 0.5;
    const y = ((north - lat) / (north - box.south)) * rows - 0.5;
    if (x > cols || y < -1 || y > rows) return null;
    const x0 = Math.min(cols - 1, Math.max(0, Math.floor(x)));
    const y0 = Math.min(rows - 1, Math.max(0, Math.floor(y)));
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = Math.min(1, Math.max(0, x - x0));
    const fy = Math.min(1, Math.max(0, y - y0));
    return data.map((g) =>
      (g[y0 * cols + x0] * (1 - fx) + g[y0 * cols + x1] * fx) * (1 - fy) +
      (g[y1 * cols + x0] * (1 - fx) + g[y1 * cols + x1] * fx) * fy
    );
  };
  const field: Field = {
    key, id, time, box, grids: data, raw,
    value: (lon, lat) => {
      const v = raw(lon, lat);
      return v && def.value(v);
    }
  };
  fields.set(key, field);
  if (fields.size > 40) fields.delete(fields.keys().next().value as string);
  return field;
}

// ---- Drawing: map tiles painted from the grid ----------------------------------------------------
const SIZE = 256;
const smooth = (v: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

function paintTile(field: Field, z: number, x: number, y: number): ImageData {
  const def = FIELDS[field.id];
  const lut = lutOf(def);
  const { box, grids: g } = field;
  const img = new ImageData(SIZE, SIZE);
  const d = img.data;
  const world = SIZE * 2 ** z;
  const span = box.east - box.west;
  const col0 = new Int32Array(SIZE);
  const colF = new Float32Array(SIZE);
  const lonOf = (c: number) => ((x * SIZE + c + 0.5) / world) * 360 - 180;
  for (let c = 0; c < SIZE; c++) {
    const lon = lonOf(c);
    const at = ((((lon - box.west) % 360) + 360) % 360 / span) * box.cols - 0.5;
    const i = Math.floor(at);
    col0[c] = at > box.cols ? -2 : Math.min(box.cols - 2, Math.max(0, i));
    colF[c] = Math.min(1, Math.max(0, at - col0[c]));
  }
  const v = new Array<number>(g.length);
  for (let r = 0; r < SIZE; r++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * SIZE + r + 0.5)) / world))) * 180) / Math.PI;
    const at = ((box.north - lat) / (box.north - box.south)) * box.rows - 0.5;
    if (at < -1 || at > box.rows) continue;
    const row = Math.min(box.rows - 2, Math.max(0, Math.floor(at)));
    const fy = Math.min(1, Math.max(0, at - row));
    for (let c = 0; c < SIZE; c++) {
      if (col0[c] === -2) continue;
      const p = row * box.cols + col0[c];
      const fx = colF[c];
      for (let n = 0; n < g.length; n++) {
        const a = g[n];
        v[n] = (a[p] * (1 - fx) + a[p + 1] * fx) * (1 - fy) + (a[p + box.cols] * (1 - fx) + a[p + box.cols + 1] * fx) * fy;
      }
      const value = def.value(v);
      const i = (r * SIZE + c) * 4;
      if (def.quantity !== 'rain') {
        const l = lutIndex(def, value);
        d[i] = lut[l];
        d[i + 1] = lut[l + 1];
        d[i + 2] = lut[l + 2];
        d[i + 3] = 255;
        continue;
      }
      // Rain and snow in the radar map's colours, over cloud from thin and grey to thick and white.
      const cloud = smooth(v[2], 10, 95) * (0.28 + 0.62 * v[3]);
      const white = 128 + 118 * v[3];
      const wet = smooth(value, 0.05, 0.35) * 0.92;
      const alpha = wet + cloud * (1 - wet);
      if (alpha <= 0.01) continue;
      const snow = 1 - smooth(v[1], 0, 1.5);
      const l = lutIndex(def, value);
      const snowRgb = snowColour(value);
      const share = wet / alpha;
      const dark = cloud > 0.01 ? darkness(lonOf(c), lat, field.time) : 0;
      for (let k = 0; k < 3; k++) {
        d[i + k] = (lut[l + k] * (1 - snow) + snowRgb[k] * snow) * share + white * (1 - dark * (1 - NIGHT_LIGHT[k])) * (1 - share);
      }
      d[i + 3] = 255 * alpha;
    }
  }
  return img;
}

let registered = false;
export function registerForecast(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(PROTOCOL, async ({ url }) => {
    const [key, z, x, y] = url.slice(PROTOCOL.length + 3).split('/');
    const field = fields.get(key);
    if (!field) throw new Error('forecast no longer loaded');
    return { data: await createImageBitmap(paintTile(field, Number(z), Number(x), Number(y))) };
  });
}
export const forecastTiles = (field: Field): string => `${PROTOCOL}://${field.key}/{z}/{x}/{y}`;
