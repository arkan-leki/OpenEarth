/** How far one can see: what airports measure, and in which words to say it. No map engine in here. */
export interface SightStep {
  /** Metres; the step holds below this. */
  below: number;
  id: string;
  label: string;
  colour: string;
}
/** The steps of sea forecasts (half, two and five nautical miles), and one more for the thickest fog. */
export const SIGHT: SightStep[] = [
  { below: 200, id: '0', label: 'You see almost nothing', colour: '#c04bff' },
  { below: 1_000, id: '1', label: 'Very poor visibility', colour: '#ff4d4d' },
  { below: 4_000, id: '2', label: 'Poor visibility', colour: '#ff9a3d' },
  { below: 9_000, id: '3', label: 'Moderate visibility', colour: '#ffe066' },
  { below: Infinity, id: '4', label: 'Good visibility', colour: '#5fd38a' }
];
export const sightStep = (metres: number): SightStep => SIGHT.find((s) => metres < s.below) as SightStep;

const MILE = 1609.34;
/** "Ten kilometres or more" is where the reports stop counting. */
export const FAR = 10_000;

/** Metres from an airport report (METAR), or null when it does not say. */
export function sightOf(raw: string): number | null {
  // What follows these is a forecast or a remark, not now.
  const now = raw.split(/\s(?:TEMPO|BECMG|NOSIG|RMK)\b/)[0];
  if (/\bCAVOK\b/.test(now)) return FAR;
  // Miles, whole or in parts: 10SM, 1 1/2SM, M1/4SM (less than a quarter).
  const miles = /(?:^|\s)(?:(\d{1,2})\s)?[MP]?(\d{1,2})(?:\/(\d{1,2}))?SM\b/.exec(now);
  if (miles) {
    const [, whole, top, under] = miles;
    return Math.min(FAR, (Number(under ? (whole ?? 0) : 0) + Number(top) / Number(under ?? 1)) * MILE);
  }
  // Four digits right after the wind, which may be followed by the range it turns in.
  const metres = /(?:KT|MPS)(?:\s\d{3}V\d{3})?\s(\d{4})(?:NDV)?(?=\s|$)/.exec(now);
  return metres ? (metres[1] === '9999' ? FAR : Number(metres[1])) : null;
}

export function sightText(metres: number): string {
  if (metres >= FAR) return '> 10 km';
  if (metres < 975) return `${Math.max(50, Math.round(metres / 50) * 50)} m`;
  return `${(metres / 1000).toFixed(metres < 5_000 ? 1 : 0).replace('.0', '')} km`;
}
