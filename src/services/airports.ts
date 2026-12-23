import { dataUrl } from './places';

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
}

/** [code, network, lon, lat] of the airports that report now, from Iowa State University. */
type Airport = [string, string, number, number];
let airports: Promise<Airport[]> | null = null;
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
