import { sunSine } from './radarClassify';

/** Small vector overlays: night boundary, coordinate grid, storms, and distances on the ground. */
type Collection = { type: 'FeatureCollection'; features: unknown[] };
export const collection = (features: unknown[]): Collection => ({ type: 'FeatureCollection', features });
export const feature = (type: string, coordinates: unknown, properties: Record<string, unknown> = {}) => ({
  type: 'Feature', properties, geometry: { type, coordinates }
});

/** The line where the sun is on the horizon. */
export function nightBoundary(time: number): Collection {
  const points: Array<[number, number]> = [];
  for (let lon = -180; lon <= 180; lon += 2) {
    // The sun's height changes sign once between the poles along each meridian.
    let lo = -89.9;
    let hi = 89.9;
    const south = sunSine(lon, lo, time) > 0;
    for (let n = 0; n < 24; n++) {
      const mid = (lo + hi) / 2;
      if (sunSine(lon, mid, time) > 0 === south) lo = mid;
      else hi = mid;
    }
    points.push([lon, lo]);
  }
  return collection([feature('LineString', points)]);
}

export function coordinateGrid(): Collection {
  const out: unknown[] = [];
  const name = (v: number, plus: string, minus: string) => `${Math.abs(v)}°${v > 0 ? plus : v < 0 ? minus : ''}`;
  for (let lon = -180; lon < 180; lon += 10) out.push(feature('LineString', [[lon, -85], [lon, 85]], { name: name(lon, 'E', 'W') }));
  for (let lat = -80; lat <= 80; lat += 10) {
    const line = Array.from({ length: 37 }, (_, n) => [-180 + n * 10, lat]);
    out.push(feature('LineString', line, { name: name(lat, 'N', 'S') }));
  }
  return collection(out);
}

export interface Storm {
  name: string;
  lon: number;
  lat: number;
  detail: string;
}
let storms: Promise<Storm[]> | null = null;
/** Tropical cyclones active now, from the UN/EU disaster alert system. */
export function activeStorms(): Promise<Storm[]> {
  storms ??= fetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP')
    .then((res) => res.json())
    .then((data: { features: Array<{ properties: Record<string, never>; geometry: { coordinates: [number, number] } }> }) =>
      data.features
        .filter((f) => f.properties.eventtype === 'TC' && String(f.properties.iscurrent) === 'true')
        .map((f) => ({
          name: String(f.properties.eventname ?? 'Storm').replace(/-\d+$/, ''),
          lon: f.geometry.coordinates[0],
          lat: f.geometry.coordinates[1],
          detail: `Winds up to ${Math.round((f.properties.severitydata as { severity?: number })?.severity ?? 0)} km/h`
        }))
    );
  storms.catch(() => (storms = null));
  return storms;
}

export type LonLat = [number, number];
const RAD = Math.PI / 180;
const EARTH_KM = 6371.0088;
export function pathKm(points: LonLat[]): number {
  let km = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const s = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
    km += 2 * EARTH_KM * Math.asin(Math.sqrt(s));
  }
  return km;
}
export function areaKm2(points: LonLat[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += (b[0] - a[0]) * RAD * (2 + Math.sin(a[1] * RAD) + Math.sin(b[1] * RAD));
  }
  return Math.abs((sum * EARTH_KM ** 2) / 2);
}
/** Points along the shortest way, so a long measured line bends as it does on the ground. */
export function greatCircle(points: LonLat[]): LonLat[] {
  const out: LonLat[] = points.slice(0, 1);
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]].map(([lon, lat]) => [
      Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)
    ]);
    const angle = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    const steps = Math.max(1, Math.ceil(angle / RAD / 2));
    for (let n = 1; n <= steps; n++) {
      const t = n / steps;
      const [p, q] = angle < 1e-9 ? [0, 1] : [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
      const [x, y, z] = [0, 1, 2].map((k) => p * a[k] + q * b[k]);
      let lon = Math.atan2(y, x) / RAD;
      const before = out[out.length - 1][0];
      lon += Math.round((before - lon) / 360) * 360; // stay on the same side of the date line
      out.push([lon, Math.atan2(z, Math.hypot(x, y)) / RAD]);
    }
  }
  return out;
}
