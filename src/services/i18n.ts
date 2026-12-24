/** The languages of the app. English texts are the keys, so a missing translation shows in English. */
export const LANGS = [
  ['en', 'English'], ['ar', 'العربية'], ['de', 'Deutsch'], ['es', 'español'], ['fr', 'français'], ['hi', 'हिंदी'], ['it', 'italiano'],
  ['ja', '日本語'], ['ko', '한국어'], ['nl', 'nederlands'], ['pt', 'português'], ['ru', 'русский'], ['tr', 'türkçe'], ['zh', '中文'],
  ['fa', 'فارسی'], ['ckb', 'کوردی']
] as const satisfies ReadonlyArray<readonly [string, string]>;
export type Lang = (typeof LANGS)[number][0];
export const isLang = (value: unknown): value is Lang => LANGS.some(([id]) => id === value);

/** One file of `src/lang`: texts by their English, the paragraphs of About, and names of cities. */
interface Pack {
  words: Record<string, string>;
  about: string[];
  /** By English name and whole degree of latitude, as in "Paris,49". Only where the name differs. */
  cities: Record<string, string>;
}
const FILES = import.meta.glob<Pack>('../lang/*.json', { import: 'default' });
const packs = new Map<Lang, Pack>();
/** A language is downloaded when it is first chosen; do this before `setLang`. */
export async function loadLang(next: Lang): Promise<void> {
  if (next !== 'en' && !packs.has(next)) packs.set(next, await FILES[`../lang/${next}.json`]());
}

let lang: Lang = 'en';
/** Set by the page before anything draws, from the visitor's settings. */
export function setLang(next: Lang): void {
  lang = next;
}
export const t = (text: string): string => packs.get(lang)?.words[text] ?? text;
export const aboutText = (n: number, english: string): string => packs.get(lang)?.about[n] ?? english;
export const cityIn = (of: Lang, name: string, lat: number): string | undefined => packs.get(of)?.cities[`${name},${Math.round(lat)}`];
export const isRtl = (of: Lang): boolean => of === 'ar' || of === 'fa' || of === 'ckb';
export const direction = (): 'rtl' | 'ltr' => (isRtl(lang) ? 'rtl' : 'ltr');
/** The map engine cannot join Hindi letters, so names on the map stay English there. */
export const mapLang = (of: Lang): Lang => (of === 'hi' ? 'en' : of);

// Iraq's Arabic month names are the ones used in the region. All dates keep the digits 0 to 9.
const LOCALE: Partial<Record<Lang, string>> = { en: 'en-GB', ar: 'ar-IQ-u-nu-latn', fa: 'fa-IR-u-ca-gregory-nu-latn', hi: 'hi-IN-u-nu-latn', pt: 'pt-BR', zh: 'zh-CN' };
const dateText = (date: Date, options: Intl.DateTimeFormatOptions, of: Lang = lang) => date.toLocaleDateString(LOCALE[of] ?? of, options);
const length = (of: Lang) => (isRtl(of) ? 'long' : 'short');
// Browsers do not know Kurdish dates.
const MONTHS = [
  'کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'
];
const DAYS: Record<string, string> = {
  Sun: 'یەکشەممە', Mon: 'دووشەممە', Tue: 'سێشەممە', Wed: 'چوارشەممە', Thu: 'پێنجشەممە', Fri: 'هەینی', Sat: 'شەممە'
};
const english = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', options);
export const monthText = (date: Date, zone?: string): string =>
  lang === 'ckb' ? MONTHS[Number(english(date, { month: 'numeric', timeZone: zone })) - 1] : dateText(date, { month: length(lang), timeZone: zone });
export const dayMonthText = (date: Date, zone?: string): string =>
  lang === 'ckb' ? `${english(date, { day: 'numeric', timeZone: zone })} ${monthText(date, zone)}` : dateText(date, { day: 'numeric', month: length(lang), timeZone: zone });
export const weekdayText = (date: Date, zone?: string, of: Lang = lang): string =>
  of === 'ckb' ? DAYS[english(date, { weekday: 'short', timeZone: zone })] : dateText(date, { weekday: length(of), timeZone: zone }, of);
