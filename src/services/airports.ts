import { dataUrl } from './places';
import { sightOf } from './sight';

/** What a person or instrument at an airport reports: the only sure word on fog and dust. */
export interface AirportReport {
  id: string;
  km: number;
  fog: boolean;
  dust: boolean;
  rain: boolean;
  snow: boolean;
  /** Most of the sky covered. */
  cloudy: boolean;
  /** How far one can see there, in metres. */
  sight: number | null;
}

/** [code, network, lon, lat] of the airports that report now, from Iowa State University. */
type Spot = [string, string, number, number];
let airports: Promise<Spot[]> | null = null;
const loadAirports = () =>
  (airports ??= fetch(dataUrl('airports.json'))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`airports: ${r.status}`))))
    .catch((err) => {
      airports = null;
      throw err;
    }));

/** Fog and dust can differ from one valley to the next. */
const NEAR_KM = 30;
/** Reports come every half hour or hour; an older one says nothing about now. */
const FRESH = 80 * 60_000;

const RAD = Math.PI / 180;
const kmBetween = (lon: number, lat: number, lon2: number, lat2: number) =>
  Math.hypot((((lon2 - lon + 540) % 360) - 180) * Math.cos(lat * RAD), lat2 - lat) * 111.2;

/** Reads the parts of a METAR this app needs. */
export function readMetar(raw: string): Omit<AirportReport, 'id' | 'km'> {
  // What follows these is a forecast or a remark, not the weather now.
  const words = raw.split(/\s(?:TEMPO|BECMG|NOSIG|RMK)\b/)[0].split(/\s+/);
  const weather = words.filter((w) => /^[+-]?(?:MI|BC|PR|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|PL|GR|GS|IC|UP|FG|BR|HZ|FU|DU|SA|SS|DS|PO|VA|SQ)+$/.test(w));
  const has = (pattern: RegExp) => weather.some((w) => pattern.test(w));
  return {
    fog: has(/^(?:FZ)?FG$/),
    dust: has(/DU|SA|SS|DS|PO/),
    snow: has(/SN|SG/),
    rain: has(/DZ|RA/),
    sight: sightOf(raw),
    cloudy: words.some((w) => /^(?:BKN|OVC|VV)/.test(w))
  };
}

export async function airportReport(lon: number, lat: number, time: number): Promise<AirportReport | null> {
  if (Math.abs(Date.now() - time) > FRESH) return null;
  const near = (await loadAirports())
    .map(([id, network, x, y]) => ({ id, network, km: kmBetween(lon, lat, x, y) }))
    .filter((a) => a.km <= NEAR_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, 2);
  const reports = await Promise.all(
    near.map(async ({ id, network, km }) => {
      const res = await fetch(`https://mesonet.agron.iastate.edu/json/current.py?station=${id}&network=${network}`, { signal: AbortSignal.timeout(8_000) });
      const last = res.ok ? (await res.json()).last_ob : null;
      if (!last?.raw || Math.abs(Date.parse(last.utc_valid) - time) > FRESH) return null;
      return { id, km, ...readMetar(last.raw) };
    }).map((p) => p.catch(() => null))
  );
  return reports.find((r) => r !== null) ?? null;
}

// ---- Airports on the map ---------------------------------------------------------------------------
export interface Airport {
  /** The code its reports go by. */
  id: string;
  /** Where those reports are kept; empty when it sends none. */
  network: string;
  lon: number;
  lat: number;
  /** 0 large, 1 medium, 2 small. */
  rank: number;
  /** The code on a ticket, where it has one. */
  code: string;
  name: string;
}
export interface Report extends Omit<AirportReport, 'id' | 'km'> {
  time: number;
  raw: string;
  /** Degrees Celsius. */
  temperature: number | null;
  /** km/h, and the direction it comes from. */
  wind: number | null;
  from: number | null;
}

let list: Promise<Airport[]> | null = null;
/** Names and sizes from OurAirports (public domain), report codes from Iowa State University. */
export const airportList = (): Promise<Airport[]> =>
  (list ??= fetch(dataUrl('airport_list.json'))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`airport list: ${r.status}`))))
    .then((rows: Array<[string, string, number, number, number, string, string]>) =>
      rows.map(([id, network, lon, lat, rank, code, name]) => ({ id, network, lon, lat, rank, code, name: name || id })))
    .catch((err) => {
      list = null;
      throw err;
    }));

const KEEP = 10 * 60_000;
const networks = new Map<string, { at: number; reports: Promise<Map<string, Report>> }>();
/** The newest reports of one country, or one state of the USA; old ones are left out. */
export function reportsOf(network: string): Promise<Map<string, Report>> {
  const known = networks.get(network);
  if (known && Date.now() - known.at < KEEP) return known.reports;
  const reports = fetch(`https://mesonet.agron.iastate.edu/api/1/currents.json?network=${network}`, { signal: AbortSignal.timeout(30_000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`airport reports: ${r.status}`))))
    .then(({ data }) => {
      const found = new Map<string, Report>();
      for (const row of data) {
        const time = Date.parse(row.utc_valid);
        if (!row.raw || !(Math.abs(Date.now() - time) <= FRESH)) continue;
        found.set(row.station, {
          ...readMetar(row.raw), time, raw: row.raw, from: row.drct ?? null,
          temperature: typeof row.tmpf === 'number' ? (row.tmpf - 32) / 1.8 : null,
          wind: typeof row.sknt === 'number' ? row.sknt * 1.852 : null
        });
      }
      return found;
    });
  networks.set(network, { at: Date.now(), reports });
  reports.catch(() => networks.delete(network));
  return reports;
}
