/**
 * Dust and air quality for one place, from the CAMS global model through Open-Meteo.
 *
 * The model's dust amounts cannot be compared between cities, so each day is judged against the
 * same place's last three months. Scored against airport reports from 2024 to 2026: in Erbil,
 * Kirkuk and Sulaymaniyah this marks two of three heavy dust days, but dust is reported on only
 * about one marked day in five. Call it possible dust, never a warning.
 */
export interface AirQuality {
  /** US air quality index for fine particles now, or null where the model cannot be believed. */
  aqi: number | null;
  /** Days, as YYYY-MM-DD in the place's own time, with far more dust than usual there. */
  dusty: Set<string>;
}

const PAST_DAYS = 92;
const UNUSUAL = 0.9;
/** Below this, in µg/m3, even an unusual amount is not worth a word. */
const LEAST_DUST = 40;
/**
 * The model has far too much dust over some deserts: Riyadh would be "very unhealthy" on a normal
 * day, and over 1000 with coarse dust counted. No index is shown where the usual one is above this.
 */
const BELIEVABLE = 200;

interface Answer {
  current: { time: string; us_aqi_pm2_5: number | null };
  hourly: { time: string[]; dust: Array<number | null>; us_aqi_pm2_5: Array<number | null> };
}

export function dustyDays(times: string[], dust: Array<number | null>, today: string): Set<string> {
  const most = new Map<string, number>();
  times.forEach((time, n) => {
    const value = dust[n];
    const day = time.slice(0, 10);
    if (value !== null) most.set(day, Math.max(most.get(day) ?? 0, value));
  });
  const usual = [...most].filter(([day]) => day < today).map(([, value]) => value);
  const dusty = new Set<string>();
  if (usual.length < PAST_DAYS / 2) return dusty;
  for (const [day, value] of most) {
    if (day < today || value < LEAST_DUST) continue;
    if (usual.filter((v) => v < value).length / usual.length >= UNUSUAL) dusty.add(day);
  }
  return dusty;
}

export function believableIndex(now: number | null, history: Array<number | null>): number | null {
  const known = history.filter((v): v is number => v !== null).sort((a, b) => a - b);
  return known.length && known[known.length >> 1] <= BELIEVABLE ? now : null;
}

export async function loadAirQuality(lat: number, lon: number, signal: AbortSignal): Promise<AirQuality> {
  const res = await fetch(
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&timezone=auto` +
      `&domains=cams_global&past_days=${PAST_DAYS}&forecast_days=6&current=us_aqi_pm2_5&hourly=dust,us_aqi_pm2_5`,
    { signal }
  );
  if (!res.ok) throw new Error(`air quality: ${res.status}`);
  const { current, hourly } = (await res.json()) as Answer;
  return { aqi: believableIndex(current.us_aqi_pm2_5, hourly.us_aqi_pm2_5), dusty: dustyDays(hourly.time, hourly.dust, current.time.slice(0, 10)) };
}

/** The US index's own steps, with colours that read well on the dark card. */
const STEPS: Array<[number, string, string]> = [
  [50, 'Good', '#6fdc8c'], [100, 'Moderate', '#f5d547'], [150, 'Poor for sensitive people', '#ffa14a'],
  [200, 'Unhealthy', '#ff7b72'], [300, 'Very unhealthy', '#d39bff'], [Infinity, 'Hazardous', '#ff8fa3']
];
export const airStep = (aqi: number) => {
  const [, label, colour] = STEPS.find(([most]) => aqi <= most) ?? STEPS[STEPS.length - 1];
  return { label, colour };
};
