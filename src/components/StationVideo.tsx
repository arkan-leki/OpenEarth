import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { direction, t } from '../services/i18n';

/** NASA's own streams from the space station. NASA starts a new one, with a new address, now and then. */
const STREAMS = [
  { id: '1NnJYU17ulc', label: 'Earth' },
  { id: '-7rurBIgjgw', label: 'Inside' }
];
const PLAYER = 'https://www.youtube-nocookie.com';
const ALL = 'https://www.youtube.com/@NASA/streams';

/** Live video from the space station; YouTube is only contacted while this window is open. */
export const StationVideo: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [chosen, setChosen] = useState(0);
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set());
  const frame = useRef<HTMLIFrameElement>(null);
  const { id } = STREAMS[chosen];
  const over = ended.has(id);

  // The player tells what it shows. A stream that is over would play as a recording: never call that live.
  useEffect(() => {
    if (over) return;
    const listen = (e: MessageEvent) => {
      if (e.origin !== PLAYER || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      try {
        const { event, info } = JSON.parse(e.data) as { event: string; info?: { videoData?: { video_id?: string; isLive?: boolean } } | number };
        const shown = typeof info === 'object' ? info?.videoData : undefined;
        if (event === 'onError' || (shown?.video_id === id && shown.isLive === false)) setEnded((old) => new Set(old).add(id));
      } catch {
        // Not a message of the player.
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [id, over]);
  const greet = () => {
    for (const message of [{ event: 'listening', id: 'station' }, { event: 'command', func: 'addEventListener', args: ['onError'], id: 'station' }]) {
      frame.current?.contentWindow?.postMessage(JSON.stringify(message), PLAYER);
    }
  };

  return (
    <section dir={direction()} aria-label={t('Live from the space station')} className="oe-panel rounded-2xl pointer-events-auto w-[380px] max-w-[calc(100vw-70px)] shrink-0 overflow-hidden mb-1.5">
      <div className="flex items-center gap-2 ps-3 pe-1.5 h-10">
        <h2 className="flex-1 text-[14px] font-semibold truncate">{t('Live from the space station')}</h2>
        <a href={ALL} target="_blank" rel="noreferrer" title={t('All NASA streams')} aria-label={t('All NASA streams')} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/15"><ExternalLink size={16} /></a>
        <button onClick={onClose} title={t('Close')} aria-label={t('Close')} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/15"><X size={18} /></button>
      </div>
      {over ? (
        <div className="w-full aspect-video min-h-[200px] bg-black flex flex-col items-center justify-center gap-3 p-4 text-center text-[13px]">
          {t('This stream has ended. NASA may have a new one.')}
          <a href={ALL} target="_blank" rel="noreferrer" className="h-8 px-4 flex items-center rounded-full bg-white text-slate-900 font-semibold">{t('All NASA streams')}</a>
        </div>
      ) : (
        // YouTube asks for at least 200 by 200 pixels.
        <iframe
          ref={frame}
          key={id}
          onLoad={greet}
          className="block w-full aspect-video min-h-[200px] bg-black"
          src={`${PLAYER}/embed/${id}?autoplay=1&mute=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
          title={t('Live from the space station')}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
      <div className="px-3 py-2">
        <div role="group" aria-label={t('Camera')} className="flex rounded-full bg-black/25 p-0.5">
          {STREAMS.map((s, n) => (
            <button key={s.id} aria-pressed={n === chosen} onClick={() => setChosen(n)} className={`flex-1 h-7 rounded-full text-[13px] font-medium ${n === chosen ? 'bg-white text-slate-900' : 'text-white/75 hover:text-white'}`}>
              {t(s.label)}
            </button>
          ))}
        </div>
        <p hidden={over} className="mt-1.5 text-[11.5px] leading-snug text-white/65">
          {t('Dark or blue picture: the station is on the night side or has no signal.')}
        </p>
      </div>
    </section>
  );
};
