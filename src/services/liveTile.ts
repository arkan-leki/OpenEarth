import { NIGHT_LIGHT, angleFrom, blur, darkness, heightOf, seenByMeteosat, smooth } from './radarClassify';
import { HALF, latOf, lonOf, nasaPicture, picture } from './satellitePictures';

/**
 * One live picture of Earth out of five weather satellites.
 *
 * Three of them publish GeoColour: a photo by day, and by night infrared clouds with blue fog and
 * city lights. Asia and the Indian Ocean have only infrared for free, so there the clouds are
 * painted white over the ordinary map, dimmed at night, which looks nearly the same.
 */
/** Large tiles: the satellite service is slow per request, not per pixel. */
const TILE = 1024;
/** Extra pixels of cloud height round a tile, so softening it leaves no line between tiles. */
const PAD = 32;
const WIDE = TILE + 2 * PAD;

type TileId = { z: number; x: number; y: number };
type Pixels = Uint8ClampedArray;

const PHOTO = [
  { lon: 0, load: (t: TileId, time: number, s: AbortSignal) => picture('mtg_fd:rgb_geocolour', 10, time, viewOf(t), 'image/jpeg', s) },
  { lon: -75.2, load: (t: TileId, time: number, s: AbortSignal) => nasaPicture('GOES-East_ABI_GeoColor', 7, time, t, TILE, s) },
  { lon: -137, load: (t: TileId, time: number, s: AbortSignal) => nasaPicture('GOES-West_ABI_GeoColor', 7, time, t, TILE, s) }
];
const INDIAN = 45.5;
const HIMAWARI = 140.7;

/** Beyond this many degrees from a satellite its view is too slanted to use. */
const RIM: [number, number] = [63, 70];
/** The Indian Ocean satellite's frames come out up to half an hour late. */
const INDIAN_LAG = 30 * 60_000;
const reach = (angle: number) => 1 - smooth(angle, ...RIM);

const viewOf = ({ z, x, y }: TileId) => {
  const res = (2 * HALF) / (TILE * 2 ** z);
  return { west: -HALF + x * TILE * res, north: HALF - y * TILE * res, res, size: TILE };
};

/** Longitudes and latitudes of the pixels, and how far each satellite is from a coarse grid of them. */
function anglesTo(satLon: number, lons: Float64Array, lats: Float64Array): Float32Array {
  // Distance varies slowly: one value per 16 px block edge, interpolated, is exact enough.
  const n = TILE / 16 + 1;
  const grid = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) grid[r * n + c] = angleFrom(satLon, lons[Math.min(TILE - 1, c * 16)], lats[Math.min(TILE - 1, r * 16)]);
  return grid;
}
function angleAt(grid: Float32Array, col: number, row: number): number {
  const n = TILE / 16 + 1;
  const c = col >> 4;
  const r = row >> 4;
  const fc = (col & 15) / 16;
  const fr = (row & 15) / 16;
  const i = r * n + c;
  return (grid[i] * (1 - fc) + grid[i + 1] * fc) * (1 - fr) + (grid[i + n] * (1 - fc) + grid[i + n + 1] * fc) * fr;
}

const optional = (load: Promise<Pixels>, signal: AbortSignal): Promise<Pixels | null> =>
  load.catch((err) => {
    if (signal.aborted) throw err;
    console.warn('[live] one satellite did not answer:', err instanceof Error ? err.message : err);
    return null; // the other satellites still make a picture
  });

export async function liveTile(z: number, x: number, y: number, time: number, signal: AbortSignal, beyondMeteosat = false): Promise<{ bitmap: ImageBitmap; whole: boolean }> {
  const tile = { z, x, y };
  const view = viewOf(tile);
  const lons = Float64Array.from({ length: TILE }, (_, i) => lonOf(view.west + (i + 0.5) * view.res));
  const lats = Float64Array.from({ length: TILE }, (_, i) => latOf(view.north - (i + 0.5) * view.res));
  // Radar draws Meteosat's half of Earth itself.
  const spread = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (TILE - 1)));
  if (beyondMeteosat && spread.every((c) => spread.every((r) => seenByMeteosat(lons[c], lats[r]) >= 1))) {
    return { bitmap: await createImageBitmap(new ImageData(TILE, TILE)), whole: true };
  }
  const nearest = (grid: Float32Array) => grid.reduce((a, b) => Math.min(a, b), 180);

  const photos = PHOTO.map((p) => ({ ...p, angles: anglesTo(p.lon, lons, lats) })).filter((p) => nearest(p.angles) < RIM[1]);
  const indian = anglesTo(INDIAN, lons, lats);
  const himawari = anglesTo(HIMAWARI, lons, lats);
  // Infrared is needed only where no photo reaches fully.
  let gap = false;
  for (let i = 0; i < indian.length && !gap; i++) gap = !photos.some((p) => p.angles[i] < RIM[0]);
  const useIndian = gap && nearest(indian) < RIM[1];
  const useHimawari = gap && nearest(himawari) < RIM[1];

  const wideView = { west: view.west - PAD * view.res, north: view.north + PAD * view.res, res: view.res, size: WIDE };
  const indianTime = Math.min(time, Date.now() - INDIAN_LAG);
  const [colour, indianIr, indianHeight, himawariIr] = await Promise.all([
    Promise.all(photos.map((p) => optional(p.load(tile, time, signal), signal))),
    useIndian ? optional(picture('msg_iodc:ir108', 15, indianTime, view, 'image/jpeg', signal, 2), signal) : null,
    useIndian ? optional(picture('msg_iodc:cth', 15, indianTime, wideView, 'image/png', signal, 4), signal) : null,
    useHimawari ? optional(nasaPicture('Himawari_AHI_Band13_Clean_Infrared', 6, time, tile, TILE, signal), signal) : null
  ]);

  // Where cloud was measured, and how high: keeps snow and cold desert from looking like cloud.
  let cover: Float32Array | null = null;
  const low = new Float32Array(WIDE * WIDE);
  if (indianHeight) {
    cover = new Float32Array(WIDE * WIDE);
    for (let p = 0, i = 0; p < cover.length; p++, i += 4) {
      if (indianHeight[i + 3] < 100) continue;
      cover[p] = 1;
      low[p] = heightOf(indianHeight[i], indianHeight[i + 1], indianHeight[i + 2]) < 3_500 ? 1 : 0;
    }
    const soften = Math.min(15, Math.max(6, Math.round(9_000 / view.res)));
    // Twice, which rounds off the blocks the heights come in.
    for (const mask of [cover, cover, low, low]) blur(mask, WIDE, WIDE, soften);
  }

  const out = new ImageData(TILE, TILE);
  const d = out.data;
  const LOW_AT_NIGHT = [122, 158, 200];
  for (let row = 0, i = 0; row < TILE; row++) {
    for (let col = 0; col < TILE; col++, i += 4) {
      const p = (row + PAD) * WIDE + col + PAD;
      // Photos: the satellite looking most directly down wins, with a narrow blend between two.
      let best = 180;
      for (let n = 0; n < photos.length; n++) if (colour[n]?.[i + 3]) best = Math.min(best, angleAt(photos[n].angles, col, row));
      let r = 0;
      let g = 0;
      let b = 0;
      let total = 0;
      let photo = 0;
      if (best < RIM[1]) {
        for (let n = 0; n < photos.length; n++) {
          const src = colour[n];
          if (!src) continue;
          const angle = angleAt(photos[n].angles, col, row);
          const weight = (1 - smooth(angle - best, 0, 5)) * (src[i + 3] / 255);
          if (weight <= 0) continue;
          r += src[i] * weight;
          g += src[i + 1] * weight;
          b += src[i + 2] * weight;
          total += weight;
          photo = Math.max(photo, reach(angle) * weight);
        }
      }
      if (total > 0) {
        r /= total;
        g /= total;
        b /= total;
      }

      let cloud = 0;
      let isLow = 0;
      let cold = 0; // 0 warm to 1 coldest: the higher a cloud, the brighter it is drawn
      if (photo < 1) {
        const ia = indianIr ? angleAt(indian, col, row) : 180;
        const ha = himawariIr ? angleAt(himawari, col, row) : 180;
        // NASA's Himawari pictures start at 90 E: hand over gradually east of there.
        const fromHimawari = lons[col] > 0 ? smooth(lons[col], 92, 107) : 1;
        const toIndian = indianIr ? reach(ia) * (himawariIr && himawariIr[i + 3] ? 1 - fromHimawari : 1) : 0;
        const toHimawari = himawariIr && himawariIr[i + 3] ? reach(ha) * (1 - toIndian) : 0;
        // NASA colours the coldest tops; anything coloured is thick high cloud.
        const max = himawariIr ? Math.max(himawariIr[i], himawariIr[i + 1], himawariIr[i + 2]) : 0;
        const icy = himawariIr !== null && max - Math.min(himawariIr[i], himawariIr[i + 1], himawariIr[i + 2]) > 40;
        if (indianIr && toIndian > 0) {
          const ir = indianIr[i];
          // The height map has holes near its rim, which Himawari's sharper view fills.
          const measured = Math.max(cover ? smooth(cover[p], 0.1, 0.9) : 0, icy ? reach(ha) : 0);
          isLow = cover && cover[p] > 0.05 ? low[p] / cover[p] : 0;
          cloud += toIndian * Math.max(measured * (0.22 + 0.74 * smooth(ir, 70, 200)), (cover ? 0.5 : 1) * smooth(ir, 150, 215));
          cold += toIndian * smooth(ir, 90, 225);
        }
        if (himawariIr && toHimawari > 0) {
          cloud += toHimawari * (icy ? 0.96 : 0.92 * smooth(max, 150, 218));
          cold += toHimawari * (icy ? 0.72 + 0.28 * smooth(himawariIr[i + 1] - himawariIr[i + 2], -120, 160) : 0.65 * smooth(max, 150, 225));
        }
      }

      const alpha = photo + cloud * (1 - photo);
      if (alpha <= 0) continue;
      const dark = cloud > 0 ? darkness(lons[col], lats[row], time) : 0;
      const share = (cloud * (1 - photo)) / alpha;
      const cloudAt = (c: number) => {
        const high = 250 * (NIGHT_LIGHT[c] * (1 - cold) + 0.93 * cold);
        const night = high * (1 - isLow) + LOW_AT_NIGHT[c] * isLow;
        return (205 + 48 * cold) * (1 - dark) + night * dark;
      };
      d[i] = r * (1 - share) + cloudAt(0) * share;
      d[i + 1] = g * (1 - share) + cloudAt(1) * share;
      d[i + 2] = b * (1 - share) + cloudAt(2) * share;
      d[i + 3] = 255 * alpha * (beyondMeteosat ? 1 - seenByMeteosat(lons[col], lats[row]) : 1);
    }
  }
  const whole = !colour.includes(null) && (!useIndian || Boolean(indianIr && indianHeight)) && (!useHimawari || Boolean(himawariIr));
  return { bitmap: await createImageBitmap(out), whole };
}
