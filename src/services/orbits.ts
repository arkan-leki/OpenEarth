import { degreesLat, degreesLong, eciToGeodetic, gstime, json2satrec, propagate } from 'satellite.js';
import type { OMMJsonObject, SatRec } from 'satellite.js';
import type { LonLat } from './mapFeatures';

/** Where the satellites behind this app's own maps and the space station are, from the public orbit records of CelesTrak. */
interface Used {
  /** Number in the satellite catalogue. */
  id: number;
  name: string;
  /** What this app takes from it, or what it is. */
  job: string;
  /** Half the width of ground it sees, in km. */
  reach: number;
  /** Has a neighbour at the same place: its name goes to this side. */
  side?: 'left' | 'right';
}
/** From a height of 36,000 km the pictures are usable up to this far from the point below. */
const DISC = 6870;
export const STATION = 25544;
const USED: Used[] = [
  { id: STATION, name: 'ISS', job: 'Space station with a crew on board', reach: 2250 },
  { id: 54743, name: 'Meteosat-12', job: 'Clouds over Europe and Africa', reach: DISC, side: 'left' },
  { id: 38552, name: 'Meteosat-10', job: 'Cloud heights and rain over Europe and Africa', reach: DISC, side: 'right' },
  { id: 28912, name: 'Meteosat-9', job: 'Clouds and rain over the Middle East and Indian Ocean', reach: DISC },
  { id: 41836, name: 'Himawari-9', job: 'Clouds over East Asia and Australia', reach: DISC },
  { id: 60133, name: 'GOES-19', job: 'Clouds over the Americas', reach: DISC },
  { id: 51850, name: 'GOES-18', job: 'Clouds over the Pacific', reach: DISC },
  { id: 54234, name: 'NOAA-21', job: 'HD photos', reach: 1530 },
  { id: 43013, name: 'NOAA-20', job: 'Active fires', reach: 1530 },
  { id: 39574, name: 'GPM', job: 'Rain in past hours', reach: 450 }
];

export interface Orbiter extends Used {
  record: SatRec;
  /** Minutes for one round. */
  period: number;
  /** Goes round as fast as the Earth turns: it stays near one place, drawing a small figure of eight there each day. */
  still: boolean;
}

const URL = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=json&';
const STORE = 'openearth-orbits-2';
const HOUR = 3_600_000;
/** The records hold for days, and CelesTrak asks not to be called often. */
const FRESH = 12 * HOUR;
const USABLE = 14 * 24 * HOUR;

interface Saved {
  saved: number;
  records: OMMJsonObject[];
}
function stored(): Saved | null {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Saved | null;
    return kept && Array.isArray(kept.records) && Date.now() - kept.saved < USABLE ? kept : null;
  } catch {
    return null;
  }
}
async function ask(query: string): Promise<OMMJsonObject[]> {
  const res = await fetch(URL + query);
  if (!res.ok) throw new Error(`orbits: ${res.status}`);
  return res.json();
}
async function records(): Promise<OMMJsonObject[]> {
  const kept = stored();
  if (kept && Date.now() - kept.saved < FRESH) return kept.records;
  try {
    const all = (await Promise.all([ask('GROUP=weather'), ask('CATNR=39574'), ask(`CATNR=${STATION}`)])).flat();
    const own = all.filter((r) => USED.some((u) => u.id === Number(r.NORAD_CAT_ID)));
    try {
      localStorage.setItem(STORE, JSON.stringify({ saved: Date.now(), records: own }));
    } catch {
      // Without storage they are asked for again on the next visit.
    }
    return own;
  } catch (err) {
    if (kept) return kept.records;
    throw err;
  }
}

let loading: Promise<Orbiter[]> | null = null;
export function loadOrbiters(): Promise<Orbiter[]> {
  loading ??= records().then((list) =>
    USED.flatMap((used) => {
      const found = list.find((r) => Number(r.NORAD_CAT_ID) === used.id);
      if (!found) return [];
      const period = 1440 / Number(found.MEAN_MOTION);
      return [{ ...used, record: json2satrec(found), period, still: period > 1400 && period < 1480 }];
    })
  );
  loading.catch(() => (loading = null));
  return loading;
}

export interface Whereabouts {
  at: LonLat;
  /** Height above the ground, km. */
  height: number;
  /** km a second. */
  speed: number;
}
export function whereIs(sat: Orbiter, time: number): Whereabouts | null {
  const when = new Date(time);
  const found = propagate(sat.record, when);
  if (!found) return null;
  const { longitude, latitude, height } = eciToGeodetic(found.position, gstime(when));
  const { x, y, z } = found.velocity;
  return { at: [degreesLong(longitude), degreesLat(latitude)], height, speed: Math.hypot(x, y, z) };
}

/** The path over the ground between two moments; it runs on past the date line instead of jumping back. */
export function pathOf(sat: Orbiter, from: number, to: number, step = 30_000): LonLat[] {
  const out: LonLat[] = [];
  const steps = Math.max(1, Math.ceil((to - from) / step));
  for (let n = 0; n <= steps; n++) {
    const found = whereIs(sat, from + ((to - from) * n) / steps);
    if (!found) continue;
    const [lon, lat] = found.at;
    out.push([out.length ? near(lon, out[out.length - 1][0]) : lon, lat]);
  }
  return out;
}
const near = (lon: number, before: number) => lon + Math.round((before - lon) / 360) * 360;

const RAD = Math.PI / 180;
/** A circle on the ground, `km` from the middle. */
export function ringAround([lon, lat]: LonLat, km: number): LonLat[] {
  const d = km / 6371.0088;
  const out: LonLat[] = [];
  for (let bearing = 0; bearing <= 360; bearing += 4) {
    const b = bearing * RAD;
    const sin = Math.sin(lat * RAD) * Math.cos(d) + Math.cos(lat * RAD) * Math.sin(d) * Math.cos(b);
    const east = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat * RAD), Math.cos(d) - Math.sin(lat * RAD) * sin);
    out.push([near(lon + east / RAD, out.length ? out[out.length - 1][0] : lon), Math.asin(sin) / RAD]);
  }
  return out;
}
