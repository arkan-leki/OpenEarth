import React from 'react';

/**
 * Two views, two WebGL engines, two separate code-split bundles. The weather map is the app;
 * the three.js volumetric view is only fetched when ?view=legacy asks for it, so a phone
 * loading the map no longer downloads and parses three.js, drei and the cloud shaders.
 */
const LEGACY_VIEW = new URLSearchParams(window.location.search).get('view') === 'legacy';

const GlobeView = React.lazy(() => import('./GlobeView').then((m) => ({ default: m.GlobeView })));
const LegacyApp = React.lazy(() => import('./LegacyApp'));

export default function App() {
  const View = LEGACY_VIEW ? LegacyApp : GlobeView;
  return (
    <React.Suspense
      fallback={
        <div className="w-screen h-screen flex items-center justify-center bg-[#07090E] text-slate-500 text-[11px] font-mono tracking-widest">
          LOADING
        </div>
      }
    >
      <View />
    </React.Suspense>
  );
}
