import type { Box } from './forecast';

/** Reads numbers off a grid at any place, one per quantity; null outside the box. */
export function sampler(box: Box, data: Float32Array[]): (lon: number, lat: number) => number[] | null {
  return (lon, lat) => {
    const { west, north, cols, rows } = box;
    const span = box.east - west;
    const x = (((((lon - west) % 360) + 360) % 360) / span) * cols - 0.5;
    const y = ((north - lat) / (north - box.south)) * rows - 0.5;
    if (x > cols || y < -1 || y > rows) return null;
    const x0 = Math.min(cols - 1, Math.max(0, Math.floor(x)));
    const y0 = Math.min(rows - 1, Math.max(0, Math.floor(y)));
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = Math.min(1, Math.max(0, x - x0));
    const fy = Math.min(1, Math.max(0, y - y0));
    return data.map((g) =>
      (g[y0 * cols + x0] * (1 - fx) + g[y0 * cols + x1] * fx) * (1 - fy) +
      (g[y1 * cols + x0] * (1 - fx) + g[y1 * cols + x1] * fx) * fy
    );
  };
}
