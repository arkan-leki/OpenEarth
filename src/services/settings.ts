import { isLang } from './i18n';
import { DEFAULT_SETTINGS, Settings } from './maps';

const KEY = 'openearth-settings';

/** The visitor's choices from last time. A language the app no longer has becomes English. */
export function savedSettings(): Settings {
  try {
    const all: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    return isLang(all.lang) ? all : { ...all, lang: DEFAULT_SETTINGS.lang };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
export function storeSettings(all: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private windows may refuse storage; the choice still holds for this visit.
  }
}
