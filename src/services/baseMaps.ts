/** Base imagery definitions, kept free of any globe engine so the HUD stays light. */
export type BaseMapId = 'esri' | 'nasa_today' | 'nasa_yesterday';

export interface BaseMapDefinition {
  id: BaseMapId;
  label: string;
  credit: string;
  hint: string;
}

export const BASE_MAPS: BaseMapDefinition[] = [
  {
    id: 'esri',
    label: 'SATELLITE',
    credit: 'Esri, Maxar, Earthstar Geographics',
    hint: 'High-detail global satellite mosaic'
  },
  {
    id: 'nasa_today',
    label: 'NASA TODAY',
    credit: 'NASA EOSDIS GIBS / VIIRS NOAA-21',
    hint: "Today's real VIIRS satellite pass"
  },
  {
    id: 'nasa_yesterday',
    label: 'NASA YESTERDAY',
    credit: 'NASA EOSDIS GIBS / VIIRS NOAA-21',
    hint: "Yesterday's real VIIRS satellite pass"
  }
];
/** Today / yesterday as `YYYY-MM-DD`, for seeding the date picker. */
export function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

/** Newest day whose cloud photo is complete: a day's last orbits arrive some hours after midnight UTC. */
export const photoCloudDate = (): string => isoDaysAgo(new Date().getUTCHours() < 6 ? 2 : 1);
