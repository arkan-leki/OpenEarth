import { angleFrom, blur, heightOf, smooth, sunSine } from './radarClassify';
import { TILE, View, latOf, lonOf, picture, steadyFetch } from './satellitePictures';

/**
 * Snow lying on the ground, told apart from cloud. Both are white to the eye, but snow swallows the
 * short infrared light that water clouds reflect, and is warmer than clouds of ice.
 *
 * Measured on 23 and 24 December 2026 against NASA's own snow map, which has one picture a day:
 * Cloud Phase found nine tenths of the snow of eastern Turkey and northern Iraq, and nearly all it found was right.
 * The world picture found eight tenths over North America and East Asia, with one in six wrong.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The sun must stand about six degrees high to tell. */
const LIT = 0.1;
/** Near the equator snow lies only on a few peaks, but thick storm clouds can pass for it. */
const TROPICS = 20;
/** As on NASA's snow pictures; fog and low cloud are a paler blue at night. */
const CYAN = [30, 224, 236];

/** One source at one moment: how surely each pixel is snow, 0 to 1. */
type Look = (i: number) => number;
interface Source {
  every: number;
  /** How late its pictures come out. */
  late: number;
  look: (time: number, view: View, signal: AbortSignal) => Promise<Look>;
}
const SOURCES: Source[] = [
  { // Europe, Africa and the Middle East. Snow is deep blue; clouds of ice are light blue.
    every: 10 * MINUTE,
    late: 15 * MINUTE,
    look: async (time, view, signal) => {
      const p = await picture('mtg_fd:rgb_cloudphase', 10, time, view, 'image/jpeg', signal);
      return (i) => smooth(p[i + 2] / Math.max(p[i], p[i + 1], 1), 1.55, 1.95) * smooth(p[i + 2], 80, 115);
    }
  },
  { // Central Asia and India. Snow is red; clouds of ice are orange.
    every: 15 * MINUTE,
    late: 45 * MINUTE,
    look: async (time, view, signal) => {
      const p = await picture('msg_iodc:rgb_snow', 15, time, view, 'image/jpeg', signal);
      return (i) => smooth(p[i] / Math.max(p[i + 1], p[i + 2], 1), 1.55, 1.95) * smooth(p[i], 110, 145);
    }
  },
  { // The rest of the world. Snow and clouds of ice are both cyan, but most such clouds are colder.
    every: 3 * HOUR,
    late: 75 * MINUTE,
    look: async (time, view, signal) => {
      const [p, heat] = await Promise.all([
        picture('mumi:wideareacoverage_rgb_natural', 180, time, view, 'image/jpeg', signal),
        picture('mumi:worldcloudmap_ir108', 180, time, view, 'image/jpeg', signal, 2)
      ]);
      return (i) =>
        smooth(p[i + 1] / Math.max(p[i], 1), 1.5, 1.9) * smooth(p[i + 2] / Math.max(p[i], 1), 1.15, 1.35) * smooth(p[i + 1], 75, 105) * (1 - smooth(heat[i], 138, 152));
    }
  }
];
const METEOSAT = 2; // the first two sources
const sourceAt = (lon: number, lat: number) => (angleFrom(0, lon, lat) < 58 ? 0 : angleFrom(45.5, lon, lat) < 62 ? 1 : 2);

const GIBS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
async function nasaMap(layer: string, day: string | null, view: View, signal: AbortSignal): Promise<Uint8ClampedArray> {
  const side = view.size * view.res;
  const params = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', CRS: 'EPSG:3857', LAYERS: layer, STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'true',
    WIDTH: String(view.size), HEIGHT: String(view.size), BBOX: [view.west, view.north - side, view.west + side, view.north].join(','), ...(day && { TIME: day })
  });
  const res = await steadyFetch(`${GIBS}?${params}`, signal, 'default');
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`NASA ${layer}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(view.size, view.size).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, view.size, view.size).data;
}

/** NASA's maps of a year ago, four points to a degree: where snow fell that month, or the one before or after. */
const YEAR_AGO = { width: 1440, height: 720 };
const seasons = new Map<string, Promise<Float32Array | null>>();
function seasonOf(time: number): Promise<Float32Array | null> {
  const { width, height } = YEAR_AGO;
  const now = new Date(time);
  const key = now.toISOString().slice(0, 7);
  const known = seasons.get(key);
  if (known) return known;
  const months = [-13, -12, -11].map((back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + back, 1)).toISOString().slice(0, 10));
  const made = Promise.all(months.map(async (month) => {
    const params = new URLSearchParams({
      SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetMap', SRS: 'EPSG:4326', LAYERS: 'MODIS_Terra_L3_Snow_Cover_Monthly_Average_Pct', STYLES: '',
      FORMAT: 'image/png', TRANSPARENT: 'true', WIDTH: String(width), HEIGHT: String(height), BBOX: '-180,-90,180,90', TIME: month
    });
    const res = await fetch(`${GIBS.replace('epsg3857', 'epsg4326')}?${params}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`snow of ${month}: ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob());
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, width, height).data;
  })).then((maps) => {
    const fell = new Float32Array(width * height);
    for (const px of maps) for (let p = 0; p < fell.length; p++) if (px[p * 4 + 3] > 100) fell[p] = 1;
    blur(fell, width, height, 5); // about a hundred kilometres round
    return fell;
  }).catch((err) => {
    console.warn('[snow] no maps of last year:', err instanceof Error ? err.message : err);
    seasons.delete(key);
    return null;
  });
  seasons.set(key, made);
  return made;
}

interface Snow {
  sure: Float32Array;
  /** When each pixel was seen, in ms; 0 where there was no daylight for a day. */
  seen: Float64Array;
}
/** Each place as it was in its latest daylight, less what lies under cloud now. */
async function snowIn(view: View, time: number, signal: AbortSignal): Promise<Snow> {
  const { size } = view;
  const lons = Float64Array.from({ length: size }, (_, i) => lonOf(view.west + (i + 0.5) * view.res));
  const lats = Float64Array.from({ length: size }, (_, i) => latOf(view.north - (i + 0.5) * view.res));
  const sure = new Float32Array(size * size);
  const seen = new Float64Array(size * size);
  const [land, season] = await Promise.all([nasaMap('OSM_Land_Mask', null, view, signal), seasonOf(time)]);
  /** Share of the land around that had snow a year ago. */
  const usual = (lon: number, lat: number) =>
    season ? season[Math.min(719, Math.floor((90 - lat) * 4)) * YEAR_AGO.width + Math.min(1439, Math.floor((lon + 180) * 4))] : 1;

  // Which source sees each piece of 8 by 8 pixels, and from which moment there is a sunlit picture.
  const cell = 8;
  const n = Math.ceil(size / cell);
  const middle = (c: number) => Math.min(size - 1, c * cell + cell / 2);
  const source = new Int8Array(n * n).fill(-1);
  const moment = new Float64Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const [row, col] = [middle(Math.floor(k / n)), middle(k % n)];
    const lat = lats[row];
    let dry = false;
    for (let y = row - cell / 2; y < row + cell / 2 && !dry; y++) for (let x = col - cell / 2; x < col + cell / 2; x++) if (land[(y * size + x) * 4 + 3] > 127) { dry = true; break; }
    if (dry && Math.abs(lat) > TROPICS && usual(lons[col], lat) > 0.03) source[k] = sourceAt(lons[col], lat);
  }
  const looks = await Promise.all(
    SOURCES.flatMap(({ every, late, look }, s) => {
      const cells = Array.from(source.keys()).filter((k) => source[k] === s);
      const few = Math.max(1, cells.length * 0.04);
      const jobs: Array<Promise<{ s: number; at: number; look: Look | null }>> = [];
      let at = Math.floor(Math.min(time, Date.now() - late) / every) * every;
      for (let step = 0; step < 9; step++) {
        const lit = cells.filter((k) => !moment[k] && sunSine(lons[middle(k % n)], lats[middle(Math.floor(k / n))], at) > LIT);
        if (lit.length >= few) {
          for (const k of lit) moment[k] = at;
          const when = at;
          jobs.push(look(when, view, signal).then((l) => ({ s, at: when, look: l })).catch((err) => {
            if (signal.aborted) throw err;
            console.warn('[snow]', err instanceof Error ? err.message : err);
            return { s, at: when, look: null };
          }));
        }
        at = (Math.ceil(at / (3 * HOUR)) - 1) * 3 * HOUR;
      }
      return jobs;
    })
  );
  // Cloud that has come since, by its height or its cold.
  const has = (s: (v: number) => boolean) => source.some((v, k) => v >= 0 && s(v) && moment[k] > 0);
  const none = (err: unknown) => {
    if (signal.aborted) throw err;
    return null;
  };
  const satellite = lons[size >> 1] > 18 ? 'msg_iodc' : 'msg_fes';
  const [height, heat] = await Promise.all([
    has((v) => v < METEOSAT) ? picture(`${satellite}:cth`, 15, time, view, 'image/png', signal, size >= 256 ? 2 : 1).catch(none) : null,
    has((v) => v >= METEOSAT) ? picture('mumi:worldcloudmap_ir108', 180, Math.min(time, Date.now() - SOURCES[METEOSAT].late), view, 'image/jpeg', signal, 2).catch(none) : null
  ]);

  // Heights come in blocks of several kilometres: round them off.
  let over: Float32Array | null = null;
  if (height) {
    over = new Float32Array(size * size);
    for (let k = 0; k < n * n; k++) {
      const old = time - moment[k] > HOUR;
      const [top, left] = [Math.floor(k / n) * cell, (k % n) * cell];
      for (let row = top; row < Math.min(size, top + cell); row++) for (let col = left; col < Math.min(size, left + cell); col++) {
        const i = (row * size + col) * 4;
        if (height[i + 3] > 100 && (old || heightOf(height[i], height[i + 1], height[i + 2]) > 6_000)) over[row * size + col] = 1;
      }
    }
    const soften = Math.min(12, Math.round(5_000 / view.res));
    if (soften > 0) for (let twice = 0; twice < 2; twice++) blur(over, size, size, soften);
  }

  for (let k = 0; k < n * n; k++) {
    if (source[k] < 0 || !moment[k]) continue;
    const found = looks.find((l) => l.s === source[k] && l.at === moment[k])?.look;
    if (!found) continue;
    const [top, left] = [Math.floor(k / n) * cell, (k % n) * cell];
    for (let row = top; row < Math.min(size, top + cell); row++) {
      for (let col = left; col < Math.min(size, left + cell); col++) {
        const p = row * size + col;
        const i = p * 4;
        if (land[i + 3] < 128) continue;
        seen[p] = moment[k];
        let v = found(i);
        if (v <= 0) continue;
        if (source[k] < METEOSAT) {
          if (over) v *= 1 - smooth(over[p], 0.25, 0.75);
        } else if (heat) v *= 1 - smooth(heat[i], 138, 152);
        sure[p] = v;
      }
    }
  }
  // On the world picture, specks among clouds are ice cloud: snow lies in larger pieces. Where it
  // is rare, only a wide field of it is believed.
  const around = Math.min(24, Math.round(14_000 / view.res));
  if (around > 1 && has((v) => v >= METEOSAT)) {
    const near = sure.slice();
    for (let twice = 0; twice < 2; twice++) blur(near, size, size, around);
    for (let p = 0; p < sure.length; p++) {
      const [row, col] = [Math.floor(p / size), p % size];
      if (sure[p] <= 0 || source[Math.floor(row / cell) * n + Math.floor(col / cell)] < METEOSAT) continue;
      const rare = 1 - smooth(usual(lons[col], lats[row]), 0.2, 0.5);
      sure[p] *= smooth(near[p], 0.28 + 0.5 * rare, 0.5 + 0.45 * rare);
    }
  }
  return { sure, seen };
}

function paint(size: number, sure: (p: number) => number): Promise<ImageBitmap> {
  const img = new ImageData(size, size);
  for (let p = 0, i = 0; p < size * size; p++, i += 4) {
    const v = sure(p);
    if (v > 0) img.data.set([...CYAN, 165 * v], i);
  }
  return createImageBitmap(img);
}
/** Snow in light blue, clear elsewhere, to lie over the satellite picture. */
export async function snowTile(view: View, time: number, signal: AbortSignal): Promise<ImageBitmap> {
  const { sure } = await snowIn(view, time, signal);
  return paint(TILE, (p) => sure[p]);
}
/** For the daily photo: NASA's snow map by the same satellite on the same day. Pink is full snow, yellow patches. */
export async function snowOfDay(view: View, time: number, signal: AbortSignal): Promise<ImageBitmap> {
  const px = await nasaMap('VIIRS_NOAA21_NDSI_Snow_Cover', new Date(time).toISOString().slice(0, 10), view, signal);
  return paint(TILE, (p) => (px[p * 4 + 3] > 100 ? 1 - 0.6 * smooth(px[p * 4 + 1], 160, 235) : 0));
}

/** When snow was last seen lying at a place, in ms; null when none was. */
export async function snowAt(x: number, y: number, time: number, signal: AbortSignal): Promise<number | null> {
  const size = 8;
  const res = 1_500;
  const { sure, seen } = await snowIn({ west: x - (size / 2) * res, north: y + (size / 2) * res, res, size }, time, signal);
  let sum = 0;
  for (const row of [3, 4]) for (const col of [3, 4]) sum += sure[row * size + col] / 4;
  return sum >= 0.5 ? seen[3 * size + 3] || null : null;
}
