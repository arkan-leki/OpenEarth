/** Downloads raw satellite pictures as pixels. Runs in the tile workers. */
const WMS = 'https://view.eumetsat.int/geoserver/wms';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
export const HALF = 20037508.342789244;
export const TILE = 512;
const MINUTE = 60_000;

export interface View {
  west: number;
  north: number;
  /** Metres per pixel. */
  res: number;
  size: number;
}

export const lonOf = (x: number) => (x / HALF) * 180;
export const latOf = (y: number) => (Math.atan(Math.sinh((y / HALF) * Math.PI)) * 180) / Math.PI;

function canvas2d(size: number): OffscreenCanvasRenderingContext2D {
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  return ctx;
}

/**
 * The satellite service answers most requests in a second or two, but now and then leaves one
 * hanging. Asking again after a few seconds, and taking whichever answer comes first, hides that.
 */
export async function steadyFetch(url: string, signal: AbortSignal, cache: RequestCache): Promise<Response> {
  const over = new AbortController();
  const stop = AbortSignal.any([signal, over.signal, AbortSignal.timeout(24_000)]);
  const ask = async (delay: number) => {
    if (delay) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, delay);
        stop.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(stop.reason);
        });
      });
    }
    const res = await fetch(url, { signal: stop, cache });
    const body = await res.blob(); // the hang can also come in the middle of an answer
    return new Response(body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? '' } });
  };
  try {
    return await Promise.any([ask(0), ask(3_500), ask(9_000)]);
  } catch (err) {
    throw signal.aborted ? signal.reason : err;
  } finally {
    over.abort();
  }
}

/**
 * For a frame that is not ready, the service silently answers with an older one. Tiles loaded a
 * minute apart then show different times and their clouds do not meet. Frames this old are final.
 */
export const SETTLED = 45 * MINUTE;

export async function picture(
  layers: string,
  everyMinutes: number,
  time: number,
  view: View,
  format: 'image/png' | 'image/jpeg',
  signal: AbortSignal,
  /** Ask for a picture this many times smaller and enlarge it: much quicker for coarse products. */
  shrink = 1
): Promise<Uint8ClampedArray> {
  const step = everyMinutes * MINUTE;
  const latest = layers.includes('msg_iodc') ? Math.min(time, Date.now() - SETTLED) : time;
  const slot = Math.floor(latest / step) * step;
  const side = view.size * view.res;
  // A satellite occasionally skips a slot: the one before it is the next best thing.
  for (let back = 0; ; back++) {
    const params = new URLSearchParams({
      service: 'WMS',
      version: '1.3.0',
      request: 'GetMap',
      layers,
      styles: '',
      crs: 'EPSG:3857',
      bbox: [view.west, view.north - side, view.west + side, view.north].join(','),
      width: String(view.size / shrink),
      height: String(view.size / shrink),
      format,
      transparent: String(format === 'image/png'),
      time: new Date(slot - back * step).toISOString()
    });
    // For a frame it does not have yet the service quietly sends the one before, so a recent
    // answer kept by the browser could be of another time than the tile next to it.
    const recent = Date.now() - slot < 90 * MINUTE;
    const res = await steadyFetch(`${WMS}?${params}`, signal, recent ? 'reload' : 'default');
    if (res.ok && res.headers.get('content-type')?.startsWith('image/')) {
      const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
      const ctx = canvas2d(view.size);
      // The PNG products are colour codes: blending two of them would give a wrong third.
      ctx.imageSmoothingEnabled = format === 'image/jpeg';
      ctx.drawImage(bitmap, 0, 0, view.size, view.size);
      bitmap.close();
      return ctx.getImageData(0, 0, view.size, view.size).data;
    }
    if (back >= 2) throw new Error(`EUMETSAT ${layers}: ${res.status}`);
  }
}

const TEN = 10 * MINUTE;
const LATE = 9;
const nasaUrl = (layer: string, maxLevel: number, slot: number, level: number, row: number, col: number) =>
  `${GIBS}/${layer}/default/${new Date(slot).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level${maxLevel}/${level}/${row}/${col}.png`;

/**
 * Newest slot NASA has of a satellite. Its frames come out half an hour to an hour late, so the
 * candidates are all asked at once, with one tiny tile each, and by the first tile only.
 */
const newestSlot = new Map<string, { asked: number; slot: Promise<number> }>();
function newestNasa(layer: string, maxLevel: number): Promise<number> {
  const known = newestSlot.get(layer);
  if (known && Date.now() - known.asked < 5 * MINUTE) return known.slot;
  const now = Math.floor(Date.now() / TEN) * TEN;
  const slot = Promise.all(
    Array.from({ length: LATE }, async (_, back) => {
      const res = await fetch(nasaUrl(layer, maxLevel, now - back * TEN, 0, 0, 0), { method: 'HEAD' }).catch(() => null);
      return res?.ok ?? false;
    })
  ).then((there) => now - Math.max(0, there.indexOf(true)) * TEN);
  newestSlot.set(layer, { asked: Date.now(), slot });
  return slot;
}

/** The part of a NASA geostationary layer under map tile z/x/y, at `size` pixels. */
export async function nasaPicture(
  layer: string,
  maxLevel: number,
  time: number,
  tile: { z: number; x: number; y: number },
  size: number,
  signal: AbortSignal
): Promise<Uint8ClampedArray> {
  const level = Math.min(tile.z + Math.log2(size / 256), maxLevel);
  const zoom = 2 ** (level - tile.z); // NASA tiles across one of ours: a fraction when past their detail
  const across = Math.max(1, zoom);
  const px = size / zoom;
  const x0 = Math.floor(tile.x * zoom);
  const y0 = Math.floor(tile.y * zoom);

  const fetchAt = async (slot: number) => {
    return Promise.all(
      Array.from({ length: across * across }, async (_, n) => {
        const col = n % across;
        const row = Math.floor(n / across);
        const res = await fetch(nasaUrl(layer, maxLevel, slot, level, y0 + row, x0 + col), { signal });
        return res.ok ? { col, row, image: await createImageBitmap(await res.blob()) } : null;
      })
    );
  };

  let slot = Math.floor(time / TEN) * TEN;
  const recent = Date.now() - time < LATE * TEN;
  if (recent) slot = Math.min(slot, await newestNasa(layer, maxLevel));
  // NASA publishes a new frame piece by piece, so look for the newest one that is complete here.
  for (let back = 0; back <= 15; back++, slot -= TEN) {
    const parts = await fetchAt(slot);
    if (!parts.every(Boolean)) {
      for (const part of parts) part?.image.close();
      continue;
    }
    if (back > 0 && recent) newestSlot.set(layer, { asked: Date.now(), slot: Promise.resolve(slot) });
    const ctx = canvas2d(size);
    for (const part of parts) {
      if (!part) continue;
      ctx.drawImage(part.image, (x0 + part.col - tile.x * zoom) * px, (y0 + part.row - tile.y * zoom) * px, px, px);
      part.image.close();
    }
    return ctx.getImageData(0, 0, size, size).data;
  }
  throw new Error(`NASA ${layer}: no picture near this time`);
}
