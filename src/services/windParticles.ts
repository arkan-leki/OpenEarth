import type * as maplibregl from 'maplibre-gl';
import type { Field } from './forecast';

/** Seconds a streak lives; each starts at a random age so that they do not all blink together. */
const LIFE = 2.6;
/** Pixels a second for each m/s of wind. */
const PACE = 6.5;
/** Share of a trail left after one second. */
const TRAIL = 0.02;
const DEG = Math.PI / 180;

/**
 * Moving streaks that follow the wind, on a plain canvas over the map, flat or globe.
 *
 * Streaks live at a longitude and latitude, not at a pixel, so they stay on the ground while the
 * map is dragged. Their speed is measured in time, not in frames, so it is the same on every screen.
 */
export function startWind(map: maplibregl.Map, canvas: HTMLCanvasElement, field: Field): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  let last = 0;
  let w = 0;
  let h = 0;
  let moving = map.isMoving();
  let slow = 0; // how far behind 60 frames a second this device is, smoothed
  let count = 0;
  let sinceClean = 0;
  // Per streak: longitude, latitude, age, and the pixel it was last drawn at (NaN: none yet).
  let s = new Float64Array(0);

  const place = (i: number, age: number) => {
    // A pixel on the ground: on a globe the corners of the screen are space.
    for (let tries = 0; tries < 5; tries++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const at = map.unproject([x, y]);
      const back = map.project(at);
      if (Math.abs(back.x - x) > 2 || Math.abs(back.y - y) > 2) continue;
      s[i] = at.lng;
      s[i + 1] = at.lat;
      s[i + 2] = age;
      s[i + 3] = x;
      s[i + 4] = y;
      return;
    }
    s[i + 2] = LIFE + 1; // nothing found: try again next frame
  };

  const fit = () => {
    const el = map.getContainer();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    w = el.clientWidth;
    h = el.clientHeight;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    s = new Float64Array(Math.min(1600, Math.round((w * h) / 560)) * 5);
    count = s.length;
    for (let i = 0; i < s.length; i += 5) place(i, Math.random() * LIFE);
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) {
      last = now;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (dt <= 0) return;
    // A weak device draws fewer streaks rather than fewer frames.
    slow += ((dt > 0.024 ? 1 : 0) - slow) * 0.03;
    if (slow > 0.6 && count > s.length * 0.35) {
      count = Math.floor((count * 0.8) / 5) * 5;
      slow = 0.3;
    }

    if (moving) ctx.clearRect(0, 0, w, h); // old trails no longer lie where they were blown
    else {
      // Colours are whole numbers, so a weak fade never quite reaches zero: a strong one now and then does.
      sinceClean += dt;
      const strong = sinceClean > 0.15;
      if (strong) sinceClean = 0;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = `rgba(0,0,0,${TRAIL ** dt * (strong ? 0.86 : 1)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Degrees for each pixel of travel at the equator.
    const step = (PACE * dt * 360) / (512 * 2 ** map.getZoom());
    ctx.beginPath();
    for (let i = 0; i < count; i += 5) {
      if ((s[i + 2] += dt) > LIFE) {
        place(i, 0);
        continue;
      }
      const lng = s[i];
      const lat = s[i + 1];
      const uv = field.raw(lng, lat);
      if (!uv || (!uv[0] && !uv[1])) {
        place(i, 0);
        continue;
      }
      let x = s[i + 3];
      let y = s[i + 4];
      if (moving) ({ x, y } = map.project([lng, lat]));
      const wide = Math.max(0.15, Math.cos(lat * DEG));
      const nLng = lng + uv[0] * step;
      const nLat = lat + uv[1] * step * wide;
      if (Math.abs(nLat) > 84) {
        place(i, 0);
        continue;
      }
      const to = map.project([nLng, nLat]);
      // Off the screen, or round the edge of the globe.
      if (to.x < 0 || to.y < 0 || to.x > w || to.y > h || Math.hypot(to.x - x, to.y - y) > 40 || (i / 5 + Math.floor(now / 100)) % 12 === 0 && hidden(nLng, nLat, to)) {
        place(i, 0);
        continue;
      }
      ctx.moveTo(x, y);
      ctx.lineTo(to.x, to.y);
      s[i] = nLng;
      s[i + 1] = nLat;
      s[i + 3] = to.x;
      s[i + 4] = to.y;
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };
  /** Behind the globe, a place projects to a pixel that belongs to somewhere else. */
  const hidden = (lng: number, lat: number, at: { x: number; y: number }) => {
    const front = map.unproject([at.x, at.y]);
    return Math.abs(front.lat - lat) > 3 || Math.abs(((front.lng - lng + 540) % 360) - 180) * Math.cos(lat * DEG) > 3;
  };

  const start = () => (moving = true);
  const stop = () => {
    moving = false;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < s.length; i += 5) place(i, Math.random() * LIFE);
  };
  map.on('movestart', start);
  map.on('moveend', stop);
  map.on('resize', fit);
  fit();
  last = performance.now();
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    map.off('movestart', start);
    map.off('moveend', stop);
    map.off('resize', fit);
    ctx.clearRect(0, 0, w, h);
  };
}
