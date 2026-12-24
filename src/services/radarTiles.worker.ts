import { KINDS, WeatherOutput, classifyWeather, darkness } from './radarClassify';
import type { RadarReply, RadarRequest } from './radarTiles';

import { paintTile } from './forecast';
import { precipitationNumbers } from './joinedRain';
import { liveTile } from './liveTile';
import { measuredTile, modelTile, rainAt, setRainState } from './rainTiles';
import { snowAt, snowOfDay, snowTile } from './snow';
import { HALF, TILE, View, latOf, lonOf, picture } from './satellitePictures';

/** Downloads and classifies weather tiles off the main thread, so the globe keeps moving. */
async function weather(view: View, time: number, signal: AbortSignal, night = false): Promise<WeatherOutput> {
  const lonAt = (x: number) => lonOf(view.west + (x + 0.5) * view.res);
  const latAt = (y: number) => latOf(view.north - (y + 0.5) * view.res);
  // Two Meteosats measure cloud height: Indian Ocean (45.5 E) and Atlantic (0 E).
  const satellite = lonAt(view.size / 2) > 18 ? 'msg_iodc' : 'msg_fes';
  const photoReaches = lonAt(0) < 72;
  const [height, dust, geo] = await Promise.all([
    picture(`${satellite}:cth`, 15, time, view, 'image/png', signal),
    picture(`${satellite}:rgb_dust`, 15, time, view, 'image/jpeg', signal),
    photoReaches
      ? picture('mtg_fd:rgb_geocolour', 10, time, view, 'image/jpeg', signal).catch((err) => {
          if (signal.aborted) throw err;
          return null; // temperature alone still gives a usable picture
        })
      : null
  ]);
  return classifyWeather({
    geo,
    height,
    dust,
    width: view.size,
    rows: view.size,
    lonAt,
    latAt,
    time,
    soften: softenRadius(view.res),
    night
  });
}

/** Height comes in blocks of 3-5 km; blur by one to two blocks. */
const softenRadius = (res: number) => Math.min(12, Math.max(1, Math.round(8_000 / res)));

function tileView(z: number, x: number, y: number, pad: number): View {
  const res = (2 * HALF) / (TILE * 2 ** z);
  return {
    west: -HALF + (x * TILE - pad) * res,
    north: HALF - (y * TILE - pad) * res,
    res,
    size: TILE + 2 * pad
  };
}

async function weatherTile(z: number, x: number, y: number, time: number, signal: AbortSignal, night = false) {
  // Extra pixels all round, cut off afterwards, so the softening leaves no seams.
  const pad = softenRadius((2 * HALF) / (TILE * 2 ** z)) + 1;
  const view = tileView(z, x, y, pad);
  const { rgba } = await weather(view, time, signal, night);
  return createImageBitmap(new ImageData(rgba, view.size, view.size), pad, pad, TILE, TILE);
}

/** NASA's night Earth with city lights, visible only where the sun is down. */
async function nightTile(z: number, x: number, y: number, time: number, signal: AbortSignal) {
  const res = await fetch(
    `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`,
    { signal }
  );
  if (!res.ok) throw new Error(`night tile ${res.status}`);
  const photo = await createImageBitmap(await res.blob());
  const size = photo.width;
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(photo, 0, 0);
  photo.close();
  const img = ctx.getImageData(0, 0, size, size);
  darken(img, z, x, y, time, 245);
  return createImageBitmap(img);
}

/** Only the dark of the night, see-through, for the coloured forecast maps. */
function shadeTile(z: number, x: number, y: number, time: number) {
  const img = new ImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) img.data.set([5, 9, 22], i);
  darken(img, z, x, y, time, 128);
  return createImageBitmap(img);
}

/** Opaque up to `most` in full night, clear by day. */
function darken(img: ImageData, z: number, x: number, y: number, time: number, most: number) {
  const size = img.width;
  const step = (2 * HALF) / (size * 2 ** z);
  for (let row = 0, i = 3; row < size; row++) {
    const lat = latOf(HALF - (y * size + row + 0.5) * step);
    for (let col = 0; col < size; col++, i += 4) {
      img.data[i] = most * darkness(lonOf(-HALF + (x * size + col + 0.5) * step), lat, time);
    }
  }
}

/** EUMETSAT's fog picture is green over fog and low cloud, but only in the dark. */
const FOG_GREEN = 150;
async function dropletsAt(x: number, y: number, lon: number, lat: number, time: number, signal: AbortSignal): Promise<boolean> {
  if (lon >= 60 || darkness(lon, lat, time) < 0.8) return false;
  const res = 3_000;
  const size = 3;
  const px = await picture('mtg_fd:rgb_fog', 10, time, { west: x - 1.5 * res, north: y + 1.5 * res, res, size }, 'image/png', signal);
  let green = 0;
  for (let i = 1; i < px.length; i += 4) green += px[i] / (size * size);
  return green >= FOG_GREEN;
}

const mercator = (lon: number, lat: number) => [(lon / 180) * HALF, (Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * HALF];
async function identify(lon: number, lat: number, time: number, signal: AbortSignal) {
  const res = 1_500;
  const size = 25;
  const [x, y] = mercator(lon, lat);
  const [out, droplets] = await Promise.all([
    weather({ west: x - (size / 2) * res, north: y + (size / 2) * res, res, size }, time, signal),
    dropletsAt(x, y, lon, lat, time, signal).catch(() => false)
  ]);
  const middle = (size * size - 1) / 2;
  const kind = KINDS[out.kind[middle]].id;
  return { kind, droplets, metres: kind === 'clear' || kind === 'dust' ? null : out.metres[middle] };
}

const running = new Map<number, AbortController>();
self.onmessage = async ({ data }: MessageEvent<RadarRequest>) => {
  if (data.type === 'abort') {
    running.get(data.id)?.abort();
    return;
  }
  const abort = new AbortController();
  running.set(data.id, abort);
  let reply: RadarReply;
  try {
    if ('state' in data) setRainState(data.state);
    if (data.type === 'identify') {
      reply = { id: data.id, reading: await identify(data.lon, data.lat, data.time, abort.signal) };
    } else if (data.type === 'snow-at') {
      const [x, y] = mercator(data.lon, data.lat);
      reply = { id: data.id, snow: await snowAt(x, y, data.time, abort.signal) };
    } else if (data.type === 'rain-at') {
      reply = { id: data.id, rain: await rainAt(data.lon, data.lat, data.time, data.model) };
    } else if (data.type === 'precipitation') {
      reply = { id: data.id, ...(await precipitationNumbers(data.time, data.box, data.corrected)) };
    } else if (data.type === 'rain' || data.type === 'rain-model' || data.type === 'paint') {
      const { z, x, y } = data;
      const img = await (data.type === 'rain' ? measuredTile(data.source, z, x, y, abort.signal)
        : data.type === 'rain-model' ? modelTile(data.field, z, x, y, abort.signal)
        : paintTile(data.field, data.behind, z, x, y));
      reply = { id: data.id, bitmap: await createImageBitmap(img) };
    } else {
      const { z, x, y, time } = data;
      const live = data.type === 'live' || data.type === 'live-beyond';
      if (live) {
        const { bitmap, whole } = await liveTile(z, x, y, time, abort.signal, data.type === 'live-beyond');
        // Packed small, so playing the loop again needs no downloads.
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        bitmap.close();
        reply = { id: data.id, packed: await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 }), whole };
      } else {
        const bitmap = await (data.type === 'night'
          ? nightTile(z, x, y, time, abort.signal)
          : data.type === 'snow' ? snowTile(tileView(z, x, y, 0), time, abort.signal)
          : data.type === 'snow-day' ? snowOfDay(tileView(z, x, y, 0), time, abort.signal)
          : data.type === 'night-shade' ? shadeTile(z, x, y, time)
          : weatherTile(z, x, y, time, abort.signal, data.type === 'weather-night'));
        reply = { id: data.id, bitmap };
      }
    }
  } catch (err) {
    reply = { id: data.id, error: err instanceof Error ? err.message : String(err) };
  }
  running.delete(data.id);
  self.postMessage(reply, { transfer: [...(reply.bitmap ? [reply.bitmap] : []), ...(reply.grids ?? []).map((g) => g.buffer)] });
};
