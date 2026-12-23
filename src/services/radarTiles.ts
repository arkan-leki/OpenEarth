import * as maplibregl from 'maplibre-gl';
import type { WeatherKind } from './radarClassify';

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
 * and 'night-shade' only its darkness, to lie over the coloured forecast maps.
 */
export type RadarLayer = 'live' | 'live-beyond' | 'weather' | 'weather-night' | 'night' | 'night-shade';
type Job =
  | { type: RadarLayer; z: number; x: number; y: number; time: number }
  | { type: 'identify'; lon: number; lat: number; time: number };
export type RadarRequest = (Job & { id: number }) | { type: 'abort'; id: number };
export interface RadarReply {
  id: number;
  bitmap?: ImageBitmap;
  packed?: Blob;
  /** False when a satellite did not answer: show it, but do not keep it. */
  whole?: boolean;
  reading?: Reading;
  error?: string;
}

/** What the two Meteosats and MTG can see, west/south/east/north. */
export const RADAR_BOUNDS: [number, number, number, number] = [-70, -70, 116, 70];
export const RADAR_MAX_ZOOM = 7;

const waiting = new Map<number, (reply: RadarReply) => void>();
let workers: Worker[] | null = null;
let nextId = 0;

function run(job: Job, signal?: AbortSignal): Promise<RadarReply> {
  workers ??= [0, 1].map(() => {
    const worker = new Worker(new URL('./radarTiles.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<RadarReply>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    return worker;
  });
  const id = nextId++;
  const worker = workers[id % workers.length];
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

let registered = false;
export function registerRadarTiles(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol('radarwx', async ({ url }, abort) => {
    if (url.startsWith('radarwx://live')) return { data: await createImageBitmap(await packedTile(url, abort.signal)) };
    return { data: (await run(jobOf(url), abort.signal)).bitmap };
  });
}

export const radarTileUrl = (type: RadarLayer, frame: Date): string =>
  `radarwx://${type}/${frame.getTime()}/{z}/{x}/{y}`;

export async function identifyWeather(lon: number, lat: number, frame: Date): Promise<Reading | null> {
  return (await run({ type: 'identify', lon, lat, time: frame.getTime() })).reading ?? null;
}

/** The newest moment for which every one of these EUMETSAT layers is published. */
async function newestOf(layers: string[]): Promise<Date | null> {
  const newest = await Promise.all(
    layers.map(async (layer) => {
      // Asking a single layer costs 6 KB; it names its newest frame as the default time.
      const res = await fetch(
        `https://view.eumetsat.int/geoserver/${layer}/wms?service=WMS&version=1.3.0&request=GetCapabilities`,
        { cache: 'no-store' }
      );
      const time = /name="time" default="([^"]+)"/.exec(await res.text())?.[1];
      return time ? Date.parse(time) : NaN;
    }).map((p) => p.catch(() => NaN))
  );
  const known = newest.filter(Number.isFinite);
  return known.length ? new Date(Math.min(...known)) : null;
}

export const newestLiveFrame = () => newestOf(['mtg_fd/rgb_geocolour']);

