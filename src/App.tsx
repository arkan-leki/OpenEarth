import React from 'react';

const GlobeView = React.lazy(() => import('./GlobeView').then((m) => ({ default: m.GlobeView })));

export default function App() {
  return (
    <React.Suspense
      fallback={
        <div className="w-screen h-screen flex items-center justify-center bg-[#07090E] text-slate-500 text-[11px] font-mono tracking-widest">
          LOADING
        </div>
      }
    >
      <GlobeView />
    </React.Suspense>
  );
}
