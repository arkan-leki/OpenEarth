import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  AboutPanel, Clock, ClockColumn, Legend, MAP_IDS, MapMenu, OVERLAYS, OverlaysPanel, PanelId, PlaceCard, ScaleBar, SearchPanel,
  SettingsPanel, ToolButtons, mapTitle, overlaysFor, positionText
} from './components/MapUi';
import { AirportCard } from './components/AirportCard';
import { SavedPanel, StormCard } from './components/Saved';
import type { Airport } from './services/airports';
import { StationVideo } from './components/StationVideo';
import type { MapApi, Measuring } from './components/WeatherMap';
import {
  MOST_PLACES, Outlook, allowNotifications, alertsWanted, cycloneWarnings, keepAlertsWanted, keepPlaces, loadOutlooks, newWarnings, notify, placeId, savedPlaces, warningText
} from './services/alerts';
import type { Place } from './services/places';
import { Storm, loadStorms, stormAt } from './services/storms';
import { dayMonthText, direction, monthText, setLang, t as tr } from './services/i18n';
import { isoDaysAgo, photoCloudDate } from './services/baseMaps';
import { ECMWF_CREDIT, newestRun } from './services/ecmwf';
import { FORECAST_CREDIT, forecastTimes } from './services/forecast';
import { DEFAULT_SETTINGS, MapId, OverlayId, Settings, View, isForecast, readAddress, writeAddress } from './services/maps';
import { RADAR_LOOP, rainMoments } from './services/rainTiles';
import { newestLiveFrame } from './services/startup';

const WeatherMap = React.lazy(() => import('./components/WeatherMap').then((m) => ({ default: m.WeatherMap })));

/** One empty list for all, so that the map does not redraw while waiting. */
const NO_STORMS: Storm[] = [];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How far back the satellite pictures can be stepped. */
const HISTORY = 7 * DAY;
/** First full day of the NOAA-21 photo in NASA's archive that this app offers. */
const HD_FIRST = '2024-01-01';
const HOLD = { slow: 900, medium: 450, fast: 180 };
const SETTINGS_KEY = 'openearth-settings';

function savedSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
const CREDIT: Partial<Record<MapId, string>> = {
  live: 'EUMETSAT, NOAA GOES, JMA Himawari, NASA GIBS, Esri',
  hd: 'NASA GIBS, VIIRS NOAA-21',
  radar: 'ECCC, EUMETSAT, NOAA, JMA, NASA, Esri'
};

export const GlobeView: React.FC = () => {
  const [{ view: start, map: startMap }] = useState(() => readAddress(MAP_IDS));
  const [map, setMapId] = useState<MapId>(startMap);
  const [overlays, setOverlays] = useState<ReadonlySet<OverlayId>>(() => new Set(overlaysFor(startMap)));
  const [settings, setSettings] = useState(savedSettings);
  setLang(settings.lang); // before anything below reads a text
  const [panel, setPanel] = useState<PanelId>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [stormList, setStormList] = useState<Storm[] | null>(null);
  const [stormId, setStormId] = useState<string | null>(null);
  const [airport, setAirport] = useState<Airport | null>(null);
  const [saved, setSaved] = useState(savedPlaces);
  const [forecasts, setForecasts] = useState<Map<string, Outlook>>(new Map());
  const [alerts, setAlerts] = useState(alertsWanted);
  const [told, setTold] = useState<Array<{ place: Place; text: string }>>([]);
  const [view, setView] = useState<View>(start);
  const [scale, setScale] = useState(9784);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [video, setVideo] = useState(false);
  const [locating, setLocating] = useState(false);
  const [measure, setMeasure] = useState<{ kind: Measuring; done: boolean; text: string; points: number }>({ kind: null, done: false, text: '', points: 0 });
  const api = useRef<MapApi | null>(null);

  // ---- Time ----------------------------------------------------------------------------------
  /** Every moment the current map can show, oldest first. */
  const [moments, setMoments] = useState<{ map: string; list: number[]; now: number } | null>(null);
  /** The chosen moment; null follows the newest. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [day, setDay] = useState(photoCloudDate);
  const [playing, setPlaying] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  // Precipitation also has the past week, and its own model.
  const family = map === 'precipitation' ? map : isForecast(map) ? 'forecast' : map;

  useEffect(() => {
    if (family === 'hd') return;
    let current = true;
    const look = async () => {
      if (document.hidden) return;
      try {
        if (family === 'forecast') {
          const { times } = await forecastTimes();
          const now = [...times].reverse().find((t) => t <= Date.now()) ?? times[0];
          if (current) setMoments({ map: family, list: times, now });
        } else if (family === 'precipitation') {
          const end = (await newestRun()) + 10 * DAY;
          const now = Math.floor(Date.now() / HOUR) * HOUR;
          const list = Array.from({ length: (end - now + HISTORY) / HOUR + 1 }, (_, n) => now - HISTORY + n * HOUR);
          if (current) setMoments((old) => (old?.map === family && old.now === now && old.list.length === list.length ? old : { map: family, list, now }));
        } else if (family === 'radar') {
          const list = await rainMoments(HISTORY);
          const last = list[list.length - 1];
          if (current) setMoments((old) => (old?.map === family && old.now === last ? old : { map: family, list, now: last }));
        } else {
          const newest = await newestLiveFrame();
          if (!newest) throw new Error('no satellite frame');
          const step = 10 * MINUTE;
          const last = Math.floor(newest / step) * step;
          const list = Array.from({ length: HISTORY / step + 1 }, (_, n) => last - HISTORY + n * step);
          if (current) setMoments((old) => (old?.map === family && old.now === last ? old : { map: family, list, now: last }));
        }
        if (current) setProblem(null);
      } catch (err) {
        console.warn('[time]', err);
        if (current) setProblem(family === 'forecast' || family === 'precipitation' ? 'The forecast service is not answering' : 'The satellite service is not answering');
      }
    };
    void look();
    const timer = window.setInterval(look, 5 * MINUTE);
    document.addEventListener('visibilitychange', look);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [family]);

  const known = moments?.map === family ? moments : null;
  /** Newest moment at or before `t` that exists. */
  const snap = useCallback(
    (t: number) => {
      if (!known) return null;
      let found = known.list[0];
      for (const m of known.list) {
        if (m > t) break;
        found = m;
      }
      return found;
    },
    [known]
  );
  const time = known ? (chosen === null ? known.now : snap(chosen)) : null;

  /** The moments the play button runs through. */
  const loop = useMemo(() => {
    if (!known) return [];
    if (family === 'forecast') return known.list.filter((t) => t >= known.now);
    if (family === 'precipitation') return known.list.filter((t) => t >= known.now - 3 * HOUR);
    if (family === 'radar') return known.list.filter((t) => t >= known.now - RADAR_LOOP);
    const step = { 3: 10, 6: 20, 12: 30, 24: 60 }[settings.loopHours] * MINUTE;
    const frames = Array.from({ length: (settings.loopHours * HOUR) / step + 1 }, (_, n) => known.now - settings.loopHours * HOUR + n * step);
    return [...new Set(frames.map((t) => snap(t) as number))];
  }, [known, family, settings.loopHours, snap]);

  const upcoming = useMemo(() => {
    if (!playing || time === null) return [];
    const at = loop.findIndex((t) => t > time);
    return at < 0 ? loop.slice(0, 3) : loop.slice(at, at + 3);
  }, [playing, time, loop]);

  // Move on only when the picture is really there, so a slow connection plays slower, not blank.
  useEffect(() => {
    if (!playing || time === null || shown !== time || !loop.length) return;
    const next = loop.find((t) => t > time);
    const timer = window.setTimeout(() => setChosen(next ?? loop[0]), next === undefined ? 1400 : HOLD[settings.speed]);
    return () => window.clearTimeout(timer);
  }, [playing, time, shown, loop, settings.speed]);

  const play = useCallback(() => {
    setPlaying((on) => {
      if (!on && time !== null && loop.length && (time >= loop[loop.length - 1] || time < loop[0])) setChosen(loop[0]);
      return !on;
    });
  }, [time, loop]);

  const step = (part: ClockColumn['part'], by: 1 | -1) => {
    setPlaying(false);
    if (family === 'hd') {
      const d = new Date(`${day}T12:00:00Z`);
      if (part === 'year') d.setUTCFullYear(d.getUTCFullYear() + by);
      else if (part === 'month') d.setUTCMonth(d.getUTCMonth() + by);
      else d.setUTCDate(d.getUTCDate() + by);
      const next = d.toISOString().slice(0, 10);
      setDay(next < HD_FIRST ? HD_FIRST : next > isoDaysAgo(0) ? isoDaysAgo(0) : next);
      return;
    }
    if (!known || time === null) return;
    const { list } = known;
    if (part === 'minute') {
      const at = list.indexOf(time) + by;
      if (list[at] !== undefined) setChosen(list[at]);
      return;
    }
    const target = Math.min(list[list.length - 1], Math.max(list[0], time + by * (part === 'day' ? DAY : HOUR)));
    // Late in a forecast the hours are three apart: go on to the next one that exists.
    setChosen(by === 1 ? (list.find((t) => t >= target) ?? target) : snap(target));
  };

  const columns = useMemo<ClockColumn[]>(() => {
    if (family === 'hd') {
      const d = new Date(`${day}T12:00:00Z`);
      const up = day < isoDaysAgo(0);
      const down = day > HD_FIRST;
      return [
        { part: 'year', text: day.slice(0, 4), up, down },
        { part: 'month', text: monthText(d, 'UTC'), up, down },
        { part: 'day', text: String(d.getUTCDate()), up, down }
      ];
    }
    const zone = settings.utc ? 'UTC' : undefined;
    const d = time === null ? null : new Date(time);
    const show = (options: Intl.DateTimeFormatOptions) => d?.toLocaleString('en-GB', { ...options, timeZone: zone }) ?? '';
    const list = known?.list ?? [];
    const up = time !== null && time < list[list.length - 1];
    const down = time !== null && time > list[0];
    const hour = settings.hour12 ? show({ hour: 'numeric', hour12: true }).toUpperCase() : show({ hour: '2-digit' });
    return [
      { part: 'day', text: d ? dayMonthText(d, zone) : '–', up, down },
      { part: 'hour', text: d ? hour : '–', up, down },
      { part: 'minute', text: d ? String(d.getUTCMinutes()).padStart(2, '0') : '–', up: up && family !== 'forecast', down: down && family !== 'forecast' }
    ];
  }, [family, day, time, known, settings.utc, settings.hour12, settings.lang]);

  const toLatest = () => {
    setPlaying(false);
    setChosen(null);
    setDay(photoCloudDate());
  };

  // ---- Choices -------------------------------------------------------------------------------
  const pickMap = useCallback((next: MapId) => {
    setMapId(next);
    setOverlays((old) => {
      // Keep what the visitor switched on by hand where the new map can show it.
      const defaults = overlaysFor(next);
      const own: OverlayId[] = ['kurdistan', 'sight', 'airports', 'fires', 'orbits', 'night', 'grid', 'crosshair'];
      const kept = own.filter((id) => old.has(id) && OVERLAYS.find((o) => o.id === id)?.on(next));
      return new Set([...defaults, ...kept]);
    });
    setPlaying(false);
    setChosen(null);
    setProblem(null);
  }, []);
  const toggle = useCallback((id: OverlayId) => {
    setOverlays((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const changeSettings = (part: Partial<Settings>) =>
    setSettings((old) => {
      const next = { ...old, ...part };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Private windows may refuse storage; the choice still holds for this visit.
      }
      return next;
    });

  // ---- Storms, saved places and alerts -------------------------------------------------------
  useEffect(() => {
    let current = true;
    const look = () =>
      loadStorms()
        .then((list) => current && setStormList(list))
        .catch((err) => console.warn('[storms]', err));
    void look();
    const timer = window.setInterval(look, 20 * MINUTE);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, []);
  // Also in a hidden tab: that is when an alert is of use.
  useEffect(() => {
    if (!saved.length) return;
    const abort = new AbortController();
    const look = () =>
      loadOutlooks(saved, abort.signal)
        .then(setForecasts)
        .catch((err) => !abort.signal.aborted && console.warn('[saved places]', err));
    void look();
    const timer = window.setInterval(look, 20 * MINUTE);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [saved]);
  const outlooks = useMemo<Map<string, Outlook>>(
    () =>
      new Map(saved.flatMap((p) => {
        const o = forecasts.get(placeId(p));
        return o ? [[placeId(p), { ...o, warnings: [...cycloneWarnings(p, stormList ?? [], Date.now()), ...o.warnings] }] as [string, Outlook]] : [];
      })),
    [saved, forecasts, stormList]
  );
  const alertText = useRef(settings);
  alertText.current = settings;
  useEffect(() => {
    if (!alerts) return;
    const texts = new Map<Place, string[]>();
    for (const { id, warning } of newWarnings(outlooks)) {
      const at = saved.find((p) => placeId(p) === id);
      if (at) texts.set(at, [...(texts.get(at) ?? []), warningText(warning, alertText.current)]);
    }
    for (const [at, list] of texts) {
      const text = list.join('. ');
      // What is told while the last alert is still on screen joins it.
      setTold((old) => {
        const same = old.find((x) => placeId(x.place) === placeId(at));
        return [...old.filter((x) => x !== same), { place: at, text: same ? `${same.text}. ${text}` : text }];
      });
      if (document.hidden) notify(at.name, text, at).catch((err) => console.warn('[alerts]', err));
    }
  }, [alerts, outlooks, saved]);
  const changeSaved = (next: Place[]) => {
    setSaved(next);
    keepPlaces(next);
  };
  const isSaved = (p: Place) => saved.some((q) => placeId(q) === placeId(p));
  const toggleSaved = (p: Place) => {
    if (isSaved(p)) changeSaved(saved.filter((q) => placeId(q) !== placeId(p)));
    else if (saved.length >= MOST_PLACES) setProblem('There is room for 20 saved places');
    else changeSaved([...saved, p]);
  };
  const toggleAlerts = async () => {
    setAlerts(!alerts);
    keepAlertsWanted(!alerts);
    if (!alerts && !(await allowNotifications().catch(() => false))) setProblem('Alerts will show on this page only: the browser does not allow notifications');
  };
  const goTo = (p: Place) => {
    api.current?.flyTo(p.lon, p.lat, 8);
    setPanel(null);
    setTold([]);
    setAirport(null);
    setStormId(null);
    setPlace(p);
  };
  const goToStorm = (s: Storm) => {
    const at = stormAt(s, Date.now());
    setAirport(null);
    if (at) api.current?.flyTo(((at.lon + 540) % 360) - 180, at.lat, 5);
    setChosen(null); // the storm is shown where it is now
    setPanel(null);
    setPlace(null);
    setStormId(s.id);
  };
  const onAirport = useCallback((a: Airport) => {
    setAirport(a);
    setPlace(null);
    setStormId(null);
    setPanel(null);
  }, []);
  const onStorm = useCallback((id: string) => {
    setAirport(null);
    setStormId(id);
    setPlace(null);
    setPanel(null);
  }, []);
  const storm = stormList?.find((s) => s.id === stormId);

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setProblem('This browser cannot share a location');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        api.current?.flyTo(coords.longitude, coords.latitude, 8);
        setPlace({ name: tr('Your location'), lon: coords.longitude, lat: coords.latitude });
      },
      () => {
        setLocating(false);
        setProblem('Location was not shared');
      },
      { timeout: 10_000, maximumAge: 600_000 }
    );
  };

  const startMeasure = (kind: Measuring) => setMeasure({ kind, done: false, text: '', points: 0 });
  const onMeasure = useCallback((text: string, points: number) => setMeasure((m) => ({ ...m, text, points })), []);
  const onMeasureDone = useCallback(() => setMeasure((m) => ({ ...m, done: true })), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        setPanel(null);
        setPlace(null);
        setAirport(null);
        setStormId(null);
        setVideo(false);
        startMeasure(null);
        return;
      }
      if ((e.target as HTMLElement).closest?.('input,textarea,select')) return;
      if (e.key === ' ' && family !== 'hd') {
        if ((e.target as HTMLElement).closest?.('button')) return; // the focused button takes it
        e.preventDefault();
        play();
        return;
      }
      const overlay = OVERLAYS.find((o) => o.key === e.key.toUpperCase() && o.on(map));
      if (overlay) toggle(overlay.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [map, family, play, toggle]);

  // ---- Address and title ---------------------------------------------------------------------
  useEffect(() => {
    const timer = window.setTimeout(() => writeAddress(view, map), 300);
    return () => window.clearTimeout(timer);
  }, [view, map]);
  useEffect(() => {
    document.title = `${mapTitle(map)} | OpenEarth`;
    document.documentElement.lang = settings.lang;
  }, [map, settings.lang]);

  const onView = useCallback((v: View, metresPerPixel: number) => {
    setView(v);
    setScale(metresPerPixel);
  }, []);
  const openVideo = useCallback(() => {
    setVideo(true);
    setPanel(null);
  }, []);
  const onApi = useCallback((a: MapApi) => {
    api.current = a;
  }, []);
  const onPlace = useCallback((p: Place) => {
    setPlace(p);
    setAirport(null);
    setStormId(null);
    setPanel(null);
  }, []);

  return (
    <div className={`fixed inset-0 overflow-hidden ${settings.globe ? 'bg-[#03050a]' : 'bg-[#0b1a2c]'} text-white select-none ${settings.opaque ? 'oe-solid' : ''}`}>
      <React.Suspense fallback={null}>
        <WeatherMap
          start={start}
          map={map}
          time={time}
          latest={chosen === null}
          day={day}
          overlays={overlays}
          settings={settings}
          measuring={measure.kind}
          measureDone={measure.done}
          upcoming={upcoming}
          onApi={onApi}
          onView={onView}
          onShown={setShown}
          onLoading={setLoading}
          onProblem={setProblem}
          onPlace={onPlace}
          stormList={stormList ?? NO_STORMS}
          onStorm={onStorm}
          onAirport={onAirport}
          onVideo={openVideo}
          onMeasure={onMeasure}
          onMeasureDone={onMeasureDone}
        />
      </React.Suspense>

      {/* Left column: name and maps. It ends above the legend, and scrolls inside when short. */}
      <div className="absolute z-20 left-1.5 top-1.5 bottom-[62px] max-[699px]:bottom-[150px] flex pointer-events-none">
        <MapMenu map={map} onMap={pickMap} />
      </div>

      {/* Right column: tools, with their panel beside them. */}
      <div className="absolute z-20 right-1.5 top-1.5 bottom-8 flex gap-1.5 pointer-events-none">
        <div className={`flex flex-col min-h-0 ${panel === 'overlays' ? 'justify-end' : ''}`}>
          {video && <StationVideo onClose={() => setVideo(false)} />}
          {panel === 'search' && (
            <SearchPanel
              lang={settings.lang}
              onPick={(hit) => {
                if (hit.storm) goToStorm(hit.storm);
                else goTo(hit);
              }}
            />
          )}
          {panel === 'settings' && <SettingsPanel settings={settings} onChange={changeSettings} />}
          {panel === 'saved' && (
            <SavedPanel places={saved} outlooks={outlooks} settings={settings} alerts={alerts} onAlerts={toggleAlerts} onPick={goTo} onRemove={toggleSaved} />
          )}
          {panel === 'about' && <AboutPanel lang={settings.lang} />}
          {panel === 'overlays' && <OverlaysPanel map={map} on={overlays} onToggle={toggle} storms={stormList} onStorm={goToStorm} onStation={() => {
            setPanel(null);
            api.current?.findStation();
          }} />}
          {!panel && place && <PlaceCard place={place} settings={settings} saved={isSaved(place)} onSave={() => toggleSaved(place)} onClose={() => setPlace(null)} />}
          {!panel && !place && airport && (
            <AirportCard airport={airport} settings={settings} onClose={() => setAirport(null)} onForecast={() => onPlace({ name: airport.name, lon: airport.lon, lat: airport.lat })} />
          )}
          {!panel && !place && !airport && storm && <StormCard storm={storm} time={family === 'hd' ? Date.parse(`${day}T12:00:00Z`) : (time ?? Date.now())} settings={settings} onClose={() => setStormId(null)} />}
        </div>
        <ToolButtons
          panel={panel}
          news={[...outlooks.values()].some((o) => o.warnings.length > 0)}
          onPanel={setPanel}
          measuring={measure.kind}
          onMeasure={startMeasure}
          locating={locating}
          onLocate={locate}
          onZoom={(by) => api.current?.zoom(by)}
        />
      </div>

      {told.length > 0 && !panel && !place && !airport && !storm && (
        <div role="alert" dir={direction()} className="oe-panel absolute z-30 top-1.5 inset-x-0 mx-auto w-fit max-w-[min(420px,calc(100vw-130px))] rounded-xl ps-3 max-h-[40vh] overflow-y-auto oe-scroll flex items-start text-[13px] leading-snug max-[699px]:top-[96px]">
          <div className="py-1">
            {told.map(({ place: at, text }) => (
              <button key={placeId(at)} onClick={() => goTo(at)} className="block w-full py-1 text-start"><b>{at.name}</b> {text}</button>
            ))}
          </div>
          <button onClick={() => setTold([])} aria-label={tr('Close')} className="w-9 h-9 shrink-0 flex items-center justify-center"><X size={16} /></button>
        </div>
      )}

      {/* Bottom: clock over the credit line. */}
      <div className="absolute z-10 inset-x-0 bottom-0 pointer-events-none flex flex-col items-center gap-1.5 text-[11px] font-medium [text-shadow:0_0_3px_#000,0_1px_2px_#000]">
        {measure.kind ? (
          <div className="oe-panel rounded-xl pointer-events-auto px-3 py-2 flex items-center gap-2 text-[14px]">
            <span className="px-1 font-semibold tabular-nums">
              {measure.text || tr(measure.points ? 'Add another point' : 'Click the map to add points')}
            </span>
            <button className="h-8 px-3 rounded-full bg-white/15 hover:bg-white/25" onClick={() => startMeasure(null)}>{tr(measure.done ? 'Close' : 'Cancel')}</button>
            {!measure.done && measure.points > 0 && (
              <>
                <button className="h-8 px-3 rounded-full bg-white/15 hover:bg-white/25" onClick={() => api.current?.undoMeasure()}>{tr('Undo')}</button>
                <button className="h-8 px-3 rounded-full bg-white text-slate-900" onClick={onMeasureDone}>{tr('Done')}</button>
              </>
            )}
          </div>
        ) : (
          <>
            {problem && <div role="status" className="oe-panel rounded-full px-3 py-1 text-[13px]" dir={direction()}>{tr(problem)}</div>}
            <Clock
              columns={columns}
              onStep={step}
              playing={playing}
              onPlay={family === 'hd' ? undefined : play}
              atLatest={family === 'hd' ? day === photoCloudDate() : chosen === null}
              onLatest={toLatest}
              loading={loading && !problem}
            />
          </>
        )}
        <div className="w-full px-1.5 pb-1 grid grid-cols-[auto_1fr_auto] items-end gap-3">
          <div className="w-0 max-[699px]:w-auto min-[700px]:w-[172px]">
            <div className="absolute left-1.5 bottom-7 max-[699px]:bottom-[108px]"><Legend map={map} rain={overlays.has('rain')} snow={overlays.has('snow')} types={overlays.has('types')} past={time !== null && time <= Date.now()} settings={settings} /></div>
            <span className="whitespace-pre tabular-nums max-[699px]:hidden">{positionText(view)}</span>
          </div>
          <div className="text-center truncate">© OpenStreetMap, {(map === 'radar' || (map === 'live' && overlays.has('rain'))) && (
              <><a className="underline pointer-events-auto" href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">Weather data by RainViewer</a>, </>
            )}{map === 'precipitation' ? `${ECMWF_CREDIT}, EUMETSAT, NASA` : isForecast(map) ? FORECAST_CREDIT : CREDIT[map]}</div>
          <ScaleBar metresPerPixel={scale} />
        </div>
      </div>
    </div>
  );
};
