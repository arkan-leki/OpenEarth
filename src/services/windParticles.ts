import type * as maplibregl from 'maplibre-gl';
import type { Field } from './forecast';

/** Moving streaks that follow the wind, on a plain canvas over the map. Stops while hidden or dragged. */
export function startWind(map: maplibregl.Map, canvas: HTMLCanvasElement, field: Field): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  let last = 0;
  let w = 0;
  let h = 0;
  // The wind on a coarse screen grid, so a streak costs one array read rather than a projection.
  const CELL = 12;
  let cols = 0;
  let wind = new Float32Array(0);
  let dots = new Float32Array(0); // x, y, age

  const reset = () => {
    const el = map.getContainer();
    w = canvas.width = el.clientWidth;
    h = canvas.height = el.clientHeight;
    cols = Math.ceil(w / CELL) + 1;
    const rows = Math.ceil(h / CELL) + 1;
    wind = new Float32Array(cols * rows * 2);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const { lng, lat } = map.unproject([c * CELL, r * CELL]);
        const uv = field.raw(lng, lat);
        wind[(r * cols + c) * 2] = uv?.[0] ?? 0;
        wind[(r * cols + c) * 2 + 1] = uv?.[1] ?? 0;
      }
    const count = Math.min(1400, Math.round((w * h) / 620));
    dots = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) place(i);
  };
  const place = (i: number) => {
    dots[i * 3] = Math.random() * w;
    dots[i * 3 + 1] = Math.random() * h;
    dots[i * 3 + 2] = Math.random() * 70;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 32 || document.hidden) return; // 30 frames a second is plenty
    last = now;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = 'rgba(0,0,0,0.92)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < dots.length / 3; i++) {
      const x = dots[i * 3];
      const y = dots[i * 3 + 1];
      const at = (Math.round(y / CELL) * cols + Math.round(x / CELL)) * 2;
      const u = wind[at];
      const v = wind[at + 1];
      const nx = x + u * 0.16;
      const ny = y - v * 0.16;
      if (++dots[i * 3 + 2] > 75 || nx < 0 || ny < 0 || nx >= w || ny >= h || (!u && !v)) {
        place(i);
        dots[i * 3 + 2] = 0;
        continue;
      }
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      dots[i * 3] = nx;
      dots[i * 3 + 1] = ny;
    }
    ctx.stroke();
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, w, h);
  };
  const resume = () => {
    pause();
    reset();
    raf = requestAnimationFrame(frame);
  };
  map.on('movestart', pause);
  map.on('moveend', resume);
  map.on('resize', resume);
  resume();
  return () => {
    map.off('movestart', pause);
    map.off('moveend', resume);
    map.off('resize', resume);
    pause();
  };
}
