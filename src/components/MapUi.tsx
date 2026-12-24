import React, { useEffect, useRef, useState } from 'react';
import {
  Check, ChevronDown, ChevronUp, CloudRain, Crosshair, Droplets, Flame, Snowflake, Gauge, Grid3x3, Info, Layers, LocateFixed, LucideIcon,
  MapPin, MapPinned, Menu, Minus, Moon, Orbit, Pause, Play, Plus, Radar, Ruler, Satellite, Search, Settings as Gear, SkipForward, Spline, SquareDashed,
  Cloudy, Eye, Plane, Star, Tag, Thermometer, Tornado, Wind, X
} from 'lucide-react';
import { AirQuality, airStep, loadAirQuality } from '../services/airQuality';
import { FIELDS, gradientOf } from '../services/forecast';
import { MapId, OverlayId, Settings, View, convert, isForecast, unitOf } from '../services/maps';
import { KINDS } from '../services/radarClassify';
import { RAIN_GRADIENT, RAIN_TICKS, SNOW_GRADIENT } from '../services/rainTiles';
import { Lang, LANGS, direction, t, weekdayText } from '../services/i18n';
import { Place, cityName, searchCities } from '../services/places';
import { SIGHT } from '../services/sight';
import { Storm, loadStorms, stormAt, strengthOf } from '../services/storms';
import type { Measuring } from './WeatherMap';

/** Dark see-through surface shared by every control; solid when the visitor prefers that. */
export const PANEL = 'oe-panel rounded-xl text-white shadow-lg shadow-black/20';

// ---- Left: which map ---------------------------------------------------------------------------
type Entry = { label: string; icon: LucideIcon; options: Array<{ id: MapId; label: string }> };
const LIVE: Entry[] = [
  { label: 'Satellite', icon: Satellite, options: [{ id: 'live', label: 'Live' }, { id: 'hd', label: 'HD' }] },
  { label: 'Radar', icon: Radar, options: [{ id: 'radar', label: 'Radar' }] }
];
const FORECASTS: Entry[] = [
  { label: 'Rain & Clouds', icon: CloudRain, options: [{ id: 'precipitation', label: 'Rain & Clouds' }] },
  { label: 'Wind', icon: Wind, options: [{ id: 'wind-speed', label: 'Wind Speed' }, { id: 'wind-gusts', label: 'Wind Gusts' }] },
  { label: 'Temperature', icon: Thermometer, options: [{ id: 'temperature', label: 'Actual' }, { id: 'feels-like', label: 'Feels Like' }] },
  { label: 'Humidity', icon: Droplets, options: [{ id: 'humidity', label: 'Relative' }, { id: 'dew-point', label: 'Dew Point' }, { id: 'wet-bulb', label: 'Wet Bulb' }] },
  { label: 'Pressure', icon: Gauge, options: [{ id: 'pressure', label: 'Pressure' }] }
];
const ENTRIES = [...LIVE, ...FORECASTS];
export const MAP_IDS = ENTRIES.flatMap((e) => e.options.map((o) => o.id));
const entryOf = (map: MapId) => ENTRIES.find((e) => e.options.some((o) => o.id === map)) as Entry;
export function mapTitle(map: MapId): string {
  const e = entryOf(map);
  return e.options.length === 1 ? t(e.label) : `${t(e.label)}: ${t(e.options.find((o) => o.id === map)?.label ?? '')}`;
}

export const MapMenu: React.FC<{ map: MapId; onMap: (map: MapId) => void }> = ({ map, onMap }) => {
  // Open on a computer; on a phone it starts as one line, so that the map stays visible.
  const [open, setOpen] = useState(() => window.innerWidth >= 700 && window.innerHeight >= 440);
  const current = entryOf(map);
  const pick = (id: MapId) => {
    onMap(id);
    if (window.innerWidth < 700) setOpen(false);
  };
  const group = (title: string | null, entries: Entry[]) => (
    <>
      {title && <div className="px-[18px] pt-3 pb-1 text-[11px] font-semibold tracking-[0.1em] rtl:tracking-normal text-white/60">{t(title)}</div>}
      {entries.map((e) => {
        const active = e === current;
        return (
          <React.Fragment key={e.label}>
            <button
              onClick={() => !active && pick(e.options[0].id)}
              aria-current={active}
              className={`mx-2 my-px h-9 px-2.5 flex items-center gap-3 rounded-full text-[15px] font-medium transition-colors ${active ? 'bg-white/25' : 'hover:bg-white/10'}`}
            >
              <e.icon size={18} strokeWidth={2.2} />
              {t(e.label)}
            </button>
            {active && e.options.length > 1 && e.options.map((o) => (
              <button
                key={o.id}
                onClick={() => pick(o.id)}
                aria-pressed={o.id === map}
                className={`mx-2 h-8 px-2.5 flex items-center gap-3 rounded-full text-[14px] transition-colors hover:text-white ${o.id === map ? 'text-white' : 'text-white/55'}`}
              >
                <span className="w-[18px] flex justify-center">{o.id === map && <Check size={16} strokeWidth={2.6} />}</span>
                {t(o.label)}
              </button>
            ))}
          </React.Fragment>
        );
      })}
    </>
  );
  return (
    <div className="flex flex-col items-start gap-1.5 min-h-0 pointer-events-none">
      <div className={`${PANEL} pointer-events-auto h-[52px] pl-2 pr-4 flex items-center gap-2.5 shrink-0`}>
        <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="16" fill="#12806a" />
          <path d="M2.4 21c5-5 9-1 14-4.500S25 7 32.500 11.500A16 16 0 0 1 33 23c-5.500 4.500-9-1.500-15 1.500S8 30.500 5.300 27.700A16 16 0 0 1 2.400 21Z" fill="#c9f2df" />
          <circle cx="18" cy="18" r="16" fill="none" stroke="#fff" strokeWidth="2" />
        </svg>
        <span className="leading-[1.05] tracking-[0.06em] text-[15px]">
          <b className="block font-bold">OPEN</b>
          <span className="block font-medium">EARTH</span>
        </span>
      </div>
      <div dir={direction()} className={`${PANEL} pointer-events-auto w-[172px] flex flex-col min-h-0 ${open ? 'pb-2.5' : ''}`}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="h-9 px-[18px] flex items-center justify-between shrink-0">
          {open ? (
            <span className="text-[11px] font-semibold tracking-[0.1em] rtl:tracking-normal text-white/60">{t('LIVE MAPS')}</span>
          ) : (
            <span className="flex items-center gap-2 text-[13px] font-medium truncate"><Menu size={16} />{t(current.label)}</span>
          )}
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {open && (
          <nav className="flex flex-col overflow-y-auto oe-scroll min-h-0">
            {group(null, LIVE)}
            {group('FORECAST MAPS', FORECASTS)}
          </nav>
        )}
      </div>
    </div>
  );
};

// ---- Right: tools ------------------------------------------------------------------------------
export type PanelId = 'search' | 'settings' | 'about' | 'overlays' | 'saved' | null;
const Round: React.FC<{ title: string; onClick: () => void; active?: boolean; children: React.ReactNode }> = ({ title, onClick, active, children }) => (
  <button
    title={t(title)}
    aria-label={t(title)}
    aria-pressed={active}
    onClick={onClick}
    className={`w-10 h-10 flex items-center justify-center transition-colors ${active ? 'bg-white/25' : 'hover:bg-white/15'}`}
  >
    {children}
  </button>
);
const Pill: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`oe-panel text-white rounded-full overflow-hidden flex flex-col pointer-events-auto shadow-lg shadow-black/20 ${className}`}>{children}</div>
);

export const ToolButtons: React.FC<{
  panel: PanelId;
  onPanel: (panel: PanelId) => void;
  /** Something is coming at a saved place. */
  news: boolean;
  measuring: Measuring;
  onMeasure: (kind: Measuring) => void;
  locating: boolean;
  onLocate: () => void;
  onZoom: (by: number) => void;
}> = ({ panel, onPanel, news, measuring, onMeasure, locating, onLocate, onZoom }) => {
  const toggle = (id: PanelId) => onPanel(panel === id ? null : id);
  const icon = (id: PanelId, Icon: LucideIcon) => (panel === id ? <X size={20} /> : <Icon size={20} />);
  return (
    <div className="h-full flex flex-col justify-between items-end pointer-events-none">
      <div className="flex flex-col gap-1.5">
        <Pill><Round title="Search" active={panel === 'search'} onClick={() => toggle('search')}>{icon('search', Search)}</Round></Pill>
        <Pill><Round title="Settings" active={panel === 'settings'} onClick={() => toggle('settings')}>{icon('settings', Gear)}</Round></Pill>
        <Pill>
          <span className="relative">
            <Round title="Saved places" active={panel === 'saved'} onClick={() => toggle('saved')}>{icon('saved', Star)}</Round>
            {news && panel !== 'saved' && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-300 pointer-events-none" />}
          </span>
        </Pill>
        <Pill className="oe-tall"><Round title="About" active={panel === 'about'} onClick={() => toggle('about')}>{icon('about', Info)}</Round></Pill>
        <Pill className="oe-tall">
          <Round title="Measure distance" active={measuring === 'distance'} onClick={() => onMeasure(measuring === 'distance' ? null : 'distance')}><Ruler size={19} /></Round>
          <Round title="Measure area" active={measuring === 'area'} onClick={() => onMeasure(measuring === 'area' ? null : 'area')}><SquareDashed size={19} /></Round>
        </Pill>
        <Pill>
          <Round title="Show your location" active={locating} onClick={onLocate}><LocateFixed size={20} className={locating ? 'animate-pulse' : ''} /></Round>
        </Pill>
      </div>
      <div className="flex flex-col gap-1.5">
        <Pill><Round title="Map overlays" active={panel === 'overlays'} onClick={() => toggle('overlays')}>{icon('overlays', Layers)}</Round></Pill>
        <Pill>
          <Round title="Zoom in" onClick={() => onZoom(1)}><Plus size={20} /></Round>
          <Round title="Zoom out" onClick={() => onZoom(-1)}><Minus size={20} /></Round>
        </Pill>
      </div>
    </div>
  );
};

// ---- Overlays ----------------------------------------------------------------------------------
interface Overlay {
  id: OverlayId;
  label: string;
  key: string;
  icon: LucideIcon;
  /** Maps it makes sense on. */
  on: (map: MapId) => boolean;
}
const always = () => true;
export const OVERLAYS: Overlay[] = [
  { id: 'rain', label: 'Rain', key: 'R', icon: CloudRain, on: (m) => m === 'radar' || m === 'live' },
  { id: 'types', label: 'Cloud Types, Fog, Dust', key: 'T', icon: Cloudy, on: (m) => m === 'radar' },
  { id: 'wind', label: 'Wind Animation', key: 'W', icon: Wind, on: (m) => m !== 'hd' },
  { id: 'isobars', label: 'Pressure Lines', key: 'I', icon: Spline, on: (m) => m !== 'hd' },
  { id: 'fires', label: 'Active Fires', key: 'F', icon: Flame, on: (m) => !isForecast(m) },
  { id: 'snow', label: 'Snow on the Ground', key: 'H', icon: Snowflake, on: (m) => m === 'live' || m === 'hd' },
  { id: 'sight', label: 'Visibility and Fog', key: 'V', icon: Eye, on: (m) => m !== 'hd' },
  { id: 'airports', label: 'Airports', key: 'A', icon: Plane, on: always },
  { id: 'storms', label: 'Tropical Systems', key: 'S', icon: Tornado, on: always },
  { id: 'labels', label: 'Labels', key: 'L', icon: Tag, on: always },
  { id: 'values', label: 'City Values', key: 'E', icon: Thermometer, on: (m) => m !== 'hd' },
  { id: 'borders', label: 'Border Lines', key: 'B', icon: Minus, on: always },
  { id: 'kurdistan', label: 'Kurdistan Border', key: 'K', icon: MapPinned, on: always },
  { id: 'orbits', label: 'Satellite Orbits', key: 'O', icon: Orbit, on: always },
  { id: 'night', label: 'Night Boundary', key: 'N', icon: Moon, on: (m) => m !== 'hd' },
  { id: 'grid', label: 'Coordinate Grid', key: 'G', icon: Grid3x3, on: always },
  { id: 'crosshair', label: 'Crosshair', key: 'C', icon: Crosshair, on: always }
];
/** Which overlays a map opens with. */
export function overlaysFor(map: MapId): OverlayId[] {
  const base: OverlayId[] = ['labels', 'borders', 'storms'];
  if (map === 'radar') return [...base, 'rain'];
  if (map === 'wind-speed' || map === 'wind-gusts') return [...base, 'wind', 'values'];
  if (map === 'pressure') return [...base, 'isobars', 'values'];
  return isForecast(map) ? [...base, 'values'] : base;
}

export const Side: React.FC<{ title: string; className?: string; children: React.ReactNode }> = ({ title, className = '', children }) => (
  <section dir={direction()} aria-label={t(title)} className={`${PANEL} pointer-events-auto w-[270px] max-w-[calc(100vw-70px)] max-h-full flex flex-col ${className}`}>
    <h2 className="px-4 pt-3 pb-2 text-[16px] font-semibold shrink-0">{t(title)}</h2>
    <div className="overflow-y-auto oe-scroll px-2 pb-2 min-h-0">{children}</div>
  </section>
);

export const OverlaysPanel: React.FC<{ map: MapId; on: ReadonlySet<OverlayId>; onToggle: (id: OverlayId) => void; onStation: () => void; storms: Storm[] | null; onStorm: (storm: Storm) => void }> = ({ map, on, onToggle, onStation, storms, onStorm }) => (
  <Side title="Map Overlays">
    {OVERLAYS.filter((o) => o.on(map)).map((o) => (
      <React.Fragment key={o.id}>
      <button
        onClick={() => onToggle(o.id)}
        aria-pressed={on.has(o.id)}
        className={`w-full h-9 px-2 flex items-center gap-3 rounded-lg text-[14px] hover:bg-white/10 ${on.has(o.id) ? '' : 'text-white/50'}`}
      >
        <o.icon size={18} />
        <span className="flex-1 text-start">{t(o.label)}</span>
        <kbd className="hidden sm:flex w-5 h-5 items-center justify-center rounded border border-white/30 text-[11px] font-sans">{o.key}</kbd>
      </button>
      {o.id === 'sight' && on.has('sight') && (
        <div className="px-2 pb-2 ps-10 text-[12px] leading-snug text-white/75">
          <p className="mb-1">{t('How far you can see now, measured at airports. Zoom in for more.')}</p>
          {SIGHT.map((s, n) => (
            <p key={s.id} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.colour }} />
              <bdi dir="ltr" className="tabular-nums">{['< 200 m', '200 m – 1 km', '1 – 4 km', '4 – 9 km', '> 9 km'][n]}</bdi>
            </p>
          ))}
          <p className="mt-1 flex items-center gap-2"><span className="w-2.5 h-2.5 bg-[#8b4dff]/70" />{t('Fog in the forecast, under 1 km')}</p>
        </div>
      )}
      {o.id === 'storms' && on.has('storms') && storms && (
        <div className="ms-9 mb-1 flex flex-wrap gap-1">
          {storms.filter((s) => s.active).map((s) => (
            <button key={s.id} onClick={() => onStorm(s)} className="h-8 px-3 flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 text-[13px]">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: strengthOf(stormAt(s, Date.now())?.wind ?? 0).colour }} /> {s.name}
            </button>
          ))}
          {!storms.some((s) => s.active) && <span className="text-[12px] text-white/60">{t('No tropical storm anywhere now')}</span>}
        </div>
      )}
      {o.id === 'orbits' && on.has('orbits') && (
        <button onClick={onStation} className="ms-9 mb-1 h-8 px-3 flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 text-[13px]">
          <LocateFixed size={15} /> {t('Find the space station')}
        </button>
      )}
      </React.Fragment>
    ))}
  </Side>
);

// ---- Settings, about ---------------------------------------------------------------------------
function Choice<T extends string | number | boolean>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void;
}) {
  return (
    <div className="px-2 py-1.5">
      <div className="text-[12px] text-white/65 mb-1">{t(label)}</div>
      <div role="group" aria-label={t(label)} className="flex rounded-full bg-black/25 p-0.5">
        {options.map(([v, text]) => (
          <button
            key={text}
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`flex-1 h-7 rounded-full text-[13px] font-medium transition-colors ${v === value ? 'bg-white text-slate-900' : 'text-white/75 hover:text-white'}`}
          >
            <bdi>{t(text)}</bdi>
          </button>
        ))}
      </div>
    </div>
  );
}

export const SettingsPanel: React.FC<{ settings: Settings; onChange: (part: Partial<Settings>) => void }> = ({ settings: s, onChange }) => (
  <Side title="Settings">
    <Choice<Lang> label="Language" value={s.lang} options={LANGS} onChange={(lang) => onChange({ lang })} />
    <Choice label="Time zone" value={s.utc} options={[[false, 'Local'], [true, 'UTC']]} onChange={(utc) => onChange({ utc })} />
    <Choice label="Time format" value={s.hour12} options={[[false, '24-hour'], [true, '12-hour']]} onChange={(hour12) => onChange({ hour12 })} />
    <Choice label="Animation speed" value={s.speed} options={[['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']]} onChange={(speed) => onChange({ speed })} />
    <Choice label="Satellite loop, hours" value={s.loopHours} options={[[3, '3'], [6, '6'], [12, '12'], [24, '24']]} onChange={(loopHours) => onChange({ loopHours })} />
    <Choice label="Temperature" value={s.temperature} options={[['C', '°C'], ['F', '°F']]} onChange={(temperature) => onChange({ temperature })} />
    <Choice label="Wind speed" value={s.wind} options={[['km/h', 'km/h'], ['mph', 'mph'], ['m/s', 'm/s'], ['kn', 'kn']]} onChange={(wind) => onChange({ wind })} />
    <Choice label="Map shape" value={s.globe} options={[[false, 'Flat'], [true, 'Globe']]} onChange={(globe) => onChange({ globe })} />
    <Choice label="Panels" value={s.opaque} options={[[false, 'See-through'], [true, 'Solid']]} onChange={(opaque) => onChange({ opaque })} />
  </Side>
);

/** Each paragraph: its first word in bold, then the text. */
const ABOUT: Record<Lang, Array<[string, string]>> = {
  en: [
    ['Live', 'joins five weather satellites, every 10 minutes. Europe, Africa and the Americas are photographs by day. Asia and the Indian Ocean are infrared clouds over a still map. Pictures of the Americas can be one to two hours old.'],
    ['HD', 'is one sharp NASA photo of each place per day.'],
    ['Radar', 'is rain and snow measured by ground radars, every 10 minutes for two hours. Where no radar reaches, such as Iraq and Iran, EUMETSAT satellites and the forecast model fill in together. Earlier hours come from NASA satellites. Radars that show interference instead of rain are ignored. Click the map to see the rate and the cloud type.'],
    ['Rain & Clouds', "uses the European model (ECMWF), without radar. Past hours are corrected with EUMETSAT clouds and rain and NASA's satellite record; coming hours are the forecast alone."],
    ['Other forecasts', "come from Canada's 15 km world model, ten days ahead."],
    ['Satellite Orbits', 'shows the nine satellites these maps are made from, and the space station (ISS) in yellow, above the place where each one is. Six stay near one spot, with the small loop of their last 24 hours; the others circle the Earth, with their path ahead as a line. Tap one for its job, height and speed. The ISS also has live video from NASA, played by YouTube. Switch it on under Map Overlays.'],
    ['Snow on the Ground', "colours lying snow bright cyan on the satellite maps, so that what stays white is cloud. It needs daylight: at night it shows the snow of the last daylight. Europe, Africa and the Middle East are seen every 10 minutes, India and Central Asia every 15, and the rest of the world every 3 hours, where some ice cloud can still pass for snow. HD uses NASA's snow map of the same day. Snow under cloud cannot be seen. Switch it on under Map Overlays."],
    ['Tropical Systems', 'shows hurricanes, typhoons and cyclones with their path: solid where they have been, dashed where they are forecast. The pale area is where the centre may go. The coloured rings are winds above 63, 93 and 119 km/h. Tap one for its strength and forecast. The data are the advisories of the US National Hurricane Center and the Joint Typhoon Warning Center, passed on by GDACS every 6 to 12 hours; between them the position is estimated. Follow your own authorities for warnings.'],
    ['Visibility and Fog', 'is for drivers and boats. Coloured planes show how far one can see at airports, measured within the last hour or so. Purple areas are where the Canadian model expects fog; at sea it is often the only guide. It misses more than half of all fog, so no purple does not mean no fog. It is not a safety service: follow road signs and marine warnings.'],
    ['Saved Places', 'are kept in this browser only. With alerts on, you hear of rain up to 6 hours ahead, and of heavy rain or snow, thunderstorms, strong wind and passing cyclones, while OpenEarth is open.'],
    ['Kurdistan Border', 'is approximate. It follows the edges of provinces and districts; no official border exists. Switch it on under Map Overlays.']
  ],
  ckb: [
    ['ڕاستەوخۆ', 'وێنەی پێنج مانگی دەستکردی کەشوهەوا پێکەوە دەبەستێت، هەر ١٠ خولەک جارێک. وێنەی ئەوروپا و ئەفریقا و ئەمریکا بە ڕۆژ فۆتۆن. ئاسیا و زەریای هیندی هەوری ژێر سوورن لەسەر نەخشەیەکی جێگیر. وێنەکانی ئەمریکا لەوانەیە یەک بۆ دوو کاتژمێر کۆن بن.'],
    ['وردبینی بەرز', 'ڕۆژی یەک فۆتۆی ڕوونی ناسایە بۆ هەر شوێنێک.'],
    ['ڕادار', 'باران و بەفرە کە ڕاداری زەوی پێواویەتی، هەر ١٠ خولەک جارێک بۆ دوو کاتژمێر. لەو شوێنانەی ڕادار نایانگاتێ، وەک عێراق و ئێران، مانگە دەستکردەکانی EUMETSAT و مۆدێلی پێشبینی پێکەوە پڕی دەکەنەوە. کاتژمێرە کۆنترەکان لە مانگە دەستکردەکانی ناساوەن. ئەو ڕادارانەی لەبری باران تێکچوون پیشان دەدەن پشتگوێ دەخرێن. کرتە لە نەخشەکە بکە بۆ بینینی بڕی باران و جۆری هەور.'],
    ['باران و هەور', 'مۆدێلی ئەوروپی (ECMWF) بەکاردەهێنێت، بەبێ ڕادار. کاتژمێرەکانی ڕابردوو بە هەور و بارانی EUMETSAT و تۆماری ناسا ڕاست دەکرێنەوە. کاتژمێرەکانی داهاتوو تەنیا پێشبینین.'],
    ['پێشبینییەکانی تر', 'لە مۆدێلی جیهانیی ١٥ کیلۆمەتریی کەنەداوەن، بۆ دە ڕۆژی داهاتوو.'],
    ['خولگەی مانگە دەستکردەکان', 'ئەو نۆ مانگە دەستکردە پیشان دەدات کە ئەم نەخشانەیان لێ دروست دەکرێت، لەگەڵ وێستگەی ئاسمانی (ISS) بە زەرد، لەسەر ئەو شوێنەی هەریەکەیان لێیە. شەشیان لە نزیک یەک شوێن دەمێننەوە و هێڵێکی بچووک ٢٤ کاتژمێری ڕابردوویان پیشان دەدات؛ ئەوانی تر بەدەوری زەویدا دەسوڕێنەوە و ڕێگاکەیان بە هێڵ دیارە. کرتە لە یەکێکیان بکە بۆ بینینی کار و بەرزی و خێراییەکەی. ISS ڤیدیۆی ڕاستەوخۆی ناسای هەیە، لە ڕێگەی یوتیوبەوە. لە چینەکانی نەخشە کارای بکە.'],
    ['بەفری سەر زەوی', 'لەسەر نەخشەکانی مانگی دەستکرد بەفری سەر زەوی بە شینی مەیلەو سەوز (فیرۆزەیی) ڕەنگ دەکات، بۆیە ئەوەی بە سپی دەمێنێتەوە هەورە. پێویستی بە ڕووناکی ڕۆژە: بە شەو بەفری دوایین ڕووناکی ڕۆژ پیشان دەدات. ئەوروپا و ئەفریقا و ڕۆژهەڵاتی ناوەڕاست هەر ١٠ خولەک، هیندستان و ئاسیای ناوەڕاست هەر ١٥ خولەک، و شوێنەکانی تر هەر ٣ کاتژمێر دەبینرێن، لەوێ هەندێک هەوری سەهۆڵین لەوانەیە وەک بەفر دەربکەوێت. بەفری ژێر هەور نابینرێت. لە چینەکانی نەخشە دەتوانیت پێی بکەیت.'],
    ['گەردەلوولەکان', 'ڕێگای گەردەلوولەکان پیشان دەدات: هێڵی پڕ بۆ ئەو شوێنانەی پێیدا ڕۆیشتوون، هێڵی پچڕپچڕ بۆ پێشبینی. ناوچە کاڵەکە ئەو شوێنەیە کە ناوەندەکەی دەکرێت بۆی بچێت. بازنە ڕەنگاوڕەنگەکان بای زیاتر لە ٦٣ و ٩٣ و ١١٩ کم/کاتژمێرن. کرتە لە یەکێکیان بکە بۆ بینینی هێز و پێشبینییەکەی. داتاکان لە NHC و JTWCی ئەمریکاوەن، لە ڕێگەی GDACS، هەر ٦ بۆ ١٢ کاتژمێر. بۆ ئاگاداری فەرمی گوێ لە دەسەڵاتی ناوچەکەت بگرە.'],
    ['بینین و تەم', 'بۆ شۆفێر و کەشتییە. فڕۆکە ڕەنگاوڕەنگەکان پیشان دەدەن لە فڕۆکەخانەکان تا چەند دوور دەبینرێت، لە نزیکەی کاتژمێری ڕابردوودا پێوراوە. ناوچە مۆرەکان ئەو شوێنانەن کە مۆدێلی کەنەدی پێشبینی تەم دەکات. زیاتر لە نیوەی تەمەکان نابینێت، بۆیە نەبوونی مۆر واتای نەبوونی تەم نییە. گوێ لە هێماکانی ڕێگا و ئاگاداری دەریایی بگرە.'],
    ['شوێنە پاشەکەوتکراوەکان', 'تەنیا لەم وێبگەڕەدا هەڵدەگیرێن. ئەگەر ئاگادارکردنەوە کارا بێت، تا ٦ کاتژمێر پێشتر لە باران، و لە بارانی بەهێز و بەفری زۆر و هەورەتریشقە و بای بەهێز و گەردەلوول ئاگادار دەکرێیتەوە، تا OpenEarth کراوە بێت.'],
    ['سنووری کوردستان', 'نزیکەییە. بە پێی لێواری پارێزگا و قەزاکانە؛ سنوورێکی فەرمی نییە. لە چینەکانی نەخشە دەتوانیت پێی بکەیت.']
  ],
  ar: [
    ['مباشر', 'يجمع صور خمسة أقمار صناعية للطقس كل 10 دقائق. أوروبا وأفريقيا والأمريكتان صور فوتوغرافية في النهار. آسيا والمحيط الهندي سحب بالأشعة تحت الحمراء فوق خريطة ثابتة. قد يصل عمر صور الأمريكتين إلى ساعة أو ساعتين.'],
    ['عالي الدقة', 'صورة واضحة واحدة من ناسا لكل مكان في اليوم.'],
    ['الرادار', 'مطر وثلج تقيسهما الرادارات الأرضية كل 10 دقائق لمدة ساعتين. حيث لا يصل الرادار، مثل العراق وإيران، تكمل أقمار EUMETSAT ونموذج التوقعات الصورة معًا. الساعات الأقدم من أقمار ناسا. يتم تجاهل الرادارات التي تُظهر تشويشًا بدل المطر. انقر على الخريطة لرؤية شدة المطر ونوع السحب.'],
    ['المطر والغيوم', 'تستخدم النموذج الأوروبي (ECMWF) من دون رادار. تُصحح الساعات الماضية بسحب وأمطار EUMETSAT وسجل ناسا. الساعات القادمة توقعات فقط.'],
    ['التوقعات الأخرى', 'من النموذج العالمي الكندي بدقة 15 كم، لعشرة أيام قادمة.'],
    ['مدارات الأقمار الصناعية', 'تعرض الأقمار الصناعية التسعة التي صُنعت منها هذه الخرائط، ومحطة الفضاء (ISS) بالأصفر، فوق المكان الذي يوجد فيه كل منها. ستة تبقى قرب نقطة واحدة ويظهر مسارها الصغير في آخر 24 ساعة، والبقية تدور حول الأرض ويظهر مسارها كخط. انقر على أحدها لمعرفة عمله وارتفاعه وسرعته. ولمحطة الفضاء بث مباشر من ناسا عبر يوتيوب. فعّلها من طبقات الخريطة.'],
    ['الثلج على الأرض', 'يلوّن الثلج المتراكم بالفيروزي على خرائط الأقمار الصناعية، فما يبقى أبيض هو سحاب. يحتاج إلى ضوء النهار: في الليل يعرض ثلج آخر ضوء نهار. تُرصد أوروبا وأفريقيا والشرق الأوسط كل 10 دقائق، والهند وآسيا الوسطى كل 15 دقيقة، وبقية العالم كل 3 ساعات، وهناك قد يبدو بعض السحاب الجليدي كالثلج. لا يمكن رؤية الثلج تحت السحاب. فعّله من طبقات الخريطة.'],
    ['الأعاصير المدارية', 'تعرض مسار الأعاصير: خط متصل لما مرّت به، ومتقطع للمتوقع. المنطقة الباهتة هي حيث قد يتجه المركز. والحلقات الملونة رياح تزيد على 63 و93 و119 كم/س. انقر على أحدها لمعرفة قوته وتوقعاته. البيانات من نشرات NHC وJTWC الأمريكيتين عبر GDACS كل 6 إلى 12 ساعة. اتبع تحذيرات السلطات في بلدك.'],
    ['الرؤية والضباب', 'للسائقين والقوارب. تُظهر الطائرات الملونة مدى الرؤية في المطارات كما قيس خلال الساعة الأخيرة تقريبًا. والمناطق البنفسجية هي حيث يتوقع النموذج الكندي ضبابًا. وهو يفوّت أكثر من نصف حالات الضباب، فغياب اللون لا يعني غياب الضباب. اتبع إشارات الطريق والتحذيرات البحرية.'],
    ['الأماكن المحفوظة', 'تُحفظ في هذا المتصفح فقط. عند تفعيل التنبيهات تصلك أخبار المطر قبل 6 ساعات، والأمطار والثلوج الغزيرة والعواصف الرعدية والرياح القوية والأعاصير القريبة، ما دام OpenEarth مفتوحًا.'],
    ['حدود كردستان', 'تقريبية. تتبع حواف المحافظات والأقضية، ولا توجد حدود رسمية. يمكنك إظهارها من طبقات الخريطة.']
  ]
};
export const AboutPanel: React.FC<{ lang: Lang }> = ({ lang }) => (
  <Side title="About OpenEarth">
    <div className="px-2 pb-2 text-[13px] leading-relaxed text-white/85 space-y-2.5">
      {ABOUT[lang].map(([name, text]) => <p key={name}><b>{name}</b> {text}</p>)}
      <p dir="ltr" className="text-white/60">Data: EUMETSAT, NASA GIBS, NOAA, JMA, Environment and Climate Change Canada, ECMWF, Copernicus Atmosphere Monitoring Service (CAMS), RainViewer, Open-Meteo, airport reports from Iowa State University (IEM), airports from OurAirports, GDACS. Map: Esri, Maxar, Natural Earth, © OpenStreetMap contributors (OpenMapTiles, OpenFreeMap). Place names: Wikidata. Districts of Iraq and Syria: OCHA (CC BY 3.0 IGO).</p>
    </div>
  </Side>
);

// ---- Search ------------------------------------------------------------------------------------
interface Hit extends Place {
  detail: string;
  storm?: Storm;
}
export const SearchPanel: React.FC<{ lang: Lang; onPick: (hit: Hit) => void }> = ({ lang, onPick }) => {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'none' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) {
      setHits([]);
      setState('idle');
      return;
    }
    const abort = new AbortController();
    setState('busy');
    const timer = window.setTimeout(async () => {
      try {
        const [own, places, storms] = await Promise.all([
          searchCities(query).catch(() => []),
          fetch(`https://geocoding-api.open-meteo.com/v1/search?count=7&language=${lang === 'ar' ? 'ar' : 'en'}&name=${encodeURIComponent(query)}`, { signal: abort.signal }).then((r) => r.json()),
          loadStorms().catch((): Storm[] => [])
        ]);
        type Found = { name: string; admin1?: string; country?: string; longitude: number; latitude: number };
        const found: Hit[] = [
          ...storms.filter((s) => s.name.toLowerCase().includes(query.toLowerCase())).flatMap((s) => {
            const at = s.active && stormAt(s, Date.now());
            return at ? [{ name: s.name, detail: t(strengthOf(at.wind).label), lon: at.lon, lat: at.lat, storm: s }] : [];
          }),
          ...own.map((c) => ({ name: cityName(c, lang), detail: lang === 'en' ? '' : c.name, lon: c.lon, lat: c.lat })),
          ...((places.results ?? []) as Found[]).filter((p) => !own.some((c) => Math.abs(c.lon - p.longitude) + Math.abs(c.lat - p.latitude) < 0.1)).map((p) => ({ name: p.name, detail: [p.admin1, p.country].filter(Boolean).join(', '), lon: p.longitude, lat: p.latitude }))
        ];
        setHits(found);
        setState(found.length ? 'idle' : 'none');
      } catch {
        if (!abort.signal.aborted) setState('failed');
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [text, lang]);
  const note = { idle: '', busy: 'Searching…', none: 'Nothing found. Check the spelling.', failed: 'Search is not answering. Try again.' }[state];
  return (
    <section dir={direction()} aria-label={t('Search')} className={`${PANEL} pointer-events-auto w-[330px] max-w-[calc(100vw-70px)] p-2`}>
      <form onSubmit={(e) => { e.preventDefault(); if (hits[0]) onPick(hits[0]); }}>
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('Find a place or storm…')}
          aria-label={t('Find a place or storm…')}
          className="w-full h-9 px-3 rounded-lg bg-black/25 text-[15px] placeholder:text-white/50 outline-none focus:ring-2 focus:ring-white/40"
        />
      </form>
      {hits.map((h) => (
        <button key={`${h.name}${h.lon}${h.lat}`} onClick={() => onPick(h)} className="w-full px-2 py-1.5 flex items-center gap-2.5 rounded-lg text-start hover:bg-white/10">
          {h.storm ? <Tornado size={17} /> : <MapPin size={17} />}
          <span className="min-w-0">
            <span className="block text-[14px] truncate">{h.name}</span>
            <span className="block text-[12px] text-white/60 truncate">{h.detail}</span>
          </span>
        </button>
      ))}
      {note && !hits.length && <div className="px-2 pt-2 text-[13px] text-white/65">{t(note)}</div>}
    </section>
  );
};

// ---- Clock -------------------------------------------------------------------------------------
type Part = 'year' | 'month' | 'day' | 'hour' | 'minute';
export interface ClockColumn {
  part: Part;
  text: string;
  up: boolean;
  down: boolean;
}
export const Clock: React.FC<{
  columns: ClockColumn[];
  onStep: (part: Part, by: 1 | -1) => void;
  /** Absent on the daily map, which does not play. */
  playing?: boolean;
  onPlay?: () => void;
  atLatest: boolean;
  onLatest: () => void;
  loading: boolean;
}> = ({ columns, onStep, playing, onPlay, atLatest, onLatest, loading }) => (
  <div className={`${PANEL} pointer-events-auto relative h-[70px] px-2.5 flex items-center overflow-hidden`} role="group" aria-label={t('Time')}>
    {loading && <div className="oe-loading absolute inset-x-0 top-0 h-0.5" />}
    {onPlay && (
      <button onClick={onPlay} aria-label={t(playing ? 'Pause' : 'Play')} title={t(playing ? 'Pause' : 'Play')} className="w-10 h-14 flex items-center justify-center">
        {playing ? <Pause size={24} fill="currentColor" strokeWidth={0} /> : <Play size={24} fill="currentColor" strokeWidth={0} />}
      </button>
    )}
    {columns.map((c, n) => (
      <React.Fragment key={c.part}>
        {c.part === 'minute' && columns[n - 1]?.part === 'hour' && <span className="text-white/50 text-[16px] -mx-0.5">:</span>}
        <div className="flex flex-col items-center">
          {([1, -1] as const).map((by) => {
            const can = by === 1 ? c.up : c.down;
            return (
              <React.Fragment key={by}>
                {by === -1 && <span className="px-1.5 text-[16px] font-semibold leading-[18px] tabular-nums whitespace-nowrap">{c.text}</span>}
                <button
                  disabled={!can}
                  onClick={() => onStep(c.part, by)}
                  aria-label={`${by === 1 ? 'Next' : 'Previous'} ${c.part}`}
                  className="w-full min-w-9 h-6 flex items-center justify-center disabled:opacity-25"
                >
                  {by === 1 ? <ChevronUp size={17} strokeWidth={2.5} /> : <ChevronDown size={17} strokeWidth={2.5} />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </React.Fragment>
    ))}
    <button onClick={onLatest} disabled={atLatest} aria-label={t('Go to now')} title={t('Go to now')} className="w-9 h-14 flex items-center justify-center disabled:opacity-30">
      <SkipForward size={18} fill="currentColor" />
    </button>
  </div>
);

// ---- Bottom: legend, scale, position -----------------------------------------------------------
const RainScale: React.FC = () => (
  <div className="flex h-[22px] rounded-md overflow-hidden text-[11px] font-semibold shadow-lg shadow-black/20">
    <span className="px-2 bg-slate-800 text-white leading-[22px]">mm/h</span>
    <span className="flex justify-between px-1.5 min-w-[200px] text-white leading-[22px] [text-shadow:0_0_3px_#000,0_0_2px_#000]" style={{ backgroundImage: RAIN_GRADIENT }}>
      {RAIN_TICKS.map((t) => <span key={t}>{t}</span>)}
      <span />
    </span>
    <span className="px-2 text-slate-800 [text-shadow:none] leading-[22px]" style={{ backgroundImage: SNOW_GRADIENT }}>{t('Snow')}</span>
  </div>
);

export const Legend: React.FC<{ map: MapId; rain: boolean; snow: boolean; types: boolean; past: boolean; settings: Settings }> = ({ map, rain, snow, types, past, settings }) => {
  if (map === 'precipitation') {
    return (
      <div className="space-y-1">
        <div className="oe-panel inline-block text-white rounded-md px-2 py-0.5 text-[11px]">{t(past ? 'Past: satellites and model' : 'Forecast')}</div>
        <RainScale />
      </div>
    );
  }
  const white = snow && (map === 'live' || map === 'hd');
  if (map === 'radar' || (map === 'live' && rain) || white) {
    return (
      <div className="space-y-1">
        {white && (
          <div className="oe-panel w-fit text-white rounded-md px-2 py-1 flex items-center gap-1.5 text-[11px] whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3fdfe8]" /> {t('Snow on the ground, seen by daylight')}
          </div>
        )}
        {map === 'radar' && types && (
          <div className="oe-panel text-white rounded-md px-2 py-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
            {KINDS.filter((k) => k.id !== 'clear').map((k) => (
              <span key={k.id} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: `rgb(${k.rgb.join(',')})` }} />
                {t(k.label).split(/ [/(]/)[0]}
              </span>
            ))}
          </div>
        )}
        {rain && <RainScale />}
      </div>
    );
  }
  if (!isForecast(map)) return null;
  const def = FIELDS[map];
  const { ticks, quantity } = def;
  const step = ticks[1] - ticks[0];
  const range: [number, number] = [ticks[0] - step / 2, ticks[ticks.length - 1] + step / 2];
  return (
    <div className="flex h-[22px] rounded-md overflow-hidden text-[11px] font-semibold shadow-lg shadow-black/20">
      <span className="px-2 bg-slate-800 text-white leading-[22px]">{unitOf(quantity, settings)}</span>
      <span className="flex justify-around min-w-[230px] text-white leading-[22px] [text-shadow:0_0_3px_#000,0_0_2px_#000]" style={{ backgroundImage: gradientOf(map, ...range) }}>
        {ticks.map((t) => <span key={t}>{String(Math.round(convert(quantity, t, settings))).replace('-', '−')}</span>)}
      </span>
    </div>
  );
};

export function positionText({ lat, lon }: View): string {
  const part = (v: number, plus: string, minus: string) => {
    const minutes = Math.round(Math.abs(v) * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}° ${String(minutes % 60).padStart(2, '0')}′ ${v < 0 ? minus : plus}`;
  };
  return `${part(lat, 'N', 'S')}  ${part(lon, 'E', 'W')}`;
}

export const ScaleBar: React.FC<{ metresPerPixel: number }> = ({ metresPerPixel }) => {
  const most = metresPerPixel * 90;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = ([5, 2, 1].find((n) => n * power <= most) ?? 1) * power;
  return (
    <div className="text-right border-b-2 border-white pb-px" style={{ width: metres / metresPerPixel }}>
      {metres >= 1000 ? `${metres / 1000} km` : `${metres} m`}
    </div>
  );
};

// ---- A place's forecast ------------------------------------------------------------------------
interface PlaceWeather {
  current: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number };
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[] };
}
export const sky = (code: number): string =>
  code === 0 ? 'Clear' : code <= 2 ? 'Partly cloudy' : code === 3 ? 'Cloudy' : code <= 48 ? 'Fog' : code <= 57 ? 'Drizzle' : code <= 67 ? 'Rain'
    : code <= 77 ? 'Snow' : code <= 82 ? 'Showers' : code <= 86 ? 'Snow showers' : 'Thunderstorm';

export const PlaceCard: React.FC<{ place: Place; settings: Settings; saved: boolean; onSave: () => void; onClose: () => void }> = ({ place, settings: s, saved, onSave, onClose }) => {
  const [data, setData] = useState<PlaceWeather | null>(null);
  const [air, setAir] = useState<AirQuality | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setData(null);
    setAir(null);
    setFailed(false);
    // An extra: without it the card simply shows the weather alone.
    loadAirQuality(place.lat, place.lon, abort.signal)
      .then((found) => !abort.signal.aborted && setAir(found))
      .catch((err) => !abort.signal.aborted && console.warn('[air]', err));
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.lat.toFixed(3)}&longitude=${place.lon.toFixed(3)}&timezone=auto&forecast_days=6` +
        '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
      { signal: abort.signal }
    )
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setData)
      .catch(() => !abort.signal.aborted && setFailed(true));
    return () => abort.abort();
  }, [place]);
  const temp = (v: number) => `${Math.round(convert('temperature', v, s))}°`.replace('-', '−');
  return (
    <section dir={direction()} aria-label={place.name} className={`${PANEL} pointer-events-auto w-[270px] max-w-[calc(100vw-70px)] p-4`}>
      <div className="flex items-start justify-between">
        <h2 className="flex-1 text-[17px] font-semibold leading-tight">{place.name}</h2>
        <button onClick={onSave} aria-pressed={saved} aria-label={t(saved ? 'Remove from saved places' : 'Save this place')} title={t(saved ? 'Remove from saved places' : 'Save this place')} className="-mt-1.5 w-9 h-9 flex items-center justify-center">
          <Star size={18} className={saved ? 'text-amber-300' : ''} fill={saved ? 'currentColor' : 'none'} />
        </button>
        <button onClick={onClose} aria-label={t('Close')} className="-mt-1.5 -me-2 w-9 h-9 flex items-center justify-center"><X size={18} /></button>
      </div>
      {!data && <p className="mt-1 text-[13px] text-white/65">{t(failed ? 'The forecast is not answering. Try again soon.' : 'Loading…')}</p>}
      {data && (
        <>
          <div className="mt-1 flex items-end gap-3">
            <span className="text-[38px] font-semibold leading-none tabular-nums"><bdi dir="ltr">{temp(data.current.temperature_2m)}</bdi></span>
            <span className="text-[13px] leading-snug text-white/80">
              {t(sky(data.current.weather_code))}<br />
              {t('Wind')} <bdi>{Math.round(convert('speed', data.current.wind_speed_10m, s))} {s.wind}</bdi><br />
              {t('Humidity')} <bdi>{data.current.relative_humidity_2m}%</bdi>
            </span>
          </div>
          {air && air.aqi !== null && (
            <p className="mt-3 flex items-center gap-2 text-[13px] leading-snug">
              <span className="w-2.5 h-2.5 shrink-0 rounded-full" style={{ backgroundColor: airStep(air.aqi).colour }} />
              <span>{t('Air quality')}: {t(airStep(air.aqi).label)} <bdi className="text-white/65 tabular-nums whitespace-nowrap">AQI {Math.round(air.aqi)}</bdi></span>
            </p>
          )}
          <table className="mt-3 w-full text-[13px] tabular-nums">
            <tbody>
              {data.daily.time.map((day, n) => (
                <tr key={day} className="h-6">
                  <td className="font-medium whitespace-nowrap pe-2">{n === 0 ? t('Today') : weekdayText(new Date(`${day}T12:00:00Z`), 'UTC')}</td>
                  <td className="text-white/70 leading-tight">
                    {t(sky(data.daily.weather_code[n]))}
                    {air?.dusty.has(day) && <span className="block text-[12px] text-amber-300">{t('Dust possible')}</span>}
                  </td>
                  <td className="text-end text-sky-300 whitespace-nowrap ps-1"><bdi>{data.daily.precipitation_sum[n] >= 0.5 ? `${Math.round(data.daily.precipitation_sum[n])} mm` : ''}</bdi></td>
                  <td className="text-end w-9"><bdi dir="ltr">{temp(data.daily.temperature_2m_max[n])}</bdi></td>
                  <td className="text-end w-9 text-white/55"><bdi dir="ltr">{temp(data.daily.temperature_2m_min[n])}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
          {air && <p className="mt-2 text-[11px] leading-snug text-white/55">{t('Dust and air quality are rough model estimates.')} <bdi>CAMS, Open-Meteo</bdi></p>}
        </>
      )}
    </section>
  );
};
