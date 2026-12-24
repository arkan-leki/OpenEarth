import React, { useEffect, useState } from 'react';
import { Navigation, X } from 'lucide-react';
import { Airport, Report, reportsOf } from '../services/airports';
import { direction, t } from '../services/i18n';
import { Settings, convert } from '../services/maps';
import { sightStep, sightText } from '../services/sight';
import { PANEL } from './MapUi';

/** One airport: how far one can see there now, and the rest of its report. */
export const AirportCard: React.FC<{ airport: Airport; settings: Settings; onForecast: () => void; onClose: () => void }> = ({ airport, settings: s, onForecast, onClose }) => {
  const [report, setReport] = useState<Report | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setReport(undefined);
    (airport.network ? reportsOf(airport.network).then((all) => all.get(airport.id) ?? null) : Promise.resolve(null))
      .catch((err) => {
        console.warn('[airport]', err);
        return null;
      })
      .then((found) => current && setReport(found));
    return () => {
      current = false;
    };
  }, [airport]);
  const step = report && report.sight !== null ? sightStep(report.sight) : null;
  const weather = report && (report.fog ? 'Fog' : report.dust ? 'Dust' : report.snow ? 'Snow' : report.rain ? 'Rain' : report.cloudy ? 'Cloud' : 'Clear');
  return (
    <section dir={direction()} aria-label={airport.name} className={`${PANEL} pointer-events-auto w-[270px] max-w-[calc(100vw-70px)] max-h-full overflow-y-auto oe-scroll p-4 text-[13px]`}>
      <div className="flex items-start justify-between">
        <h2 className="text-[17px] font-semibold leading-tight"><bdi>{airport.name}</bdi></h2>
        <button onClick={onClose} aria-label={t('Close')} className="-mt-1.5 -me-2 w-9 h-9 shrink-0 flex items-center justify-center"><X size={18} /></button>
      </div>
      <p className="text-white/60"><bdi>{[...new Set([airport.code, airport.id])].join(' · ')}</bdi></p>
      {report === undefined && <p className="mt-2 text-white/65">{t('Loading…')}</p>}
      {report === null && <p className="mt-2 leading-snug text-white/75">{t('No report from this airport in the last hour.')}</p>}
      {report && (
        <>
          {step && (
            <div className="mt-2">
              <p className="text-[12px] text-white/65">{t('You can see')}</p>
              <p className="text-[28px] font-semibold leading-tight tabular-nums"><bdi dir="ltr">{sightText(report.sight as number)}</bdi></p>
              <p className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: step.colour }} />{t(step.label)}</p>
              {(report.sight as number) < 1_000 && (
                <p className="mt-2 leading-snug text-amber-200">{t('Drivers: slow down, low beam and fog lights, never high beam. Boats: safe speed, lights and sound signals.')}</p>
              )}
            </div>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3">
            {weather && <span>{t(weather)}</span>}
            {report.temperature !== null && <bdi dir="ltr">{`${Math.round(convert('temperature', report.temperature, s))}°`.replace('-', '−')}</bdi>}
            {report.wind !== null && (
              <span className="inline-flex items-center gap-1.5">
                {report.from !== null && report.wind > 1 && <Navigation size={13} fill="currentColor" style={{ transform: `rotate(${report.from + 180 - 45}deg)` }} />}
                <bdi>{Math.round(convert('speed', report.wind, s))} {s.wind}</bdi>
              </span>
            )}
          </p>
          <p className="mt-2 text-[11px] leading-snug text-white/55">
            {t('Measured at')} <bdi>{new Date(report.time).toLocaleTimeString('en-GB', { hour: s.hour12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: s.hour12, timeZone: s.utc ? 'UTC' : undefined })}</bdi>. {t('Fog can be much thicker a few kilometres away.')}
          </p>
          <p dir="ltr" className="mt-1 text-[11px] leading-snug text-white/45 break-words">{report.raw}</p>
        </>
      )}
      <button onClick={onForecast} className="mt-3 h-8 px-3 rounded-full bg-white/15 hover:bg-white/25">{t('Forecast')}</button>
    </section>
  );
};
