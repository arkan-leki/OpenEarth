import { AirportReport, airportReport } from './airports';
import { Field, fogExpected } from './forecast';
import { seenByMeteosat } from './radarClassify';
import { Reading, identifyWeather, snowOnGround } from './radarTiles';
import { rainAt } from './fields';
import { FAR } from './sight';

/** What it is like at one place, in one word: the answer to a tap on the map. 'white' is snow lying on the ground. */
export type Condition = 'snow' | 'rain' | 'dust' | 'fog' | 'cloud' | 'clear' | 'white';
export interface Answer {
  is: Condition;
  /** mm/h, for rain and snow. */
  rate?: number;
  /** Said as "possible": only one source sees the fog, or only the satellite the dust. */
  unsure?: boolean;
  /** Which cloud the satellite sees, and how high its top is. */
  seen?: Reading;
  airport?: AirportReport;
  /** When the snow on the ground was seen, in ms. */
  at?: number;
  /** How far one can see, in metres: measured at the airport, or a rough estimate. Missing when nobody knows. */
  sight?: { metres: number; measured: boolean };
  /** Who says so, in words the app can translate. */
  from: string;
}

/** The weather model at the place and hour, through Open-Meteo. */
export interface ModelSky {
  /** Metres above the sea. */
  ground: number;
  code: number;
  visibility: number | null;
  cloud: number;
  rain: number;
  /** The Canadian model, better at fog than the others, expects it here. */
  fog?: boolean;
}

const HOUR = 3_600_000;
/** Less than this, in mm/h, hardly wets the ground and is often a false echo. */
const WET = 0.1;
const AT_AIRPORT_KM = 10;
/** On a slow connection, answer with what has arrived by then. Never without the rain: that would say "cloud" on a shower. */
const PATIENCE = 8_000;

async function modelSky(lon: number, lat: number, time: number): Promise<ModelSky | null> {
  const hour = new Date(Math.round(time / HOUR) * HOUR).toISOString().slice(0, 16);
  const res = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
      `&hourly=weather_code,visibility,cloud_cover,precipitation&start_hour=${hour}&end_hour=${hour}`,
    { signal: AbortSignal.timeout(12_000) }
  );
  if (!res.ok) throw new Error(`model sky: ${res.status}`);
  const { elevation, hourly: h } = await res.json();
  if (typeof h.weather_code[0] !== 'number') return null;
  return { ground: elevation, code: h.weather_code[0], visibility: h.visibility[0], cloud: h.cloud_cover[0] ?? 0, rain: h.precipitation[0] ?? 0 };
}

const isSnow = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86;
/** The top of fog lies close to the ground; the satellite measures from sea level. */
const FOG_TOP = 1_000;

/**
 * Fog, dust, cloud or clear. Scored against 154 airport reports of one winter month: the satellite's
 * cloud heights alone found 2 of 57 fogs and none of 25 dusts, most of them "clear" from above. With
 * the model and the fog picture it is 37 of 57, and 12 false ones in 72. So a nearby airport decides,
 * and without one fog is only certain when satellite and model agree.
 */
export function judgeSky(seen: Reading | null, model: ModelSky | null, airport: AirportReport | null): Answer | null {
  if (airport?.dust) return { is: 'dust', from: 'airport', airport };
  if (airport?.fog) return { is: 'fog', from: 'airport', airport };
  if (seen?.kind === 'dust') return { is: 'dust', unsure: true, from: 'satellite' };
  if (!airport) {
    const near = seen !== null && seen.metres !== null && seen.metres - (model?.ground ?? 0) <= FOG_TOP;
    const above = near || Boolean(seen?.droplets);
    const below = model !== null && (model.fog || model.code === 45 || model.code === 48 || (model.visibility !== null && model.visibility <= 1_000));
    if (above || below) return { is: 'fog', unsure: !(above && below), from: above && below ? 'satellite and model' : above ? 'satellite' : 'model' };
  }
  if (seen) return seen.kind === 'clear' ? { is: 'clear', from: 'satellite' } : { is: 'cloud', seen, from: 'satellite' };
  if (airport) return { is: airport.cloudy ? 'cloud' : 'clear', from: 'airport', airport };
  return model && { is: model.cloud >= 50 ? 'cloud' : 'clear', from: 'model' };
}

/** A look from above this recent also tells that there is no cloud. */
const RECENT = 4.5 * HOUR;

/**
 * `drawn` is the rain and cloud on screen on the Rain & Clouds map, so that the answer never
 * disagrees with the picture; the other maps ask the radar.
 */
export async function conditionAt(...asked: Parameters<typeof lookAt>): Promise<Answer | null> {
  const { sky, model, airport } = await lookAt(...asked);
  if (!sky) return null;
  // Checked against 300 airports: where fog hid everything beyond 1 km, the model said "over 10 km"
  // at every second one. So its good news is not passed on, only its bad news.
  const fog = sky.is === 'fog' ? 1_000 : FAR;
  const metres = airport ? airport.sight : Math.min(fog, model?.visibility ?? FAR);
  const known = airport ? metres !== null : (metres as number) < 9_000;
  return known ? { ...sky, airport: sky.airport ?? airport ?? undefined, sight: { metres: metres as number, measured: Boolean(airport) } } : sky;
}
type Seen = { sky: Answer | null; model: ModelSky | null; airport: AirportReport | null };

async function lookAt(lon: number, lat: number, time: number, drawn: Field | null, rainModel: Field | null): Promise<Seen> {
  const past = time <= Date.now();
  const quiet = (what: string) => (err: unknown) => {
    console.warn(`[tap] ${what}`, err);
    return null;
  };
  const soon = <T>(ask: Promise<T>) => Promise.race([ask, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('too slow')), PATIENCE))]);
  const onMap = drawn?.raw(lon, lat);
  const [wet, seen, plain, airport, white, fog] = await Promise.all([
    onMap ? { rate: Math.max(0, onMap[0] * 3600), snow: onMap[1] < 0.75, from: past ? 'satellite and model' : 'model' }
      : past ? rainAt(lon, lat, time, rainModel).catch(quiet('rain')) : null,
    past && seenByMeteosat(lon, lat) > 0.5 ? soon(identifyWeather(lon, lat, new Date(time))).catch(quiet('satellite')) : null,
    soon(modelSky(lon, lat, time)).catch(quiet('model')),
    soon(airportReport(lon, lat, time)).catch(quiet('airport')),
    past ? soon(snowOnGround(lon, lat, time)).catch(quiet('snow')) : null,
    soon(fogExpected(lon, lat, time)).catch(quiet('fog'))
  ]);
  const model = plain && { ...plain, fog: Boolean(fog) };
  const is = (sky: Answer | null): Seen => ({ sky, model, airport });
  if (wet && wet.rate >= WET) return is({ is: wet.snow ? 'snow' : 'rain', rate: wet.rate, from: wet.from });
  // Drizzle and light snow are easily missed from afar.
  if (airport && airport.km <= AT_AIRPORT_KM && (airport.rain || airport.snow)) return is({ is: airport.snow ? 'snow' : 'rain', from: 'airport', airport });
  if (!wet && model && model.rain >= WET && seen?.kind !== 'clear') return is({ is: isSnow(model.code) ? 'snow' : 'rain', rate: model.rain, from: 'model' });
  const sky = judgeSky(seen, model && onMap ? { ...model, cloud: onMap[2] } : model, airport);
  // An airport or a model can say cloud where the satellite looks down on snow.
  if (white && !drawn && (sky?.is === 'clear' || (!sky?.seen && sky?.is === 'cloud' && time - white < RECENT))) return is({ is: 'white', at: white, from: 'satellite' });
  return is(sky);
}
