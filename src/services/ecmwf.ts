/**
 * The European model (ECMWF IFS), from its free open data: the whole Earth every 0.25 degrees,
 * every three hours, 15 days ahead. Files hold hundreds of fields; an index says which bytes hold
 * which, so only the wanted ones are downloaded.
 */
const STORE = 'https://storage.googleapis.com/ecmwf-open-data';
const HOUR = 3_600_000;
const COLS = 1440;
const ROWS = 721;
export const ECMWF_CREDIT = 'ECMWF IFS (CC BY 4.0)';
export type Param = 'tprate' | '2t' | 'tcc' | 'tclw' | 'tciw';

// ---- CCSDS 121.0-B lossless packing, as used in GRIB2 --------------------------------------------
class Bits {
  private at = 0;
  private held = 0;
  private count = 0;
  private data: Uint8Array;
  constructor(data: Uint8Array) {
    this.data = data;
  }
  read(n: number): number {
    let value = 0;
    while (n > 0) {
      if (this.count === 0) {
        this.held = this.at < this.data.length ? this.data[this.at++] : 0;
        this.count = 8;
      }
      const take = Math.min(n, this.count);
      value = value * 2 ** take + ((this.held >> (this.count - take)) & ((1 << take) - 1));
      this.count -= take;
      n -= take;
    }
    return value;
  }
  /** Zeros before the next one. */
  zeros(): number {
    let n = 0;
    for (;;) {
      if (this.count === 0) {
        if (this.at >= this.data.length) throw new Error('packed field ends early');
        this.held = this.data[this.at++];
        this.count = 8;
      }
      const rest = this.held & ((1 << this.count) - 1);
      if (rest === 0) {
        n += this.count;
        this.count = 0;
        continue;
      }
      const lead = Math.clz32(rest) - (32 - this.count);
      this.count -= lead + 1;
      return n + lead;
    }
  }
  align(): void {
    this.count = 0;
  }
}

const RESTRICTED = 16;
const PREPROCESS = 8;
const PAD_INTERVAL = 32;

export function unpack(data: Uint8Array, total: number, bits: number, flags: number, block: number, interval: number): Uint32Array {
  const out = new Uint32Array(total + block);
  const input = new Bits(data);
  const idBits = bits > 16 ? 5 : bits > 8 ? 4 : flags & RESTRICTED && bits <= 4 ? (bits <= 2 ? 1 : 2) : 3;
  const raw = 2 ** idBits - 1;
  const most = 2 ** bits - 1;
  const predicted = (flags & PREPROCESS) !== 0;
  const part = new Float64Array(block);
  let last = 0;
  let done = 0;
  while (done < total) {
    for (let b = 0; b < interval && done < total; ) {
      const id = input.read(idBits);
      const first = predicted && b === 0 ? 1 : 0;
      let blocks = 1;
      part.fill(0);
      if (id === 0) {
        const pairs = input.read(1) === 1;
        const reference = first ? input.read(bits) : 0;
        if (pairs) {
          for (let i = first; i < block; ) {
            // Two numbers in one code.
            const code = input.zeros();
            let sum = 0;
            let base = 0;
            while (base + sum + 1 <= code) base += ++sum;
            const second = code - base;
            if ((i & 1) === 0) part[i++] = sum - second;
            part[i++] = second;
          }
        } else {
          blocks = input.zeros() + 1;
          if (blocks === 5) blocks = Math.min(interval - b, 64 - (b % 64)); // the rest of the segment
          else if (blocks > 5) blocks--;
        }
        if (first) part[0] = reference;
      } else if (id === raw) {
        for (let i = 0; i < block; i++) part[i] = input.read(bits);
      } else {
        const k = id - 1;
        if (first) part[0] = input.read(bits);
        for (let i = first; i < block; i++) part[i] = input.zeros() * 2 ** k;
        if (k) for (let i = first; i < block; i++) part[i] += input.read(k);
      }
      for (let n = 0; n < blocks; n++) {
        for (let i = 0; i < block && done < total; i++) {
          const d = n === 0 ? part[i] : 0;
          if (!predicted) last = d;
          else if (n === 0 && i === 0 && first) last = d;
          else {
            const room = Math.min(last, most - last);
            if (d <= 2 * room) last += d % 2 ? -(d + 1) / 2 : d / 2;
            else last = last <= most - last ? d : most - d;
          }
          out[done++] = last;
        }
      }
      b += blocks;
    }
    if (flags & PAD_INTERVAL) input.align();
  }
  return out.subarray(0, total);
}

/** One GRIB2 message on the 0.25 degree grid, north to south from 180 W. */
export function readGrib(buf: ArrayBuffer): Float32Array {
  const view = new DataView(buf);
  if (view.getUint32(0) !== 0x47524942) throw new Error('not a GRIB message');
  let scale = { reference: 0, binary: 0, decimal: 0, bits: 0, template: 0, flags: 0, block: 0, interval: 0 };
  let start = 0;
  let count = 0;
  const signed = (at: number) => (view.getUint16(at) & 0x8000 ? -(view.getUint16(at) & 0x7fff) : view.getUint16(at));
  for (let at = 16; at < buf.byteLength - 4; ) {
    const length = view.getUint32(at);
    const section = view.getUint8(at + 4);
    if (section === 3) {
      if (view.getUint32(at + 30) !== COLS || view.getUint32(at + 34) !== ROWS) throw new Error('unexpected ECMWF grid');
      start = view.getUint32(at + 50) / 1e6;
    } else if (section === 5) {
      count = view.getUint32(at + 5);
      scale = {
        template: view.getUint16(at + 9), reference: view.getFloat32(at + 11), binary: signed(at + 15), decimal: signed(at + 17), bits: view.getUint8(at + 19),
        flags: length > 21 ? view.getUint8(at + 21) : 0, block: length > 22 ? view.getUint8(at + 22) : 0, interval: length > 24 ? view.getUint16(at + 23) : 0
      };
    } else if (section === 6 && view.getUint8(at + 5) !== 255) throw new Error('ECMWF field with gaps');
    else if (section === 7) {
      const { template, reference, binary, decimal, bits, flags, block, interval } = scale;
      const out = new Float32Array(COLS * ROWS);
      const ten = 10 ** -decimal;
      if (bits === 0) return out.fill(reference * ten);
      if (template !== 42 || count !== out.length) throw new Error(`unexpected ECMWF packing ${template}`);
      const packed = unpack(new Uint8Array(buf, at + 5, length - 5), count, bits, flags, block, interval);
      const two = 2 ** binary;
      const shift = Math.round((start - 180) / 0.25);
      for (let p = 0; p < count; p++) {
        const col = p % COLS;
        out[p - col + ((col + shift + COLS) % COLS)] = (reference + packed[p] * two) * ten;
      }
      return out;
    }
    at += length;
  }
  throw new Error('GRIB message without data');
}

// ---- Which file holds an hour --------------------------------------------------------------------
const TWELVE = 12 * HOUR;
const fileOf = (run: number, step: number) => {
  const iso = new Date(run).toISOString();
  const day = iso.slice(0, 10).replaceAll('-', '');
  return `${STORE}/${day}/${iso.slice(11, 13)}z/ifs/0p25/oper/${day}${iso.slice(11, 13)}0000-${step}h-oper-fc`;
};
let newest: { at: number; run: Promise<number> } | null = null;
/** The newest run that is published to its end. */
export function newestRun(): Promise<number> {
  if (newest && Date.now() - newest.at < 20 * 60_000) return newest.run;
  const run = (async () => {
    for (let r = Math.floor(Date.now() / TWELVE) * TWELVE, back = 0; back < 5; back++, r -= TWELVE) {
      if ((await fetch(`${fileOf(r, 240)}.index`, { method: 'HEAD' })).ok) return r;
    }
    throw new Error('no ECMWF run found');
  })();
  newest = { at: Date.now(), run };
  run.catch(() => (newest = null));
  return run;
}

/** Steps are 3 hours apart up to day 6, then 6 hours. */
async function around(time: number): Promise<{ run: number; steps: [number, number]; share: number }> {
  const latest = await newestRun();
  // The youngest run that began at least 3 hours before: a model needs time to form its rain.
  const run = Math.min(latest, Math.floor((time - 3 * HOUR) / TWELVE) * TWELVE);
  const hours = (time - run) / HOUR;
  const gap = hours < 144 ? 3 : 6;
  const before = Math.floor(hours / gap) * gap;
  const share = (hours - before) / gap;
  return { run, steps: [before, share ? before + gap : before], share };
}

type Index = Map<string, [number, number]>;
const indexes = new Map<string, Promise<Index>>();
const messages = new Map<string, Promise<Float32Array>>();
function remember<T>(cache: Map<string, Promise<T>>, key: string, max: number, make: () => Promise<T>): Promise<T> {
  let found = cache.get(key);
  if (found) {
    cache.delete(key); // most recently used last
    cache.set(key, found);
    return found;
  }
  found = make();
  cache.set(key, found);
  found.catch(() => cache.delete(key));
  if (cache.size > max) cache.delete(cache.keys().next().value as string);
  return found;
}

async function message(run: number, step: number, param: Param): Promise<Float32Array> {
  const file = fileOf(run, step);
  const index = await remember(indexes, file, 200, async () => {
    const res = await fetch(`${file}.index`);
    if (!res.ok) throw new Error(`ECMWF index ${res.status}`);
    const found: Index = new Map();
    for (const line of (await res.text()).split('\n')) {
      if (!line.includes('"sfc"')) continue;
      const row = JSON.parse(line) as { param: string; _offset: number; _length: number };
      found.set(row.param, [row._offset, row._length]);
    }
    return found;
  });
  const place = index.get(param);
  if (!place) throw new Error(`ECMWF has no ${param} for this hour`);
  // 4 MB each once unpacked.
  return remember(messages, `${file}/${param}`, window.innerWidth < 700 ? 16 : 32, async () => {
    const res = await fetch(`${file}.grib2`, { headers: { Range: `bytes=${place[0]}-${place[0] + place[1] - 1}` } });
    if (res.status !== 206) throw new Error(`ECMWF data ${res.status}`);
    return readGrib(await res.arrayBuffer());
  });
}

export interface GridBox {
  west: number;
  south: number;
  east: number;
  north: number;
  cols: number;
  rows: number;
}
/** Smooth curve through four neighbours. */
const weights = (t: number) => [((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, ((t - 1) * t * t) / 2];

/** The model at an hour on the grid of a box, one array per quantity; hours between steps are blended. */
export async function ecmwfGrids(params: Param[], time: number, box: GridBox): Promise<Float32Array[]> {
  const { run, steps, share } = await around(time);
  const across = Array.from({ length: box.cols }, (_, c) => (box.west + ((c + 0.5) / box.cols) * (box.east - box.west) + 180) / 0.25);
  const down = Array.from({ length: box.rows }, (_, r) => (90 - (box.north - ((r + 0.5) / box.rows) * (box.north - box.south))) / 0.25);
  const spot = (v: number) => ({ from: Math.floor(v) - 1, w: weights(v - Math.floor(v)) });
  const xs = across.map(spot).map(({ from, w }) => ({ w, at: [0, 1, 2, 3].map((k) => (((from + k) % COLS) + COLS) % COLS) }));
  const ys = down.map(spot).map(({ from, w }) => ({ w, at: [0, 1, 2, 3].map((k) => Math.min(ROWS - 1, Math.max(0, from + k)) * COLS) }));
  return Promise.all(
    params.map(async (param) => {
      const [a, b] = await Promise.all(steps.map((step) => message(run, step, param)));
      const out = new Float32Array(box.cols * box.rows);
      const line = [0, 1, 2, 3].map(() => new Float32Array(box.cols));
      for (let r = 0, p = 0; r < box.rows; r++) {
        for (let k = 0; k < 4; k++) {
          const row = ys[r].at[k];
          for (let c = 0; c < box.cols; c++) {
            const { at, w } = xs[c];
            let sum = 0;
            for (let n = 0; n < 4; n++) sum += (a[row + at[n]] * (1 - share) + b[row + at[n]] * share) * w[n];
            line[k][c] = sum;
          }
        }
        const { w } = ys[r];
        for (let c = 0; c < box.cols; c++, p++) {
          const v = line[0][c] * w[0] + line[1][c] * w[1] + line[2][c] * w[2] + line[3][c] * w[3];
          out[p] = param === '2t' ? v - 273.15 : Math.max(0, v);
        }
      }
      return out;
    })
  );
}
