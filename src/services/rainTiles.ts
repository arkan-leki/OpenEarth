import * as maplibregl from 'maplibre-gl';
import type { Box, Field } from './forecast';
import { blur, smooth } from './radarClassify';

/**
 * Measured rain and snow.
 *
 * The last two hours come from ground radars, joined by RainViewer every ten minutes. Older hours
 * come from NASA's IMERG, which corrects satellite estimates with microwave measurements. Where no
 * ground radar reaches, the forecast model fills in. All three are pictures or numbers in their own
 * scales: they are turned back into mm/h here and drawn in one set of colours.
 */
const PROTOCOL = 'rain';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const IMERG = 'IMERG_Precipitation_Rate_30min';
const MINUTE = 60_000;
const HALF_HOUR = 30 * MINUTE;
export const RADAR_LOOP = 130 * MINUTE;
export const RAIN_CREDIT = 'RainViewer';

/** RainViewer's colours for 0 to 63 dBZ, one step each, rain then snow. */
const RADAR_RAIN =
  '827b69857d6a88806c8b826d8e856f9288719e9375aa9e79b6a97ec2b482cec087d2c48bd6c88fdacc93ded09788ddee6cd1eb51c5e836bae51baee2' +
  '00a3e0009ad50091ca0088bf007fb40077aa0070a300699c006295005b8e005588005180004e78004a70004768ffee00ffe000ffd200ffc500ffb700' +
  'ffaa00ff9f00ff9500ff8b00ff8100ff4400f23600e62800d91b00cd0d00c10000a800008f00007600005d0000ffaaffff9fffff95ffff8bffff81ff' +
  'ff77ffff6cffff62ffff58ff';
const RADAR_SNOW =
  'c7ffffc6ffffc5ffffc4ffffc3ffffc3ffffc2ffffc1ffffc0ffffbfffffbfffffb8f8ffb2f2ffabebffa5e5ff9fdfff98d8ff92d2ff8bcbff85c5ff' +
  '7fbfff78b8ff72b2ff6babff65a5ff5f9fff5b9bff5898ff5595ff5292ff4f8fff4b8bff4888ff4585ff4282ff3f7fff3b7bff3878ff3575ff3272ff' +
  '2f6fff2b6bff2868ff2565ff2262ff1f5fff1b5bff1858ff1555ff1252ff0f4fff0c4bff0948ff0645ff0242ff003fff003bff0038ff0035ff0032ff' +
  '002fff002bff0028ff0025ff';
/** NASA's colours from 0.1 mm/h up, 40 steps to every factor of ten, rain then snow. */
const IMERG_RAIN =
  '00764e00784b007b48007e4500814200833e00863a008936008c32008e2e00912900942400971f00991a009c14009f0f00a20900a50303a70009aa00' +
  '10ad0017b0001eb20026b5002db80035bb003dbd0045c0004ec30056c6005fc80068cb0072ce007bd10085d4008fd60099d900a3dc00aedf00b8e100' +
  'c3e400cfe700daea00e6ec00efed00f2e600f5e000f7d900fad200fdca00ffc201ffb904ffb006ffa809ffa00cff980fff9011ff8814ff8117ff7a1a' +
  'ff731cff6c1fff6522ff5f25ff5927ff532aff4d2dff4730ff4233ff342cff2626ff2020ff1a1aff1313ff0d0dff0707ff0101fa0000f30000ed0000' +
  'e70000e10000da0000d40000ce0000c80000c20000bb0000b50000af0000a90000a200009c00009600009000008a00008300007d0000770000710000' +
  '6a00006400005e00005800005200004b00004500003f0000390000330000';
const IMERG_SNOW =
  'b1faeeaefaefaaf9efa7f8f0a4f8f1a1f7f29ef6f39bf5f498f4f495f1f392eef28febf18ce7f089e4ef86e0ee84dded81d9ec7ed5ea7cd1e979cde8' +
  '76c9e674c5e571c1e46fbde26db8e16ab4df68b0dd66abdc63a7da61a2d85f9ed75d99d55b95d35990d1578ccf5587cd5383cb517ec94f7ac74d75c5' +
  '4f73c44d70c54c6dc64b6ac74a66c94963ca485fcb465ccc4558cd4454ce4350d0424cd14048d23f44d33e40d43f3dd5413cd7433bd84539d94838da' +
  '4a37db4d36dc5035de5334df5632e05931e15c30e25f2fe4632ee5662de66a2be76a25e86a1fe86b19e96d14e96f12e57010e1720fdd740dd9750cd5' +
  '770bd1780acc790ac77a0ac17a09bc7b09b77b09b27b09ac7a08a77a08a279089d78089877079276078d74078872068370067d6e06786c067369056e' +
  '6605696305635e045d59045654044f4f044849034244033c3f03363a0330';

// ---- Colours -------------------------------------------------------------------------------------
/** Position on the colour scale, 0 to 1, spreading small amounts out. */
const LOW = 0.1;
const HIGH = 50;
const place = (rate: number) => Math.min(1, Math.max(0, Math.log(rate / LOW) / Math.log(HIGH / LOW)));
const rateAt = (pos: number) => LOW * (HIGH / LOW) ** pos;

type Rgb = [number, number, number];
export const RAIN: Array<[number, Rgb]> = [
  [0.1, [136, 214, 244]], [0.5, [58, 168, 236]], [1.2, [30, 122, 214]], [2, [28, 172, 92]], [4, [126, 208, 62]],
  [7, [250, 226, 60]], [12, [250, 150, 40]], [22, [230, 48, 44]], [50, [176, 36, 150]]
];
const SNOW: Array<[number, Rgb]> = [[0.1, [240, 248, 255]], [1, [206, 222, 255]], [4, [160, 172, 255]], [12, [128, 116, 240]], [50, [96, 60, 200]]];
export const RAIN_TICKS = [0.1, 0.5, 1, 2, 5, 10, 20];

const lutOf = (stops: Array<[number, Rgb]>) => {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let n = 0; n < 256; n++) {
    const at = n / 255;
    const s = Math.max(1, stops.findIndex(([v]) => place(v) >= at));
    const [from, to] = [stops[s - 1], stops[s]];
    const t = (at - place(from[0])) / (place(to[0]) - place(from[0]));
    for (let c = 0; c < 3; c++) lut[n * 3 + c] = from[1][c] * (1 - t) + to[1][c] * t;
  }
  return lut;
};
const RAIN_LUT = lutOf(RAIN);
const SNOW_LUT = lutOf(SNOW);
export const snowColour = (rate: number): Rgb => {
  const i = Math.round(place(Math.max(rate, LOW)) * 255) * 3;
  return [SNOW_LUT[i], SNOW_LUT[i + 1], SNOW_LUT[i + 2]];
};
const gradient = (lut: Uint8ClampedArray, to: number) =>
  `linear-gradient(to right, ${Array.from({ length: 17 }, (_, n) => {
    const i = Math.round((n / 16) * place(to) * 255) * 3;
    return `rgb(${lut[i]},${lut[i + 1]},${lut[i + 2]})`;
  }).join(',')})`;
export const RAIN_GRADIENT = gradient(RAIN_LUT, HIGH);
export const SNOW_GRADIENT = gradient(SNOW_LUT, 6);

// ---- Which moments exist ---------------------------------------------------------------------------
const frames = new Map<number, string>();
let imergNewest = 0;
let asked: { at: number; done: Promise<void> } | null = null;

async function loadFrames(): Promise<void> {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' });
  const { host, radar } = (await res.json()) as { host: string; radar: { past: Array<{ time: number; path: string }> } };
  frames.clear();
  for (const f of radar.past) frames.set(f.time * 1000, host + f.path);
}
async function loadImerg(): Promise<void> {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const res = await fetch(`${GIBS}/1.0.0/${IMERG}/default/GoogleMapsCompatible_Level6/all/${day(-2)}--${day(1)}.xml`);
  const ends = [...(await res.text()).matchAll(/\/(\d{4}-[\dT:-]+Z)\/PT30M/g)].map((m) => Date.parse(m[1]));
  imergNewest = Math.max(imergNewest, ...ends);
}
/** Learns which frames exist; asks again only after two minutes. */
export function rainReady(): Promise<void> {
  if (asked && Date.now() - asked.at < 2 * MINUTE) return asked.done;
  // One source failing must not hide the other.
  const done = Promise.allSettled([loadFrames(), loadImerg()]).then((all) => {
    for (const r of all) if (r.status === 'rejected') console.warn('[rain]', r.reason);
    if (!frames.size && !imergNewest) {
      asked = null;
      throw new Error('no rain data');
    }
  });
  asked = { at: Date.now(), done };
  return done;
}

/** Every moment with measured rain, oldest first. Between the two sources lie a few empty hours. */
export async function rainMoments(history: number): Promise<number[]> {
  await rainReady();
  const radar = [...frames.keys()].sort((a, b) => a - b);
  const older: number[] = [];
  for (let t = imergNewest; imergNewest && t > Date.now() - history; t -= HALF_HOUR) if (!radar.length || t < radar[0]) older.push(t);
  return [...older.reverse(), ...radar];
}

export interface RainSource {
  kind: 'radar' | 'imerg';
  time: number;
}
/** What measured the rain at a moment, if anything did. Needs `rainReady` first. */
export function rainSourceAt(time: number): RainSource | null {
  const near = [...frames.keys()].reduce((a, b) => (Math.abs(b - time) < Math.abs(a - time) ? b : a), 0);
  if (Math.abs(near - time) <= 10 * MINUTE) return { kind: 'radar', time: near };
  const slot = Math.floor(time / HALF_HOUR) * HALF_HOUR;
  return slot <= imergNewest ? { kind: 'imerg', time: slot } : null;
}

// ---- Reading the pictures ------------------------------------------------------------------------
const rgbAt = (hex: string, n: number): Rgb => [0, 2, 4].map((o) => parseInt(hex.slice(n * 6 + o, n * 6 + o + 2), 16)) as Rgb;
/** From a picture's colour back to its place on our scale; snow is negative. */
function reader(rain: string, snow: string, rateOf: (step: number) => number): (r: number, g: number, b: number) => number {
  const table = [rain, snow].flatMap((hex, s) =>
    Array.from({ length: hex.length / 6 }, (_, n) => ({ rgb: rgbAt(hex, n), value: (s ? -1 : 1) * Math.max(0.001, place(rateOf(n))) }))
  );
  const cache = new Map<number, number>();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let value = cache.get(key);
    if (value === undefined) {
      let least = Infinity;
      value = 0;
      for (const entry of table) {
        const far = (entry.rgb[0] - r) ** 2 + (entry.rgb[1] - g) ** 2 + (entry.rgb[2] - b) ** 2;
        if (far < least) {
          least = far;
          value = entry.value;
        }
      }
      cache.set(key, value);
    }
    return value;
  };
}
/** Marshall and Palmer: rain rate from radar echo strength. */
const readRadar = reader(RADAR_RAIN, RADAR_SNOW, (dbz) => (10 ** (dbz / 10) / 200) ** (1 / 1.6));
const readImerg = reader(IMERG_RAIN, IMERG_SNOW, (step) => LOW * 10 ** (step / 40));

const lonLatPixel = (lon: number, lat: number, z: number, size: number) => {
  const world = size * 2 ** z;
  const x = ((lon + 180) / 360) * world;
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * world;
  return { x: Math.floor(x / size), y: Math.floor(y / size), at: (Math.floor(y % size) * size + Math.floor(x % size)) * 4 };
};

async function pixels(url: string, signal?: AbortSignal): Promise<ImageData> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`rain picture: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}
const pictureUrl = ({ kind, time }: RainSource, z: number, x: number, y: number) =>
  kind === 'radar'
    ? `${frames.get(time)}/512/${z}/${x}/${y}/2/0_1.png`
    : `${GIBS}/${IMERG}/default/${new Date(time).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
/** A picture of 512 pixels, opaque where no ground radar reaches. */
const coverageUrl = (z: number, x: number, y: number) => `https://tilecache.rainviewer.com/v2/coverage/0/512/${z}/${x}/${y}/0/0_0.png`;

function put(d: Uint8ClampedArray, i: number, pos: number, snow: number, alpha: number): void {
  const l = Math.round(pos * 255) * 3;
  for (let c = 0; c < 3; c++) d[i + c] = RAIN_LUT[l + c] * (1 - snow) + SNOW_LUT[l + c] * snow;
  d[i + 3] = 255 * alpha;
}

/**
 * How far to believe the radars, 0 to 1, for every pixel of a tile.
 *
 * Radio interference draws straight spokes, and the sea or hills draw patches, that the radar
 * network passes on as rain. Real rain changes its fine pattern within half an hour; these repeat
 * theirs in the same place. Where most of what a radar shows repeats, none of it is used, and the
 * satellites and the model fill in instead.
 */
const TRUST_SIZE = 512;
const trusts = new Map<string, Promise<Float32Array>>();
function trustTile(z: number, x: number, y: number): Promise<Float32Array> {
  const times = [...frames.keys()].sort((a, b) => b - a).filter((_, n) => n % 3 === 0);
  const key = `${times[0]}/${z}/${x}/${y}`;
  let found = trusts.get(key);
  if (!found) {
    found = judge(times, z, x, y);
    trusts.set(key, found);
    found.catch(() => trusts.delete(key));
    if (trusts.size > 40) trusts.delete(trusts.keys().next().value as string);
  }
  return found;
}
async function judge(times: number[], z: number, x: number, y: number): Promise<Float32Array> {
  const w = TRUST_SIZE;
  const count = w * w;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))) * 180) / Math.PI;
  const km = (40_075 * Math.cos((lat * Math.PI) / 180)) / (w * 2 ** z);
  const radius = (wanted: number) => Math.max(1, Math.round(wanted / km));
  const soft = (a: Float32Array, r: number) => {
    blur(a, w, w, r);
    return a;
  };
  const pictures = await Promise.all(times.map((time) => pixels(pictureUrl({ kind: 'radar', time }, z, x, y))));
  const trust = new Float32Array(count).fill(1);
  const all = pictures.map(({ data }) => {
    const amount = new Float32Array(count);
    for (let p = 0, i = 0; p < count; p++, i += 4) {
      const v = data[i + 3] < 20 ? 0 : Math.abs(readRadar(data[i], data[i + 1], data[i + 2]));
      if (v >= 0.03) amount[p] = 1 + v;
    }
    if (!amount.some(Boolean)) return null;
    // Only the fine pattern: what is left after taking away the surroundings.
    const around = soft(Float32Array.from(amount), radius(8));
    const fine = amount.map((v, p) => v - around[p]);
    return { amount, fine, power: soft(fine.map((v) => v * v), radius(12)) };
  });
  const wet = new Float32Array(count);
  const repeated = new Float32Array(count);
  for (const [n, a] of all.entries()) {
    if (!a) continue;
    const alike = new Float32Array(count);
    for (const [m, b] of all.entries()) {
      if (!b || m === n) continue;
      const both = soft(a.fine.map((v, p) => v * b.fine[p]), radius(12));
      for (let p = 0; p < count; p++) alike[p] += Math.max(0, both[p] / Math.sqrt(a.power[p] * b.power[p] + 1e-4)) / (all.length - 1);
    }
    for (let p = 0; p < count; p++) {
      if (!a.amount[p]) continue;
      wet[p]++;
      if (alike[p] > 0.25) repeated[p]++;
    }
  }
  if (!repeated.some(Boolean)) return trust;
  for (const a of [wet, wet, repeated, repeated]) blur(a, w, w, radius(160));
  for (let p = 0; p < count; p++) if (wet[p] > 1e-6) trust[p] = 1 - smooth(repeated[p] / wet[p], 0.15, 0.28);
  return trust;
}
/** The same for the part of the tile that a deeper tile shows: patterns are judged at zoom 6 or less. */
async function trustAt(z: number, x: number, y: number): Promise<(col: number, row: number) => number> {
  const up = Math.max(0, z - 6);
  const trust = await trustTile(z - up, x >> up, y >> up);
  const part = TRUST_SIZE >> up;
  const [x0, y0] = [(x & (2 ** up - 1)) * part, (y & (2 ** up - 1)) * part];
  return (col, row) => trust[(y0 + (row >> up)) * TRUST_SIZE + x0 + (col >> up)];
}

async function measuredTile(source: RainSource, z: number, x: number, y: number, signal: AbortSignal): Promise<ImageData> {
  const [img, trust] = await Promise.all([pixels(pictureUrl(source, z, x, y), signal), source.kind === 'radar' ? trustAt(z, x, y) : null]);
  const { data: d, width: w, height: h } = img;
  const read = source.kind === 'radar' ? readRadar : readImerg;
  const amount = new Float32Array(w * h);
  const snow = new Float32Array(w * h);
  let any = false;
  for (let p = 0, i = 0; p < amount.length; p++, i += 4) {
    if (d[i + 3] < 20) continue;
    const v = read(d[i], d[i + 1], d[i + 2]);
    amount[p] = Math.abs(v);
    if (v < 0) snow[p] = amount[p];
    any = true;
  }
  if (!any) return new ImageData(w, h);
  // One pixel of softening: rounds the squares off without losing detail.
  blur(amount, w, h, 1);
  blur(snow, w, h, 1);
  for (let p = 0, i = 0; p < amount.length; p++, i += 4) {
    const v = amount[p];
    if (v < 0.03) d[i + 3] = 0;
    else put(d, i, v, Math.min(1, snow[p] / v), 0.92 * smooth(v, 0.03, 0.16) * (trust ? trust(p % w, Math.floor(p / w)) : 1));
  }
  return img;
}

/** NASA's rain on the grid of a box, in mm/h. */
export async function imergGrid(source: RainSource, box: Box): Promise<Float32Array> {
  const { cols, rows } = box;
  const size = 256;
  const cell = (box.east - box.west) / cols;
  const z = Math.min(6, Math.max(0, Math.ceil(Math.log2(360 / size / cell))));
  const n = 2 ** z;
  // Four points in every cell: positions first, then only the pictures they fall in.
  const xs = Array.from({ length: cols * 2 }, (_, i) => ((((box.west + ((i + 0.5) / 2) * cell + 180) / 360) % 1) + 1) % 1);
  const ys = Array.from({ length: rows * 2 }, (_, i) => {
    const lat = box.north - ((i + 0.5) / (rows * 2)) * (box.north - box.south);
    return (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  });
  const tiles = new Map<number, ImageData>();
  const wanted = new Set<number>();
  for (const x of new Set(xs.map((v) => Math.floor(v * n)))) for (const y of new Set(ys.map((v) => Math.floor(v * n)))) wanted.add(y * n + x);
  await Promise.all([...wanted].map(async (id) => tiles.set(id, await pixels(pictureUrl(source, z, id % n, Math.floor(id / n))))));
  const rate = new Float32Array(cols * rows);
  for (let r = 0; r < ys.length; r++) {
    const ty = Math.floor(ys[r] * n);
    const py = Math.floor((ys[r] * n - ty) * size);
    for (let c = 0; c < xs.length; c++) {
      const tx = Math.floor(xs[c] * n);
      const data = tiles.get(ty * n + tx)?.data;
      const i = (py * size + Math.floor((xs[c] * n - tx) * size)) * 4;
      if (!data || data[i + 3] < 20) continue;
      rate[(r >> 1) * cols + (c >> 1)] += rateAt(Math.abs(readImerg(data[i], data[i + 1], data[i + 2]))) / 4;
    }
  }
  return rate;
}

const MODEL_SIZE = 512;
/** The forecast model's rain, corrected by satellite, only where no ground radar reaches. */
async function modelTile(field: Field, z: number, x: number, y: number, signal: AbortSignal): Promise<ImageData> {
  const [cover, trust] = await Promise.all([pixels(coverageUrl(z, x, y), signal), trustAt(z, x, y)]);
  const size = cover.width;
  const missing = new Float32Array(size * size);
  for (let p = 0; p < missing.length; p++) missing[p] = Math.max(cover.data[p * 4 + 3] / 255, 1 - trust(p % size, Math.floor(p / size)));
  blur(missing, size, size, 4); // closes the thin gaps between neighbouring radars
  const img = new ImageData(size, size);
  const world = size * 2 ** z;
  for (let row = 0; row < size; row += 2) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * size + row + 1)) / world))) * 180) / Math.PI;
    for (let col = 0; col < size; col += 2) {
      const gap = smooth(missing[row * size + col], 0.35, 0.65);
      if (gap <= 0) continue;
      const v = field.raw(((x * size + col + 1) / world) * 360 - 180, lat);
      if (!v) continue;
      const pos = place(Math.max(v[0] * 3600, 0.001));
      if (pos <= 0) continue;
      const alpha = 0.8 * gap * smooth(pos, 0, 0.14);
      for (const at of [0, 1, size, size + 1]) put(img.data, (row * size + col + at) * 4, pos, 1 - smooth(v[1], 0, 1.5), alpha);
    }
  }
  return img;
}

const models = new Map<string, Field>();
let registered = false;
export function registerRain(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(PROTOCOL, async ({ url }, abort) => {
    const [kind, key, z, x, y] = url.slice(PROTOCOL.length + 3).split('/');
    const at = [Number(z), Number(x), Number(y)] as const;
    if (kind !== 'model') return { data: await createImageBitmap(await measuredTile({ kind: kind as RainSource['kind'], time: Number(key) }, ...at, abort.signal)) };
    const field = models.get(key);
    if (!field) throw new Error('forecast no longer loaded');
    return { data: await createImageBitmap(await modelTile(field, ...at, abort.signal)) };
  });
}
const raster = (tiles: string, tileSize: number, maxzoom: number): maplibregl.RasterSourceSpecification => ({ type: 'raster', tiles: [tiles], tileSize, maxzoom });
export const measuredRain = ({ kind, time }: RainSource) =>
  raster(`${PROTOCOL}://${kind}/${time}/{z}/{x}/{y}`, kind === 'radar' ? 512 : 256, kind === 'radar' ? 7 : 6);
export function modelRain(field: Field) {
  models.set(field.key, field);
  if (models.size > 6) models.delete(models.keys().next().value as string);
  return raster(`${PROTOCOL}://model/${field.key}/{z}/{x}/{y}`, MODEL_SIZE, 6);
}

/** Rain at one place, and who says so. */
export async function rainAt(lon: number, lat: number, time: number, model: Field | null): Promise<{ rate: number; snow: boolean; from: string } | null> {
  await rainReady();
  const source = rainSourceAt(time);
  if (!source) return null;
  const radar = source.kind === 'radar';
  const [z, size] = radar ? [7, 512] : [6, 256];
  const { x, y, at } = lonLatPixel(lon, lat, z, size);
  const [col, row] = [(at / 4) % size, Math.floor(at / 4 / size)];
  if (radar && ((await pixels(coverageUrl(z, x, y))).data[at + 3] > 127 || (await trustAt(z, x, y))(col, row) < 0.5)) {
    const v = model?.raw(lon, lat);
    return v ? { rate: Math.max(0, v[0] * 3600), snow: v[1] < 0.75, from: 'satellite and model, no usable radar here' } : null;
  }
  const { data } = await pixels(pictureUrl(source, z, x, y));
  const v = data[at + 3] < 20 ? 0 : (radar ? readRadar : readImerg)(data[at], data[at + 1], data[at + 2]);
  return { rate: Math.abs(v) > 0.001 ? rateAt(Math.abs(v)) : 0, snow: v < 0, from: radar ? 'ground radar' : 'NASA satellites' };
}
