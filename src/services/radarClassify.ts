/**
 * Turns three satellite pictures of the same place into one natural-looking weather picture in
 * which each kind of cloud can be told apart. Pure pixel work: no DOM, so it runs in a worker.
 *
 *  - geo:    GeoColour, a true-colour photo by day and an infrared blend by night (MTG only)
 *  - height: cloud-top height, a measured product; no pixel means no cloud was detected, which
 *            is also what keeps snow from being drawn as cloud
 *  - dust:   the standard Dust RGB: airborne dust is magenta, cold thick cloud has no blue
 */
export type WeatherKind = 'clear' | 'storm' | 'high' | 'mid' | 'low' | 'fog' | 'dust';

export const KINDS: Array<{ id: WeatherKind; label: string; rgb: [number, number, number] }> = [
  { id: 'clear', label: 'Clear', rgb: [0, 0, 0] },
  { id: 'storm', label: 'Storm / very tall cloud', rgb: [255, 255, 255] },
  { id: 'high', label: 'High cloud (ice)', rgb: [200, 224, 252] },
  { id: 'mid', label: 'Mid-level cloud', rgb: [204, 209, 217] },
  { id: 'low', label: 'Low cloud', rgb: [252, 240, 214] },
  { id: 'fog', label: 'Fog / very low cloud', rgb: [222, 212, 168] },
  { id: 'dust', label: 'Dust / haze', rgb: [206, 148, 84] }
];
const [CLEAR, STORM, HIGH, MID, LOW, FOG, DUST] = KINDS.map((_, i) => i);

/** EUMETSAT's height colour scale, sampled evenly from 320 m to 16 000 m. */
const HEIGHT_SCALE = [
  0x000000, 0x1a0b00, 0x431e00, 0x692d05, 0x7a242a, 0x92185e, 0xae099a, 0xc000c0, 0x8600d3,
  0x4f00e5, 0x2900f1, 0x0401fd, 0x002dff, 0x0045ff, 0x0063ff, 0x008dff, 0x00a9ff, 0x00c2ff,
  0x00eeff, 0x00f8e2, 0x00ebb1, 0x00db70, 0x00c61b, 0x0ac200, 0x34cc00, 0x53d400, 0x6ddb00,
  0x93e400, 0xb8ed00, 0xd0f300, 0xedfa00, 0xfee200, 0xfec900, 0xfeb000, 0xfe8000, 0xfe6600,
  0xfe4d00, 0xfe2600, 0xfe0300, 0xee1a1a, 0xcc5454, 0xb77878, 0xa69696, 0xafafaf, 0xc1c1c1,
  0xcdcdcd, 0xdfdfdf, 0xf3f3f3, 0xffffff
];
const heightCache = new Map<number, number>();
export function heightOf(r: number, g: number, b: number): number {
  const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
  const known = heightCache.get(key);
  if (known !== undefined) return known;
  let best = 0;
  let bestDistance = Infinity;
  HEIGHT_SCALE.forEach((c, i) => {
    const distance = (r - (c >> 16)) ** 2 + (g - ((c >> 8) & 255)) ** 2 + (b - (c & 255)) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  });
  const metres = 320 + (best * 15_680) / (HEIGHT_SCALE.length - 1);
  heightCache.set(key, metres);
  return metres;
}

export const smooth = (v: number, lo: number, hi: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const RAD = Math.PI / 180;

/** Sine of the sun's elevation, to a degree or so: enough to tell day from night. */
export function sunSine(lon: number, lat: number, time: number): number {
  const date = new Date(time);
  const day = (time - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000;
  const declination = -23.44 * RAD * Math.cos((2 * Math.PI * (day + 10)) / 365.25);
  const hourAngle = ((day % 1) * 360 - 180 + lon) * RAD;
  return (
    Math.sin(lat * RAD) * Math.sin(declination) +
    Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hourAngle)
  );
}

/** 1 in full night, 0 in daylight, easing through twilight. */
export const darkness = (lon: number, lat: number, time: number): number =>
  1 - smooth(sunSine(lon, lat, time), -0.17, 0.05);

/** Moonlit cloud: dimmer, and bluer because red fades first. */
export const NIGHT_LIGHT = [0.46, 0.5, 0.6];

/** How well a geostationary satellite above `satLon` sees a point: 1 good, 0 beyond its rim. */
/** Degrees along the ground from the point straight below a satellite. */
export const angleFrom = (satLon: number, lon: number, lat: number): number =>
  Math.acos(Math.cos(lat * RAD) * Math.cos((lon - satLon) * RAD)) / RAD;
const seenFrom = (satLon: number, lon: number, lat: number): number =>
  1 - smooth(angleFrom(satLon, lon, lat), 62, 70);
const seenByMtg = (lon: number, lat: number) => seenFrom(0, lon, lat);
export const seenByMeteosat = (lon: number, lat: number): number =>
  Math.max(seenByMtg(lon, lat), seenFrom(45.5, lon, lat));

/** Cloud colour eases with height, so layers shade into each other as they do from space. */
const COLOUR_BY_HEIGHT: Array<[number, number]> = [
  [900, FOG],
  [1_800, LOW],
  [4_600, MID],
  [8_000, HIGH]
];
function cloudColour(metres: number, channel: number): number {
  for (let n = 1; n < COLOUR_BY_HEIGHT.length; n++) {
    const [lower, from] = COLOUR_BY_HEIGHT[n - 1];
    const [upper, to] = COLOUR_BY_HEIGHT[n];
    if (metres < upper) {
      const t = Math.max(0, (metres - lower) / (upper - lower));
      return KINDS[from].rgb[channel] * (1 - t) + KINDS[to].rgb[channel] * t;
    }
  }
  return KINDS[HIGH].rgb[channel];
}

/** Box blur of a float image, in place; softens the height product's 3 km blocks. */
export function blur(a: Float32Array, w: number, h: number, radius: number): void {
  if (radius < 1) return;
  const pass = (count: number, length: number, step: number, stride: number) => {
    const line = new Float32Array(length);
    for (let n = 0; n < count; n++) {
      const start = n * stride;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += a[start + Math.min(length - 1, Math.max(0, i)) * step];
      for (let i = 0; i < length; i++) {
        line[i] = sum / (2 * radius + 1);
        sum += a[start + Math.min(length - 1, i + radius + 1) * step] - a[start + Math.max(0, i - radius) * step];
      }
      for (let i = 0; i < length; i++) a[start + i * step] = line[i];
    }
  };
  pass(h, w, 1, w);
  pass(w, h, w, 1);
}

export interface WeatherInput {
  geo: Uint8ClampedArray | null;
  height: Uint8ClampedArray;
  dust: Uint8ClampedArray;
  width: number;
  rows: number;
  lonAt: (x: number) => number;
  latAt: (y: number) => number;
  time: number;
  /** Radius, in pixels, over which to soften the height blocks. */
  soften: number;
  /** Darken clouds where the sun is down. */
  night: boolean;
}

export interface WeatherOutput {
  rgba: Uint8ClampedArray<ArrayBuffer>;
  kind: Uint8Array;
  metres: Float32Array;
}

export function classifyWeather(input: WeatherInput): WeatherOutput {
  const { geo, height, dust, width: w, rows: h, time } = input;
  const cover = new Float32Array(w * h);
  const metres = new Float32Array(w * h);
  for (let p = 0, i = 0; p < cover.length; p++, i += 4) {
    if (height[i + 3] < 100) continue;
    cover[p] = 1;
    metres[p] = heightOf(height[i], height[i + 1], height[i + 2]);
  }
  blur(cover, w, h, input.soften);
  blur(metres, w, h, input.soften);

  const rgba = new Uint8ClampedArray(w * h * 4);
  const kind = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const lat = input.latAt(y);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      const lon = input.lonAt(x);
      const seen = seenByMeteosat(lon, lat);
      if (seen <= 0) continue;
      // Height was averaged with zeros where there is no cloud; undo that.
      const top = cover[p] > 0.02 ? metres[p] / cover[p] : 0;
      metres[p] = top;
      const covered = smooth(cover[p], 0.12, 0.55);
      const dr = dust[i];
      const dg = dust[i + 1];
      const db = dust[i + 2];
      const cold = 1 - db / 255;

      // How cloudy it looks: temperature alone, or the photo where MTG has a good view.
      let look = 0.45 + 0.5 * cold;
      let light = 0.9 + 0.1 * cold;
      const photo = geo ? seenByMtg(lon, lat) : 0;
      if (geo && photo > 0) {
        const r = geo[i];
        const g = geo[i + 1];
        const b = geo[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const day = smooth(sunSine(lon, lat, time), -0.02, 0.12);
        const byDay = smooth(min, 85, 180) * (1 - smooth(max ? (max - min) / max : 1, 0.2, 0.42));
        // At night GeoColour paints low cloud blue and high cloud grey; city lights are yellow.
        const byNight = Math.max(smooth(b - r, 14, 60), smooth(min, 45, 150));
        look += ((byDay * day + byNight * (1 - day)) - look) * photo;
        light += ((0.72 + 0.28 * smooth(max, 110, 235)) * day + 0.94 * (1 - day) - light) * photo;
      }
      const cloud = covered * (0.08 + 0.92 * look);

      // Magenta in the Dust RGB. It outranks the height product, which mistakes thick dust for
      // cloud; real cloud is not magenta, because water and ice lower red or blue.
      // Cold desert turns pinkish at night, so ask for a stronger signal then.
      const strict = 35 * darkness(lon, lat, time);
      const dusty = smooth(Math.min(dr, db) - dg, 55 + strict, 105 + strict) * smooth(dr, 140, 180) * smooth(db, 175, 205);

      let k = CLEAR;
      let alpha = 0;
      if (dusty > 0.25) {
        k = DUST;
        alpha = 0.25 + dusty * 0.5;
      } else if (cloud > 0.12) {
        // Tall and with a cold, solid top (red in the Dust RGB); thin cirrus is as high but dark.
        const solid = cold > 0.85 && dr > 95 && look > 0.6;
        k = top > 10_500 && solid ? STORM : top > 6_500 ? HIGH : top > 3_000 ? MID : top > 1_100 ? LOW : FOG;
        alpha = cloud * 0.96;
      }
      if (k === CLEAR) continue;
      kind[p] = k;
      const dark = input.night ? darkness(lon, lat, time) : 0;
      for (let c = 0; c < 3; c++) {
        rgba[i + c] = light * (1 - dark * (1 - NIGHT_LIGHT[c])) * (k === STORM || k === DUST ? KINDS[k].rgb[c] : cloudColour(top, c));
      }
      rgba[i + 3] = 255 * alpha * seen;
    }
  }
  return { rgba, kind, metres };
}
