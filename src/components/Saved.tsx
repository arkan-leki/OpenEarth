import React from 'react';
import { Bell, BellOff, MapPin, Navigation, Star, X } from 'lucide-react';
import { Outlook, placeId, warningText } from '../services/alerts';
import { direction, t, weekdayText } from '../services/i18n';
import { Settings, convert } from '../services/maps';
import type { Place } from '../services/places';
import { Storm, motionAt, stormAt, strengthOf } from '../services/storms';
import { PANEL, Side, sky } from './MapUi';

/** The visitor's own places, with what is coming there. */
export const SavedPanel: React.FC<{
  places: Place[];
  outlooks: Map<string, Outlook>;
  settings: Settings;
  alerts: boolean;
  onAlerts: () => void;
  onPick: (place: Place) => void;
  onRemove: (place: Place) => void;
}> = ({ places, outlooks, settings, alerts, onAlerts, onPick, onRemove }) => (
  <Side title="Saved Places">
    {places.length === 0 && (
      <p className="px-2 pb-1 text-[13px] leading-relaxed text-white/75">
        {t('No saved places yet. Tap a city or search for one, then tap the star on its card.')} <Star size={13} className="inline -mt-0.5" />
      </p>
    )}
    {places.map((p) => {
      const o = outlooks.get(placeId(p));
      return (
        <div key={placeId(p)} className="flex items-start rounded-lg hover:bg-white/10">
          <button onClick={() => onPick(p)} className="flex-1 min-w-0 px-2 py-1.5 flex items-start gap-2.5 text-start">
            <MapPin size={17} className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 text-[14px]">
                <span className="truncate">{p.name}</span>
                {o && <bdi dir="ltr" className="tabular-nums font-semibold">{`${Math.round(convert('temperature', o.temperature, settings))}°`.replace('-', '−')}</bdi>}
              </span>
              {o && <span className="block text-[12px] text-white/60">{t(sky(o.code))}</span>}
              {o?.warnings.map((w) => <span key={`${w.kind}${w.storm}`} className="block text-[12px] leading-snug text-amber-300">{warningText(w, settings)}</span>)}
            </span>
          </button>
          <button onClick={() => onRemove(p)} aria-label={`${t('Remove')} ${p.name}`} title={t('Remove')} className="w-9 h-9 shrink-0 flex items-center justify-center text-white/60 hover:text-white"><X size={15} /></button>
        </div>
      );
    })}
    {places.length > 0 && (
      <div className="mt-1 pt-2 px-2 border-t border-white/15">
        <button role="switch" aria-checked={alerts} onClick={onAlerts} className="w-full h-9 flex items-center gap-2.5 text-[14px]">
          {alerts ? <Bell size={17} /> : <BellOff size={17} className="text-white/50" />}
          <span className="flex-1 text-start">{t('Rain and storm alerts')}</span>
          <span className={`w-9 h-5 p-0.5 rounded-full flex ${alerts ? 'bg-sky-400 justify-end' : 'bg-white/25'}`}><span className="w-4 h-4 rounded-full bg-white" /></span>
        </button>
        <p className="pb-1 text-[12px] leading-snug text-white/60">{t('Works while Zamin Earth is open, also in another tab. It is a forecast, not an official warning.')}</p>
      </div>
    )}
  </Side>
);

/** One storm: how strong it is, where it goes, and what is forecast. */
export const StormCard: React.FC<{ storm: Storm; time: number; settings: Settings; onClose: () => void }> = ({ storm, time, settings: s, onClose }) => {
  const zone = s.utc ? 'UTC' : undefined;
  const at = stormAt(storm, time) ?? storm.points[storm.points.length - 1];
  const motion = motionAt(storm, at.time);
  const speed = (v: number) => `${Math.round(convert('speed', v, s))} ${s.wind}`;
  const when = (ms: number) => `${weekdayText(new Date(ms), zone)} \u2066${new Date(ms).toLocaleTimeString('en-GB', { hour: s.hour12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: s.hour12, timeZone: zone })}\u2069`;
  const newest = storm.points.filter((p) => !p.forecast).pop();
  const ahead = storm.points.filter((p) => p.forecast && p.time > time);
  const most = storm.points.reduce((a, b) => (b.wind > a.wind ? b : a));
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3"><span className="text-white/65">{t(label)}</span><bdi className="tabular-nums text-end">{value}</bdi></div>
  );
  return (
    <section dir={direction()} aria-label={storm.name} className={`${PANEL} pointer-events-auto w-[270px] max-w-[calc(100vw-70px)] max-h-full overflow-y-auto oe-scroll p-4 text-[13px]`}>
      <div className="flex items-start justify-between">
        <h2 className="text-[17px] font-semibold leading-tight">{storm.name}</h2>
        <button onClick={onClose} aria-label={t('Close')} className="-mt-1.5 -me-2 w-9 h-9 flex items-center justify-center"><X size={18} /></button>
      </div>
      <p className="mb-2 flex items-center gap-2 text-[14px]">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: strengthOf(at.wind).colour }} />{t(strengthOf(at.wind).label)}
      </p>
      <div className="space-y-0.5">
        {row('Strongest wind', speed(at.wind))}
        {at.gust > 0 && row('Gusts', speed(at.gust))}
        {at.pressure !== null && row('Pressure', `${Math.round(at.pressure)} hPa`)}
        {motion && row('Moving', <span className="inline-flex items-center gap-1.5"><Navigation size={13} fill="currentColor" style={{ transform: `rotate(${motion.towards - 45}deg)` }} />{speed(motion.speed)}</span>)}
        {row('Peak', `${speed(most.wind)}, ${when(most.time)}`)}
      </div>
      {ahead.length > 0 && (
        <table className="mt-3 w-full tabular-nums">
          <caption className="text-start text-[12px] text-white/65 pb-1">{t('Forecast')}</caption>
          <tbody>
            {ahead.map((p) => (
              <tr key={p.time} className="h-6">
                <td className="whitespace-nowrap pe-2">{when(p.time)}</td>
                <td className="w-4"><span title={t(strengthOf(p.wind).label)} className="block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: strengthOf(p.wind).colour }} /></td>
                <td className="text-end whitespace-nowrap"><bdi>{speed(p.wind)}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {newest && <p className="mt-2 text-[11px] leading-snug text-white/55">{t('Last advisory')} {when(newest.time)}. <bdi>{storm.source}, GDACS</bdi></p>}
    </section>
  );
};
