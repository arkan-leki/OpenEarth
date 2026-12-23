import type { Field } from './forecast';

type Point = [number, number];
type Feature = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };

/** Pressure lines every 4 hPa, and the centres of highs and lows, as map features. */
export function isobars(field: Field): { lines: Feature[]; centres: Feature[] } {
  const { box } = field;
  const w = 170;
  const h = Math.max(40, Math.round((w * (box.north - box.south)) / (box.east - box.west)));
  const lonAt = (x: number) => box.west + ((x + 0.5) / w) * (box.east - box.west);
  const latAt = (y: number) => box.north - ((y + 0.5) / h) * (box.north - box.south);
  let a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = field.value(lonAt(x), latAt(y)) ?? NaN;
  // Mountains leave ripples in sea-level pressure; two light passes make the lines readable.
  for (let pass = 0; pass < 2; pass++) {
    const b = a.slice();
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        b[i] = (4 * a[i] + 2 * (a[i - 1] + a[i + 1] + a[i - w] + a[i + w]) + a[i - w - 1] + a[i - w + 1] + a[i + w - 1] + a[i + w + 1]) / 16;
      }
    a = b;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of a) {
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const lines: Feature[] = [];
  for (let level = Math.ceil(min / 4) * 4; level <= max; level += 4) {
    // Marching squares: each crossed cell gives a piece between two cell edges, joined by edge id.
    const next = new Map<number, number[]>();
    const at = new Map<number, Point>();
    const edge = (x0: number, y0: number, x1: number, y1: number, id: number) => {
      if (!at.has(id)) {
        const v0 = a[y0 * w + x0];
        const t = (level - v0) / (a[y1 * w + x1] - v0);
        at.set(id, [lonAt(x0 + (x1 - x0) * t), latAt(y0 + (y1 - y0) * t)]);
      }
      return id;
    };
    const join = (p: number, q: number) => {
      next.set(p, [...(next.get(p) ?? []), q]);
      next.set(q, [...(next.get(q) ?? []), p]);
    };
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const i = y * w + x;
        const corner = [a[i] >= level, a[i + 1] >= level, a[i + w + 1] >= level, a[i + w] >= level];
        const hit: number[] = [];
        if (corner[0] !== corner[1]) hit.push(edge(x, y, x + 1, y, i * 2));
        if (corner[1] !== corner[2]) hit.push(edge(x + 1, y, x + 1, y + 1, (i + 1) * 2 + 1));
        if (corner[2] !== corner[3]) hit.push(edge(x, y + 1, x + 1, y + 1, (i + w) * 2));
        if (corner[3] !== corner[0]) hit.push(edge(x, y, x, y + 1, i * 2 + 1));
        if (hit.length >= 2) join(hit[0], hit[1]);
        if (hit.length === 4) join(hit[2], hit[3]);
      }
    }
    const used = new Set<number>();
    const walk = (start: number) => {
      const path: Point[] = [];
      for (let id: number | undefined = start; id !== undefined; id = next.get(id)?.find((n) => !used.has(n))) {
        used.add(id);
        path.push(at.get(id) as Point);
      }
      const [first] = next.get(start) ?? [];
      if (path.length > 8 && next.get(start)?.length === 2 && first !== undefined) path.push(path[0]);
      if (path.length > 7) {
        lines.push({ type: 'Feature', properties: { hpa: level }, geometry: { type: 'LineString', coordinates: path } });
      }
    };
    for (const [id, n] of next) if (n.length === 1 && !used.has(id)) walk(id); // open lines first
    for (const id of next.keys()) if (!used.has(id)) walk(id);
  }

  const centres: Feature[] = [];
  const R = 11;
  for (let y = R; y < h - R; y++) {
    for (let x = R; x < w - R; x++) {
      const v = a[y * w + x];
      let high = true;
      let low = true;
      let sum = 0;
      for (let dy = -R; dy <= R && (high || low); dy++)
        for (let dx = -R; dx <= R; dx++) {
          const o = a[(y + dy) * w + x + dx];
          if (o > v || (o === v && (dy < 0 || (dy === 0 && dx < 0)))) high = false;
          if (o < v || (o === v && (dy < 0 || (dy === 0 && dx < 0)))) low = false;
          sum += o;
        }
      if (!high && !low) continue;
      if (Math.abs(sum / (2 * R + 1) ** 2 - v) < 1.5) continue; // too flat to matter
      centres.push({
        type: 'Feature',
        properties: { kind: high ? 'H' : 'L', hpa: Math.round(v) },
        geometry: { type: 'Point', coordinates: [lonAt(x), latAt(y)] }
      });
    }
  }
  return { lines, centres };
}
