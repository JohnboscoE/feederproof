import sharp from "sharp";
import type { Colour } from "./types.ts";

export type Span = [number, number];
export type GridRow = { span: Span; colour: Colour };
export type Grid = { name: Span; days: Span[]; avg: Span; rows: GridRow[] };

/** Every threshold below was tuned with the picture scaled to this width. Narrower pictures are too blurred to read. */
const BASE = 1080;

/** Finds the table's columns and rows in the picture, in the picture's own pixels. */
export async function findGrid(path: string, dayCount = 4): Promise<Grid> {
  const realWidth = (await sharp(path).metadata()).width!;
  if (realWidth < BASE) throw new Error(`The picture is ${realWidth}px wide. It needs at least ${BASE}px.`);
  const colour = await sharp(path).removeAlpha().toColourspace("srgb").resize({ width: BASE }).raw().toBuffer({ resolveWithObject: true });
  const grey = await sharp(path).resize({ width: BASE }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = colour.info.width, H = colour.info.height;
  const rgb = (x: number, y: number) => { const i = (y * W + x) * colour.info.channels; return [colour.data[i], colour.data[i + 1], colour.data[i + 2]]; };
  const light = (x: number, y: number) => grey.data[(y * W + x) * grey.info.channels];

  // Columns: a border is darker than what lies 4 pixels to its left and right, over most of the picture's height.
  const borderShare = Array.from({ length: W }, (_, x) => {
    if (x < 5 || x >= W - 5) return 0;
    let n = 0;
    for (let y = 0; y < H; y++) { const c = Math.min(light(x - 1, y), light(x, y), light(x + 1, y)); if (c < light(x - 4, y) - 25 && c < light(x + 4, y) - 25) n++; }
    return n / H;
  });
  const lines = peaks(borderShare, 0.7, 4), cols = lines.slice(0, -1).map((x, i) => [x, lines[i + 1]] as Span);
  // Counted from the right: average, days, streets, location, subco, district, name.
  const nameAt = cols.length - dayCount - 6;
  if (nameAt < 0) throw new Error(`Found ${cols.length} columns, expected at least ${dayCount + 6}. Is this the feeder table?`);
  const avg = cols[cols.length - 1], days = cols.slice(-1 - dayCount, -1), name = cols[nameAt];

  // Rows: the empty margins beside each day figure are white except where a border crosses them.
  const xs: number[] = [];
  for (const [a, b] of days.slice(1)) for (let k = 3; k < Math.round((b - a) * 0.22); k++) xs.push(a + k, b - k);
  const margin = Array.from({ length: H }, (_, y) => xs.reduce((s, x) => s + light(x, y), 0) / xs.length);
  const edges: number[] = [];
  for (let y = 3; y < H - 3; y++) {
    const isLine = margin[y] < 200 && margin[y] <= Math.min(...margin.slice(y - 3, y + 4));
    if (isLine && (!edges.length || y - edges[edges.length - 1] >= 8)) edges.push(y);
  }

  // Keep only rows whose average cell is coloured. That drops the header.
  const k = realWidth / BASE, up = ([a, b]: Span): Span => [Math.round(a * k), Math.round(b * k)];
  const rows: GridRow[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const span: Span = [edges[i], edges[i + 1]], c = cellColour(rgb, avg, span);
    if (c) rows.push({ span: up(span), colour: c });
  }
  return { name: up(name), days: days.map(up), avg: up(avg), rows };
}

function cellColour(rgb: (x: number, y: number) => number[], [x0, x1]: Span, [y0, y1]: Span): Colour | null {
  const n = { green: 0, yellow: 0, red: 0 }; let total = 0;
  for (let y = y0 + 3; y < y1 - 2; y++) for (let x = x0 + 5; x < x1 - 5; x += 3) {
    const [r, g, b] = rgb(x, y); total++;
    if (g > 180 && r < 110) n.green++; else if (r > 190 && g > 190 && b < 110) n.yellow++; else if (r > 170 && g < 80) n.red++;
  }
  const [best, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return count > 0.3 * total ? (best as Colour) : null;
}

/** Positions where the score is at least min, one per group of neighbours no more than join apart. */
export function peaks(score: number[], min: number, join: number): number[] {
  const out: number[] = []; let best = -1, last = -Infinity;
  score.forEach((s, i) => {
    if (s < min) return;
    if (i - last > join) { if (best >= 0) out.push(best); best = i; } else if (s > score[best]) best = i;
    last = i;
  });
  if (best >= 0) out.push(best);
  return out;
}
