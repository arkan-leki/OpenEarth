import type { Box } from './forecast';
import { ecmwfGrids } from './ecmwf';
import { imergGrid, rainSourceAt } from './rainTiles';
import { angleFrom, blur, heightOf, smooth } from './radarClassify';
import { SETTLED, steadyFetch } from './satellitePictures';

/**
 * Rain for hours that have already happened: the forecast model corrected by what satellites saw. Ground radar has a map of its own and is left out here.
 *
 *  1. NASA's satellite record, which exists for hours older than about six.
 *  2. For newer hours, Meteosat and the model together. Scored against radar and NASA's record:
 *     - outside the tropics EUMETSAT's own rain estimate is mostly false alarms (96% over Turkey in
 *       winter), so the model leads: its rain needs a real cloud above it, and the estimate only
 *       counts next to model rain;
 *     - in the tropics the estimate catches more than twice what the model does, so it leads.
 *  3. Where Meteosat cannot see, the model alone.
 */
export interface ModelGrids {
  /** kg/m2/s, as the model gives it. */
  rate: Float32Array;
  /** Degrees Celsius at 2 m. */
  temperature: Float32Array;
  /** Percent of the sky. */
  cloud: Float32Array;
  /** How thick the cloud looks, 0 to 1. */
  thick: Float32Array;
}

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;
const WET = 0.1;
/** Rain needs a cloud top at least this high, in metres; tropical showers grow taller. */
const CLOUD_TOP = 2_500;
const TROPICAL_TOP = 4_000;

/** EUMETSAT's colours for mm/h (H-SAF H60B and H63). */
const ESTIMATE_SCALE: Array<[number, number]> = [
  [0.1, 0xffffcc], [0.3, 0xe3f4c0], [1, 0xc6e8b3], [2, 0xa2dab7], [3, 0x7eccba], [5, 0x60c2bf], [7, 0x41b7c4],
  [10, 0x2fa4c2], [15, 0x1d91bf], [20, 0x2078b4], [30, 0x225ea8], [50, 0x0c2c85]
];
const channels = (c: number) => [c >> 16, (c >> 8) & 255, c & 255];
const STEPS = 12;
const ESTIMATE_TABLE = ESTIMATE_SCALE.slice(1).flatMap(([to, high], n) => {
  const [from, low] = ESTIMATE_SCALE[n];
  return Array.from({ length: STEPS }, (_, s) => {
    const t = s / STEPS;
    return { rate: from + (to - from) * t, rgb: channels(low).map((c, k) => c + (channels(high)[k] - c) * t) };
  });
});
const estimates = new Map<number, number>();
function estimateOf(r: number, g: number, b: number): number {
  const key = (r << 16) | (g << 8) | b;
  let rate = estimates.get(key);
  if (rate === undefined) {
    const far = (e: (typeof ESTIMATE_TABLE)[number]) => (e.rgb[0] - r) ** 2 + (e.rgb[1] - g) ** 2 + (e.rgb[2] - b) ** 2;
    rate = ESTIMATE_TABLE.reduce((a, e) => (far(e) < far(a) ? e : a)).rate;
    estimates.set(key, rate);
  }
  return rate;
}

const SATELLITES = [
  { lon: 0, infrared: 'msg_fes:ir108', height: 'msg_fes:cth', estimate: 'msg_fes:h60b' },
  { lon: 45.5, infrared: 'msg_iodc:ir108', height: 'msg_iodc:cth', estimate: 'msg_iodc:h63' }
];
/** Degrees from the point below a satellite where its measurements start to fail, and end. */
const RIM: [number, number] = [55, 64];

const lonOf = (box: Box, col: number) => box.west + ((col + 0.5) / box.cols) * (box.east - box.west);
const latOf = (box: Box, row: number) => box.north - ((row + 0.5) / box.rows) * (box.north - box.south);

/** A Meteosat product on the grid of the box; zero where it shows nothing. */
async function product(layer: string, satLon: number, time: number, box: Box, read: (r: number, g: number, b: number) => number): Promise<Float32Array> {
  const out = new Float32Array(box.cols * box.rows);
  const cell = (box.east - box.west) / box.cols;
  // Only the columns this satellite can see: the service knows no longitudes past 180.
  const first = Math.max(0, Math.floor((satLon - RIM[1] - box.west) / cell));
  const last = Math.min(box.cols, Math.ceil((satLon + RIM[1] - box.west) / cell));
  if (first >= last) return out;
  const width = last - first;
  const params = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetMap', layers: layer, styles: '', crs: 'CRS:84',
    bbox: [box.west + first * cell, box.south, box.west + last * cell, box.north].join(','),
    width: String(width), height: String(box.rows), format: 'image/png', transparent: 'true', time: new Date(time).toISOString()
  });
  const res = await steadyFetch(`https://view.eumetsat.int/geoserver/wms?${params}`, AbortSignal.timeout(15_000), 'default');
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`EUMETSAT ${layer}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const ctx = new OffscreenCanvas(width, box.rows).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, width, box.rows);
  for (let row = 0, i = 0; row < box.rows; row++) {
    for (let col = 0; col < width; col++, i += 4) {
      if (data[i + 3] >= 100) out[row * box.cols + first + col] = read(data[i], data[i + 1], data[i + 2]);
    }
  }
  return out;
}

/** The largest value within `radius` cells. */
function nearby(a: Float32Array, cols: number, rows: number, radius: number): Float32Array {
  const pass = (from: Float32Array, step: number, length: number, at: (i: number) => number) => {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      const here = at(i);
      let most = 0;
      for (let k = Math.max(-radius, -here); k <= Math.min(radius, length - 1 - here); k++) most = Math.max(most, from[i + k * step]);
      to[i] = most;
    }
    return to;
  };
  return pass(pass(a, 1, cols, (i) => i % cols), cols, rows, (i) => Math.floor(i / cols));
}

/** Now and then part of a frame comes out empty, which reads as clear sky: take the frame before there. */
function withoutHoles(now: Float32Array, before: Float32Array, cols: number, rows: number): Float32Array {
  const size = Math.max(8, Math.round(cols / 12));
  for (let top = 0; top < rows; top += size) {
    for (let left = 0; left < cols; left += size) {
      const cells: number[] = [];
      for (let r = top; r < Math.min(rows, top + size); r++) for (let c = left; c < Math.min(cols, left + size); c++) cells.push(r * cols + c);
      const cloudy = (a: Float32Array) => cells.reduce((sum, p) => sum + (a[p] > 0 ? 1 : 0), 0) / cells.length;
      // Clouds do not leave a whole block within a quarter of an hour.
      if (cloudy(before) > 0.3 && cloudy(now) < 0.01) for (const p of cells) now[p] = before[p];
    }
  }
  return now;
}

interface Seen {
  height: Float32Array;
  /** Cold, solid cloud tops are bright: 0 to 1. */
  bright: Float32Array;
  estimate: Float32Array | null;
  /** How far to trust the satellites here, 0 to 1. */
  sight: Float32Array;
}

/** Cloud tops and rain estimate from whichever Meteosat is nearer to each place. */
async function meteosat(time: number, box: Box, wantEstimate: boolean): Promise<{ seen: Seen | null; whole: boolean }> {
  const { cols, rows } = box;
  // The newest frames are still being replaced: take the last final one, unless it is too old to match.
  const slot = Math.floor(Math.min(time, Date.now() - SETTLED) / QUARTER) * QUARTER;
  if (time - slot > 60 * MINUTE) return { seen: null, whole: true };
  const seen: Seen = { height: new Float32Array(cols * rows), bright: new Float32Array(cols * rows), estimate: wantEstimate ? new Float32Array(cols * rows) : null, sight: new Float32Array(cols * rows) };
  const angles = SATELLITES.map(({ lon }) => {
    const angle = new Float32Array(cols * rows);
    for (let row = 0, p = 0; row < rows; row++) for (let col = 0; col < cols; col++, p++) angle[p] = angleFrom(lon, lonOf(box, col), latOf(box, row));
    return angle;
  });
  let whole = true;
  await Promise.all(
    SATELLITES.map(async (sat, n) => {
      const heights = (at: number) => product(sat.height, sat.lon, at, box, heightOf);
      const nearest = (p: number) => angles[n][p] < RIM[1] && angles[n][p] <= angles[1 - n][p];
      if (!angles[n].some((_, p) => nearest(p))) return;
      const [height, estimate, infrared] = await Promise.allSettled([
        Promise.all([heights(slot), heights(slot - QUARTER)]).then(([now, before]) => withoutHoles(now, before, cols, rows)),
        wantEstimate ? product(sat.estimate, sat.lon, slot, box, estimateOf) : null,
        product(sat.infrared, sat.lon, slot, box, (r) => smooth(r, 95, 215))
      ]);
      // Without cloud heights nothing can be corrected; without the estimate the model still can be.
      if (height.status === 'rejected' || estimate.status === 'rejected') {
        whole = false;
        console.warn('[rain] EUMETSAT did not answer', height.status === 'rejected' ? height.reason : (estimate as PromiseRejectedResult).reason);
      }
      if (height.status === 'rejected') return;
      const rain = estimate.status === 'fulfilled' ? estimate.value : null;
      for (let p = 0; p < angles[n].length; p++) {
        if (!nearest(p)) continue;
        seen.height[p] = height.value[p];
        seen.bright[p] = infrared.status === 'fulfilled' ? infrared.value[p] : 0.5;
        seen.sight[p] = 1 - smooth(angles[n][p], ...RIM);
        if (seen.estimate) seen.estimate[p] = rain ? rain[p] : NaN;
      }
    })
  );
  return { seen, whole };
}

/** Joins everything known about an hour. */
export async function joinRain(time: number, box: Box, model: ModelGrids): Promise<{ grids: ModelGrids; whole: boolean }> {
  const { cols, rows } = box;
  const count = cols * rows;
  const found = rainSourceAt(time);
  const source = found?.kind === 'imerg' ? found : null;
  const [{ seen, whole }, measured] = await Promise.all([
    meteosat(time, box, !source),
    source &&
      imergGrid(source, box).catch((err) => {
        console.warn('[rain] no measurements for this hour', err);
        return null;
      })
  ]);

  const rate = new Float32Array(count);
  const { temperature } = model;
  const cloud = Float32Array.from(model.cloud);
  const thick = Float32Array.from(model.thick);
  for (let p = 0; p < count; p++) rate[p] = model.rate[p] * 3600;

  if (seen) {
    const { height, bright, estimate, sight } = seen;
    const cell = (box.north - box.south) / rows;
    const close = nearby(rate, cols, rows, Math.max(1, Math.round(0.45 / cell))); // about 50 km
    const tall = Float32Array.from(height, (h) => (h > CLOUD_TOP ? 1 : 0));
    const cover = Float32Array.from(height, (h) => (h > 0 ? 100 : 0));
    blur(tall, cols, rows, 1);
    blur(cover, cols, rows, 1);
    for (let row = 0, p = 0; row < rows; row++) {
      const tropical = 1 - smooth(Math.abs(latOf(box, row)), 12, 25);
      for (let col = 0; col < cols; col++, p++) {
        if (sight[p] <= 0) continue;
        cloud[p] += (cover[p] - cloud[p]) * sight[p];
        thick[p] += (bright[p] - thick[p]) * sight[p];
        if (!estimate) continue; // measured rain covers this hour
        const guess = estimate[p];
        const known = !Number.isNaN(guess);
        let joined = rate[p] * smooth(tall[p], 0.2, 0.6);
        if (known && joined < WET && close[p] >= WET && height[p] > CLOUD_TOP) joined = Math.min(guess, close[p]); // its amounts run far too high here
        if (known) joined += ((height[p] > TROPICAL_TOP ? guess : 0) - joined) * tropical;
        rate[p] += (joined - rate[p]) * sight[p];
      }
    }
  }

  if (measured) rate.set(measured);
  for (let p = 0; p < count; p++) rate[p] /= 3600;
  return { grids: { rate, temperature, cloud, thick }, whole: whole && (!source || measured !== null) };
}

/** Rain, temperature, cloud and its thickness on the grid of a box; past hours can be corrected by satellites. */
export async function precipitationNumbers(time: number, box: Box, corrected: boolean): Promise<{ grids: Float32Array[]; whole: boolean }> {
  const [rate, temperature, cover, water, ice] = await ecmwfGrids(['tprate', '2t', 'tcc', 'tclw', 'tciw'], time, box);
  const model: ModelGrids = {
    rate, temperature,
    cloud: cover.map((c) => c * 100),
    // Water and ice in the column, kg/m2: a trace is a veil, half a kilogram hides the sun.
    thick: water.map((w, p) => smooth(Math.log10(w + ice[p] + 1e-4), -2.4, -0.4))
  };
  const { grids: g, whole } = corrected ? await joinRain(time, box, model) : { grids: model, whole: true };
  return { grids: [g.rate, g.temperature, g.cloud, g.thick], whole };
}
