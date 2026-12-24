import type * as maplibregl from 'maplibre-gl';
import { smooth } from './radarClassify';

/** What surrounds the globe: the blue glow of the air, and the Moon with its phase. */
const RAD = Math.PI / 180;
const sin = (degrees: number) => Math.sin(degrees * RAD);
const cos = (degrees: number) => Math.cos(degrees * RAD);

interface Sky {
  /** Places that have the Sun and the Moon straight overhead. */
  sun: [lon: number, lat: number];
  moon: [lon: number, lat: number];
  /** How far the Moon is ahead of the Sun: 0 new, 90 first quarter, 180 full. */
  phase: number;
}
/** Short series of the Astronomical Almanac, good to about a third of a degree. */
export function skyAt(time: number): Sky {
  const days = time / 86_400_000 - 10957.5; // from noon on 1 January 2000
  const t = days / 36525;
  const g = 357.528 + 0.9856003 * days;
  const sunLon = 280.46 + 0.9856474 * days + 1.915 * sin(g) + 0.02 * sin(2 * g);
  const moonLon =
    218.32 + 481267.881 * t + 6.29 * sin(135 + 477198.87 * t) - 1.27 * sin(259.3 - 413335.36 * t) + 0.66 * sin(235.7 + 890534.22 * t) +
    0.21 * sin(269.9 + 954397.74 * t) - 0.19 * sin(357.5 + 35999.05 * t) - 0.11 * sin(186.5 + 966404.03 * t);
  const moonLat =
    5.13 * sin(93.3 + 483202.02 * t) + 0.28 * sin(228.2 + 960400.89 * t) - 0.28 * sin(318.3 + 6003.15 * t) - 0.17 * sin(217.6 - 407332.21 * t);
  const turned = 280.46062 + 360.98564737 * days; // of the Earth, against the stars
  const below = (lon: number, lat: number): [number, number] => {
    const [x, y, z] = [cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)];
    const [north, east] = [cos(23.439) * z + sin(23.439) * y, cos(23.439) * y - sin(23.439) * z];
    const at = Math.atan2(east, x) / RAD - turned;
    return [((((at + 180) % 360) + 360) % 360) - 180, Math.asin(north) / RAD];
  };
  return { sun: below(sunLon, 0), moon: below(moonLon, moonLat), phase: (((moonLon - sunLon) % 360) + 360) % 360 };
}

/** The map's scale at a latitude. The flat map ends at 85.05 degrees, and MapLibre keeps the globe's size from there to the pole. */
export const scaleAt = (lat: number): number => cos(Math.min(Math.abs(lat), 85.051129));

/** A direction as seen from above the middle of the map: right, up, towards the eye. */
function towards([lon, lat]: [number, number], centre: { lng: number; lat: number }): [number, number, number] {
  const turn = lon - centre.lng;
  return [
    cos(lat) * sin(turn),
    cos(centre.lat) * sin(lat) - sin(centre.lat) * cos(lat) * cos(turn),
    sin(centre.lat) * sin(lat) + cos(centre.lat) * cos(lat) * cos(turn)
  ];
}

// ---- The Moon --------------------------------------------------------------------------------------
const MOON = 'https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/0/0';
let surface: Promise<ImageData> | null = null;
/** NASA's map of the whole Moon, from the Lunar Reconnaissance Orbiter: two tiles, 100 KB. */
function moonMap(): Promise<ImageData> {
  surface ??= Promise.all(
    [0, 1].map(async (col) => {
      const res = await fetch(`${MOON}/${col}.jpg`);
      if (!res.ok) throw new Error(`moon: ${res.status}`);
      return createImageBitmap(await res.blob());
    })
  ).then((halves) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    halves.forEach((half, n) => ctx.drawImage(half, n * 256, 0, 256, 256));
    return ctx.getImageData(0, 0, 512, 256);
  });
  surface.catch(() => (surface = null));
  return surface;
}

const DISC = 224;
/** The side that faces the Earth, north up, lit as it is now. */
function paintMoon(map: ImageData, phase: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = DISC;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const img = ctx.createImageData(DISC, DISC);
  const r = DISC / 2 - 1;
  const at = (x: number, y: number) => map.data[(Math.min(255, Math.max(0, y)) * 512 + ((x + 512) % 512)) * 4];
  for (let row = 0; row < DISC; row++) {
    for (let col = 0; col < DISC; col++) {
      const x = (col + 0.5 - DISC / 2) / r;
      const y = (DISC / 2 - row - 0.5) / r;
      const edge = Math.hypot(x, y);
      if (edge > 1.01) continue;
      const z = Math.sqrt(Math.max(0, 1 - edge * edge));
      const u = (Math.atan2(x, z) / RAD / 360 + 0.5) * 512 - 0.5;
      const v = (0.5 - Math.asin(Math.max(-1, Math.min(1, y))) / RAD / 180) * 256 - 0.5;
      const [u0, v0] = [Math.floor(u), Math.floor(v)];
      const [fu, fv] = [u - u0, v - v0];
      const ground = (at(u0, v0) * (1 - fu) + at(u0 + 1, v0) * fu) * (1 - fv) + (at(u0, v0 + 1) * (1 - fu) + at(u0 + 1, v0 + 1) * fu) * fv;
      const sun = x * sin(phase) - z * cos(phase);
      // Moon dust shines back almost evenly up to the edge; the dark part gets a little light from the Earth.
      const light = 0.06 + 2.1 * Math.max(0, sun) ** 0.45;
      const i = (row * DISC + col) * 4;
      img.data[i] = ground * light;
      img.data[i + 1] = ground * light * 0.98;
      img.data[i + 2] = ground * light * 0.94;
      img.data[i + 3] = 255 * Math.min(1, Math.max(0, (1.005 - edge) * r));
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---- Drawing ---------------------------------------------------------------------------------------
/**
 * In Earth radii. The real Moon is 0.27 wide and 60 away, far off the screen. It is drawn nearer, so
 * also smaller: at its true size it would look as if it were about to hit the Earth.
 */
const MOON_SIZE = 0.085;
/** The furthest that has room on the screen is taken. */
const MOON_AWAY = [2.1, 1.8, 1.5, 1.25];

/** Keeps the surroundings of the globe drawn until the returned function is called. `time` null: now. */
export function startSpace(map: maplibregl.Map, canvas: HTMLCanvasElement, time: number | null): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let stopped = false;
  let asked = 0;
  let sky = skyAt(time ?? Date.now());
  let moon: HTMLCanvasElement | null = null;
  let w = 0;
  let h = 0;

  const draw = () => {
    asked = 0;
    ctx.clearRect(0, 0, w, h);
    const centre = map.getCenter();
    // MapLibre's camera stands this many pixels above the ground; from there less than half the globe shows.
    const camera = h / 2 / Math.tan((map.getVerticalFieldOfView() / 2) * RAD);
    const globe = (512 * 2 ** map.getZoom()) / (2 * Math.PI) / scaleAt(centre.lat);
    const far = camera + globe;
    const r = (camera * globe) / Math.sqrt(far * far - globe * globe);
    if (r > Math.hypot(w, h) / 2) return; // the ground fills the screen
    ctx.save();
    ctx.translate(w / 2, h / 2);

    const thick = Math.min(34, Math.max(9, r * 0.075));
    const glow = ctx.createRadialGradient(0, 0, r - thick * 0.45, 0, 0, r + thick);
    glow.addColorStop(0, 'rgba(90,165,255,0)');
    glow.addColorStop(0.27, 'rgba(120,190,255,0.5)');
    glow.addColorStop(0.33, 'rgba(150,210,255,0.85)');
    glow.addColorStop(0.45, 'rgba(80,155,255,0.45)');
    glow.addColorStop(0.7, 'rgba(50,115,240,0.14)');
    glow.addColorStop(1, 'rgba(40,90,220,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r + thick, 0, 7);
    ctx.fill();
    // Air glows in sunlight: strong along the day side, faint along the night side.
    const sun = towards(sky.sun, centre);
    const lit = ctx.createConicGradient(0, 0, 0);
    for (let n = 0; n <= 36; n++) {
      const a = (n / 36) * 2 * Math.PI;
      const shine = Math.cos(a) * sun[0] - Math.sin(a) * sun[1] + (globe / far) * sun[2];
      lit.addColorStop(n / 36, `rgba(0,0,0,${0.28 + 0.72 * smooth(shine, -0.3, 0.35)})`);
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = lit;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalCompositeOperation = 'source-over';

    if (moon) {
      const size = Math.min(22, r * MOON_SIZE);
      const [x, y] = towards(sky.moon, centre);
      const from = Math.atan2(-y, x);
      // The menu covers the left of wide screens, the buttons the right edge.
      const left = -w / 2 + (w > 700 ? 190 : 0) + size;
      const right = w / 2 - 50 - size;
      const fits = ([px, py]: number[]) => px > left && px < right && Math.abs(py) < h / 2 - size - 6;
      // In its true direction, or turned a little to where it has more room.
      const turns = Array.from({ length: 25 }, (_, n) => n * 3 * RAD);
      const at = MOON_AWAY.flatMap((away) =>
        turns.flatMap((turn) => [from + turn, from - turn].map((a) => [Math.cos(a) * away * r, Math.sin(a) * away * r]))
      ).find(fits);
      if (at) ctx.drawImage(moon, at[0] - size, at[1] - size, size * 2, size * 2);
    }
    ctx.restore();
  };
  const redraw = () => {
    if (!asked && !stopped) asked = requestAnimationFrame(draw);
  };
  const fit = () => {
    const el = map.getContainer();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    w = el.clientWidth;
    h = el.clientHeight;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  };
  const refresh = async () => {
    sky = skyAt(time ?? Date.now());
    redraw();
    try {
      const painted = paintMoon(await moonMap(), sky.phase);
      if (stopped) return;
      moon = painted;
      redraw();
    } catch (err) {
      console.warn('[space] no picture of the Moon:', err);
    }
  };
  map.on('move', redraw);
  map.on('resize', fit);
  fit();
  void refresh();
  const timer = time === null ? window.setInterval(refresh, 10 * 60_000) : 0;
  return () => {
    stopped = true;
    cancelAnimationFrame(asked);
    window.clearInterval(timer);
    map.off('move', redraw);
    map.off('resize', fit);
    ctx.clearRect(0, 0, w, h);
  };
}
