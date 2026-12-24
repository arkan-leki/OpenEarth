import { t, weekdayText } from './i18n';
import { Settings, convert } from './maps';
import type { Place } from './places';
import { Storm, closestPass } from './storms';

/**
 * Saved places and what is coming there. The places stay in this browser; only their positions go to
 * Open-Meteo, for the forecast. There is no server that could wake a closed page, so alerts are
 * given while the page is open somewhere, also in a background tab.
 */
const HOUR = 3_600_000;
const PLACES_KEY = 'openearth-places';
const ALERTS_KEY = 'openearth-alerts';
const SENT_KEY = 'openearth-alerts-sent';
export const MOST_PLACES = 20;

function read<T>(key: string, otherwise: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? otherwise;
  } catch {
    return otherwise;
  }
}
function keep(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows may refuse storage; the choice still holds for this visit.
  }
}
export const placeId = (p: Place) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
export function savedPlaces(): Place[] {
  const list = read<unknown>(PLACES_KEY, []);
  return Array.isArray(list) ? list.filter((p): p is Place => typeof p?.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon)) : [];
}
export const keepPlaces = (places: Place[]) => keep(PLACES_KEY, places.map(({ name, lon, lat }) => ({ name, lon, lat })));
export const alertsWanted = () => read<boolean>(ALERTS_KEY, false) === true;
export const keepAlertsWanted = (on: boolean) => keep(ALERTS_KEY, on);

// ---- What is coming ----------------------------------------------------------------------------
export type WarningKind = 'cyclone' | 'thunder' | 'heavy-rain' | 'heavy-snow' | 'wind' | 'rain' | 'snow';
export interface Warning {
  kind: WarningKind;
  /** When it starts, in ms. */
  at: number;
  /** Millimetres, centimetres, km/h or km, by its kind. */
  amount: number;
  storm?: string;
}
export interface Outlook {
  temperature: number;
  code: number;
  warnings: Warning[];
}
export interface Hourly {
  time: number[];
  precipitation: Array<number | null>;
  snowfall: Array<number | null>;
  weather_code: Array<number | null>;
  wind_gusts_10m: Array<number | null>;
}
/** Rain is told this long ahead, harder weather a day ahead. */
const SOON = 6 * HOUR;
const AHEAD = 24 * HOUR;
const WET = 0.3;
const NEAR_KM = 300;

export function warningsFrom(h: Hourly, now: number): Warning[] {
  // Amounts are for the hour that ends at the given time.
  const hours = h.time
    .map((end, n) => ({ start: end * 1000 - HOUR, rain: h.precipitation[n] ?? 0, snow: h.snowfall[n] ?? 0, code: h.weather_code[n] ?? 0, gust: h.wind_gusts_10m[n] ?? 0 }))
    .filter(({ start }) => start > now - HOUR && start < now + AHEAD);
  const out: Warning[] = [];
  const thunder = hours.find((x) => x.code >= 95);
  if (thunder) out.push({ kind: 'thunder', at: thunder.start, amount: 0 });
  const sum = (of: 'rain' | 'snow') => hours.reduce((total, x) => total + x[of], 0);
  const [rain, snow] = [sum('rain'), sum('snow')];
  const wet = hours.find((x) => x.rain >= WET);
  if (snow >= 10) out.push({ kind: 'heavy-snow', at: hours.find((x) => x.snow > 0)!.start, amount: snow });
  else if (rain >= 30 || hours.some((x) => x.rain >= 10)) out.push({ kind: 'heavy-rain', at: hours.find((x) => x.rain >= WET)!.start, amount: rain });
  else if (wet && wet.start < now + SOON) out.push({ kind: wet.snow > 0 ? 'snow' : 'rain', at: wet.start, amount: rain });
  const windy = hours.filter((x) => x.gust >= 75);
  if (windy.length) out.push({ kind: 'wind', at: windy[0].start, amount: Math.max(...windy.map((x) => x.gust)) });
  return out;
}
export function cycloneWarnings(place: Place, storms: Storm[], now: number): Warning[] {
  return storms.filter((s) => s.active).flatMap((s): Warning[] => {
    const pass = closestPass(s, place, Math.ceil(now / HOUR) * HOUR);
    return pass && pass.km <= NEAR_KM && pass.wind >= 62 ? [{ kind: 'cyclone', at: pass.time, amount: Math.round(pass.km / 10) * 10, storm: s.name }] : [];
  });
}

export async function loadOutlooks(places: Place[], signal: AbortSignal): Promise<Map<string, Outlook>> {
  if (!places.length) return new Map();
  const list = (of: (p: Place) => number) => places.map((p) => of(p).toFixed(3)).join(',');
  const res = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${list((p) => p.lat)}&longitude=${list((p) => p.lon)}&timeformat=unixtime&forecast_days=3` +
      '&current=temperature_2m,weather_code&hourly=precipitation,snowfall,weather_code,wind_gusts_10m',
    { signal }
  );
  if (!res.ok) throw new Error(`forecast: ${res.status}`);
  type Answer = { current: { temperature_2m: number; weather_code: number }; hourly: Hourly };
  // One place comes alone, several as a list.
  const answers = [(await res.json()) as Answer | Answer[]].flat();
  const now = Date.now();
  return new Map(answers.map((a, n) => [placeId(places[n]), { temperature: a.current.temperature_2m, code: a.current.weather_code, warnings: warningsFrom(a.hourly, now) }]));
}

// ---- Telling -----------------------------------------------------------------------------------
export function warningText(w: Warning, s: Settings): string {
  const zone = s.utc ? 'UTC' : undefined;
  const day = (time: number) => new Date(time).toLocaleDateString('en-CA', { timeZone: zone });
  const clock = new Date(w.at).toLocaleTimeString('en-GB', { hour: s.hour12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: s.hour12, timeZone: zone });
  const when = `${day(w.at) === day(Date.now()) ? '' : `${weekdayText(new Date(w.at), zone)} `}\u2066${clock}\u2069`;
  const amount = `\u2066${Math.round(w.kind === 'wind' ? convert('speed', w.amount, s) : w.amount)} ${{ 'heavy-rain': 'mm', 'heavy-snow': 'cm', wind: s.wind, cyclone: 'km' }[w.kind as string] ?? ''}\u2069`;
  const text = {
    cyclone: '{storm} may pass about {amount} away, around {when}',
    thunder: 'Thunderstorm possible, {when}',
    'heavy-rain': 'Heavy rain from {when}, about {amount} in a day',
    'heavy-snow': 'Heavy snow from {when}, about {amount} in a day',
    wind: 'Strong wind from {when}, gusts up to {amount}',
    rain: w.at <= Date.now() ? 'Rain now' : 'Rain from {when}',
    snow: w.at <= Date.now() ? 'Snowfall now' : 'Snowfall from {when}'
  }[w.kind];
  return t(text).replace('{when}', when).replace('{amount}', amount).replace('{storm}', `\u2068${w.storm ?? ''}\u2069`);
}

/** Those not told before. The hour shifts a little with each forecast, so the same news waits half a day. */
export function newWarnings(outlooks: Map<string, Outlook>): Array<{ id: string; warning: Warning }> {
  const now = Date.now();
  const sent = Object.fromEntries(Object.entries(read<Record<string, number>>(SENT_KEY, {})).filter(([, at]) => now - at < 12 * HOUR));
  const fresh = [...outlooks].flatMap(([id, { warnings }]) =>
    warnings.filter((w) => {
      const key = `${id} ${w.kind} ${w.storm ?? ''}`;
      if (sent[key]) return false;
      sent[key] = now;
      return true;
    }).map((warning) => ({ id, warning }))
  );
  keep(SENT_KEY, sent);
  return fresh;
}

const worker = () => navigator.serviceWorker?.register(new URL('sw.js', document.baseURI));
/** Asks for permission to show notifications. False means alerts will only show inside the page. */
export async function allowNotifications(): Promise<boolean> {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return false;
  if ((await Notification.requestPermission()) !== 'granted') return false;
  return worker().then(() => true, () => false);
}
export async function notify(title: string, body: string, place: Place): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  await worker();
  // Phones accept notifications only through a worker.
  const ready = await navigator.serviceWorker.ready;
  await ready.showNotification(title, { body, tag: `${placeId(place)} ${body}`, data: { view: `#view=${place.lat.toFixed(2)},${place.lon.toFixed(2)},7z/map=precipitation` } });
}
