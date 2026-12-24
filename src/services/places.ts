import { Lang, cityIn } from './i18n';
import type { LonLat } from './mapFeatures';

export interface Place {
  name: string;
  lon: number;
  lat: number;
}
export const dataUrl = (file: string) => new URL(`data/${file}`, document.baseURI).href;

export interface City extends Place {
  pop: number;
  /** The Arabic name, where known, for searching in any language. The other languages have theirs in `src/lang`. */
  ar?: string;
}
export const cityName = (city: City, lang: Lang): string => (lang === 'ar' ? city.ar : cityIn(lang, city.name, city.lat)) ?? city.name;

let cities: Promise<City[]> | null = null;
export function loadCities(): Promise<City[]> {
  cities ??= readCities();
  cities.catch(() => (cities = null));
  return cities;
}
/** Cities of the world, with the denser list for Iraq and its neighbours. Capitals count for more. */
async function readCities(): Promise<City[]> {
  const [world, region] = await Promise.all(
    ['ne_50m_populated_places_simple.geojson', 'places_middle_east.geojson'].map((f) => fetch(dataUrl(f)).then((r) => r.json()))
  );
  type Raw = { properties: Record<string, number | string>; geometry: { coordinates: LonLat } };
  const read = (f: Raw): City => ({
    name: String(f.properties.name),
    pop: Number(f.properties.pop ?? f.properties.pop_max ?? 0) * (Number(f.properties.adm0cap) === 1 ? 4 : Number(f.properties.regioncap) === 1 ? 2 : 1),
    ar: f.properties.ar as string | undefined,
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1]
  });
  const worldwide = (world.features as Raw[]).map(read);
  const near = new Map(worldwide.map((c) => [c.name, c]));
  // Both lists have the big cities of the region: keep the one that knows its capitals.
  const extra = (region.features as Raw[]).map(read).filter((c) => {
    const same = near.get(c.name);
    return !same || Math.abs(same.lon - c.lon) + Math.abs(same.lat - c.lat) > 1;
  });
  return [...worldwide, ...extra].sort((a, b) => b.pop - a.pop);
}

/** Spellings that differ only by keyboard or by marks count as the same. */
const plain = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/[ھە]/g, 'ه').replace(/[يىێ]/g, 'ی').replace(/ك/g, 'ک').replace(/ڕ/g, 'ر').replace(/ڵ/g, 'ل').replace(/ۆ/g, 'و').replace(/ة/g, 'ه');
export async function searchCities(query: string, lang: Lang): Promise<City[]> {
  const wanted = plain(query);
  return (await loadCities()).filter((c) => [c.name, cityName(c, lang), c.ar].some((n) => n && (plain(n).startsWith(wanted) || plain(n).replace(/^ال/, '').startsWith(wanted)))).slice(0, 5);
}
