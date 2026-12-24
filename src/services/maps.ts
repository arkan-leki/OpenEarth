import type { FieldId } from './forecast';
import type { Lang } from './i18n';

/** What the app can show, and the choices a visitor can make. No map engine in here. */
export type MapId = 'live' | 'hd' | 'radar' | FieldId;
export type OverlayId =
  | 'rain' | 'types' | 'wind' | 'isobars' | 'fires' | 'snow' | 'sight' | 'airports' | 'storms' | 'labels' | 'borders' | 'kurdistan' | 'values' | 'orbits' | 'night' | 'grid' | 'crosshair';

export const isForecast = (map: MapId): map is FieldId => map !== 'live' && map !== 'hd' && map !== 'radar';

export interface Settings {
  lang: Lang;
  utc: boolean;
  hour12: boolean;
  speed: 'slow' | 'medium' | 'fast';
  loopHours: 3 | 6 | 12 | 24;
  temperature: 'C' | 'F';
  wind: 'km/h' | 'mph' | 'm/s' | 'kn';
  opaque: boolean;
  globe: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  lang: 'en', utc: false, hour12: false, speed: 'medium', loopHours: 12, temperature: 'C', wind: 'km/h', opaque: false, globe: false
};

export type Quantity = 'rain' | 'speed' | 'temperature' | 'percent' | 'pressure';
const SPEED = { 'km/h': 1, mph: 0.621371, 'm/s': 1 / 3.6, kn: 0.539957 };
export function convert(quantity: Quantity, v: number, s: Settings): number {
  if (quantity === 'temperature' && s.temperature === 'F') return v * 1.8 + 32;
  if (quantity === 'speed') return v * SPEED[s.wind];
  return v;
}
export function unitOf(quantity: Quantity, s: Settings): string {
  return { temperature: `°${s.temperature}`, speed: s.wind, rain: 'mm/h', percent: '%', pressure: 'hPa' }[quantity];
}
export function valueText(quantity: Quantity, v: number, s: Settings): string {
  const n = convert(quantity, v, s);
  if (quantity === 'rain') return n < 0.1 ? '0' : n.toFixed(1);
  const whole = String(Math.round(n)).replace('-', '−').replace('−0', '0');
  return quantity === 'temperature' ? `${whole}°` : quantity === 'percent' ? `${whole}%` : whole;
}

/** The address bar keeps the view, as `#view=30.1,59,4z/map=temperature`, so a link reopens it. */
export interface View {
  lat: number;
  lon: number;
  /** Zoom as map sites count it, in 256 px tiles; MapLibre counts one less. */
  zoom: number;
}
export const HOME: View = { lat: 30.1, lon: 59, zoom: 4 };
export function readAddress(maps: readonly string[]): { view: View; map: MapId } {
  const [, lat, lon, zoom] = /view=(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)z/.exec(window.location.hash)?.map(Number) ?? [];
  const map = /map=([\w-]+)/.exec(window.location.hash)?.[1];
  const valid = Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(zoom);
  return { view: valid ? { lat, lon, zoom } : HOME, map: map && maps.includes(map) ? (map as MapId) : 'live' };
}
export function writeAddress(view: View, map: MapId): void {
  const digits = view.zoom > 9 ? 3 : view.zoom > 6 ? 2 : 1;
  const short = (v: number) => String(Number(v.toFixed(digits)));
  const place = `#view=${short(view.lat)},${short(view.lon)},${Number(view.zoom.toFixed(1))}z`;
  window.history.replaceState(null, '', map === 'live' ? place : `${place}/map=${map}`);
}
