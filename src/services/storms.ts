import { LonLat, collection, feature, greatCircle, pathKm } from './mapFeatures';

/**
 * Tropical storms of the whole world: where they were, where they are, and where they are forecast.
 *
 * GDACS, the disaster alert system of the UN and the EU, passes on the advisories of the US National
 * Hurricane Center (Atlantic, East Pacific) and the Joint Typhoon Warning Center (everywhere else).
 * Both give the highest wind over one minute. New advisories come every 6 or 12 hours.
 */
const GDACS = 'https://www.gdacs.org/gdacsapi/api';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Wind fields: the ring inside which it blows at least this hard, in km/h. */
const FIELDS = [['wind39coordinates', 63], ['wind58coordinates', 93], ['wind74coordinates', 119]] as const;
export interface StormPoint {
  time: number;
  /** Runs on past 180° rather than jumping, so that lines do not cross the map. */
  lon: number;
  lat: number;
  /** Highest wind and gusts, in km/h. */
  wind: number;
  gust: number;
  /** In hPa, where the advisory has one. */
  pressure: number | null;
  forecast: boolean;
  fields: Array<{ wind: number; ring: LonLat[] }>;
}
export interface Storm {
  id: string;
  name: string;
  active: boolean;
  source: string;
  points: StormPoint[];
  /** Where its centre may go. */
  cone: LonLat[] | null;
}

interface ListedEvent {
  properties: { eventid: number; eventname?: string; iscurrent: string | boolean; source?: string };
}
type Item = Record<string, string>;

const nearTurn = (lon: number, to: number) => lon + Math.round((to - lon) / 360) * 360;

export function readTimeline(items: Item[]): StormPoint[] {
  const points: StormPoint[] = [];
  const known = items
    .map((item) => ({ item, time: Date.parse(`${item.advisory_datetime} UTC`), wind: Number(item.wind_speed) * 3.6 }))
    .filter(({ item, time, wind }) => Number.isFinite(time) && wind > 0 && item.latitude !== '' && item.longitude !== '')
    .sort((a, b) => a.time - b.time || Number(b.item.actual === 'True') - Number(a.item.actual === 'True'));
  for (const { item, time, wind } of known) {
    const last = points[points.length - 1];
    if (last?.time === time) continue;
    const lon = nearTurn(Number(item.longitude), last?.lon ?? Number(item.longitude));
    const fields = FIELDS.flatMap(([key, speed]) => {
      const n = (item[key] ?? '').split(',').map(Number);
      if (n.length < 8 || n.some((v) => !Number.isFinite(v))) return [];
      const ring = Array.from({ length: n.length >> 1 }, (_, i): LonLat => [nearTurn(n[i * 2], lon), n[i * 2 + 1]]);
      return [{ wind: speed, ring: [...ring, ring[0]] }];
    });
    points.push({
      time, lon, lat: Number(item.latitude), wind, gust: Number(item.wind_gusts) * 3.6, pressure: Number(item.pressure) || null, forecast: item.actual !== 'True', fields
    });
  }
  return points;
}

async function ask<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  if (res.status === 204) return null; // GDACS says "none" this way
  if (!res.ok) throw new Error(`GDACS: ${res.status}`);
  return res.json() as Promise<T>;
}

async function readStorm({ properties: p }: ListedEvent): Promise<Storm | null> {
  const id = String(p.eventid);
  const active = String(p.iscurrent) === 'true';
  type Details = { properties: { impacts?: Array<{ resource?: { timeline?: string } }> } };
  type Shapes = { features: Array<{ properties: { Class?: string }; geometry: { type: string; coordinates: LonLat[][] } }> };
  const [timeline, shapes] = await Promise.all([
    ask<Details>(`${GDACS}/events/geteventdata?eventtype=TC&eventid=${id}`).then((d) => {
      const url = d?.properties.impacts?.[0]?.resource?.timeline;
      return url?.startsWith(GDACS) ? ask<{ channel: { item: Item | Item[] } }>(url) : null;
    }),
    // Without its cone a storm is still worth showing.
    active ? ask<Shapes>(`${GDACS}/polygons/getgeometry?eventtype=TC&eventid=${id}`).catch(() => null) : null
  ]);
  const all = timeline ? readTimeline([timeline.channel.item].flat()) : [];
  const points = active ? all : all.filter((q) => !q.forecast);
  if (!points.length) return null;
  const now = points.filter((q) => !q.forecast).pop() ?? points[0];
  const cone = shapes?.features.find((f) => f.properties.Class === 'Poly_Cones' && f.geometry.type === 'Polygon')?.geometry.coordinates[0];
  const name = String(p.eventname ?? '').replace(/-\d+$/, '').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) || 'Storm';
  return { id, name, active, source: p.source === 'NOAA' ? 'NHC' : (p.source ?? 'GDACS'), points, cone: cone?.map(([lon, lat]) => [nearTurn(lon, now.lon), lat]) ?? null };
}

let kept: { at: number; storms: Promise<Storm[]> } | null = null;
/** Storms of now and of the past week, which the clock can go back to. */
export function loadStorms(): Promise<Storm[]> {
  if (kept && Date.now() - kept.at < 15 * MINUTE) return kept.storms;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const storms = ask<{ features: ListedEvent[] }>(
    `${GDACS}/events/geteventlist/SEARCH?eventlist=TC&alertlevel=Green;Orange;Red&fromdate=${day(Date.now() - 8 * DAY)}&todate=${day(Date.now() + DAY)}`
  ).then(async (list) => {
    const read = await Promise.allSettled((list?.features ?? []).map(readStorm));
    for (const r of read) if (r.status === 'rejected') console.warn('[storms]', r.reason);
    if (read.length && read.every((r) => r.status === 'rejected')) throw new Error('no storm could be read');
    return read.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
  });
  const entry = { at: Date.now(), storms };
  kept = entry;
  storms.catch(() => kept === entry && (kept = null));
  return storms;
}

/** The storm at one moment, between two advisories on the line that joins them. Null when it was not there. */
export function stormAt({ points }: Storm, time: number): StormPoint | null {
  const last = points[points.length - 1];
  if (time < points[0].time || time > last.time + 6 * HOUR) return null;
  const n = points.findIndex((p) => p.time > time);
  if (n < 0) return last;
  const [a, b] = [points[n - 1], points[n]];
  const part = (time - a.time) / (b.time - a.time);
  const mix = (from: number, to: number) => from + (to - from) * part;
  const near = part < 0.5 ? a : b;
  const [lon, lat] = [mix(a.lon, b.lon), mix(a.lat, b.lat)];
  return {
    time, lon, lat, wind: mix(a.wind, b.wind), gust: mix(a.gust, b.gust), pressure: near.pressure, forecast: b.forecast,
    fields: near.fields.map((f) => ({ wind: f.wind, ring: f.ring.map(([x, y]): LonLat => [x + lon - near.lon, y + lat - near.lat]) }))
  };
}

/** Where to, in degrees from north, and how fast, in km/h. */
export function motionAt(storm: Storm, time: number): { towards: number; speed: number } | null {
  const last = storm.points[storm.points.length - 1].time;
  const to = Math.min(last, time + 6 * HOUR);
  const from = Math.max(storm.points[0].time, to - 6 * HOUR);
  const [a, b] = [stormAt(storm, from), stormAt(storm, to)];
  if (!a || !b || to - from < HOUR) return null;
  const speed = pathKm([[a.lon, a.lat], [b.lon, b.lat]]) / ((to - from) / HOUR);
  const towards = (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;
  return { towards: (towards + 360) % 360, speed };
}

/** The steps of the Saffir-Simpson scale, with their usual colours. */
const STEPS: Array<[from: number, label: string, colour: string]> = [
  [0, 'Tropical depression', '#5ebaff'], [63, 'Tropical storm', '#3fe0c5'], [119, 'Category 1 hurricane', '#fff3b0'],
  [154, 'Category 2 hurricane', '#ffd95c'], [178, 'Category 3 hurricane', '#ffb02e'], [209, 'Category 4 hurricane', '#ff7f2a'], [252, 'Category 5 hurricane', '#ff4f5e']
];
export const strengthOf = (wind: number) => {
  // Advisories round to 5 knots, so a value just under a step belongs to it.
  const step = STEPS.reduce((found, [from], n) => (wind >= from - 1.5 ? n : found), 0);
  return { step, label: STEPS[step][1], colour: STEPS[step][2] };
};
export const STORM_COLOURS = STEPS.map(([, , colour]) => colour);

/** Everything the map draws of the storms at one moment. */
export function stormShapes(storms: Storm[], time: number, label: (p: StormPoint) => string) {
  const lines: unknown[] = [];
  const marks: unknown[] = [];
  for (const storm of storms) {
    const at = stormAt(storm, time);
    if (!at) continue;
    const { id, points, name } = storm;
    // The cone belongs to the newest advisory: beside an older moment it would mislead.
    const newest = points.filter((p) => !p.forecast).pop();
    if (storm.cone && newest && time >= newest.time) lines.push(feature('Polygon', [storm.cone], { kind: 'cone' }));
    for (const f of at.fields) lines.push(feature('Polygon', [f.ring], { kind: 'field', wind: f.wind }));
    for (let n = 1; n < points.length; n++) {
      const [a, b] = [points[n - 1], points[n]];
      lines.push(feature('LineString', greatCircle([[a.lon, a.lat], [b.lon, b.lat]]), { kind: b.forecast ? 'ahead' : 'past', colour: strengthOf(b.wind).colour }));
    }
    for (const p of points) lines.push(feature('Point', [p.lon, p.lat], { id, kind: 'point', colour: strengthOf(p.wind).colour, label: p.time > time ? label(p) : '' }));
    marks.push(feature('Point', [at.lon, at.lat], { id, name, icon: `storm-${strengthOf(at.wind).step}-${at.lat < 0 ? 's' : 'n'}` }));
  }
  return { lines: collection(lines), marks: collection(marks) };
}

/** How near a storm's centre is forecast to come to a place, looked at every hour. */
export function closestPass(storm: Storm, place: { lon: number; lat: number }, from: number): { km: number; time: number; wind: number } | null {
  let best: { km: number; time: number; wind: number } | null = null;
  for (let time = from; time <= storm.points[storm.points.length - 1].time; time += HOUR) {
    const at = stormAt(storm, time);
    if (!at) continue;
    const km = pathKm([[at.lon, at.lat], [place.lon, place.lat]]);
    if (!best || km < best.km) best = { km, time, wind: at.wind };
  }
  return best;
}
