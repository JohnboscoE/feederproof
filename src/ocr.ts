import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { averageFits } from "./checks.ts";
import type { Grid, Span } from "./grid.ts";
import type { Reading } from "./types.ts";

/** The language file comes from npm, so OCR needs no network. */
const LANG = path.join(path.dirname(createRequire(import.meta.url).resolve("@tesseract.js-data/eng/package.json")), "4.0.0");
const TRIES = [{ pad: 2, zoom: 6, cut: 0 }, { pad: 1, zoom: 6, cut: 0 }, { pad: 2, zoom: 8, cut: 140 }, { pad: 1, zoom: 8, cut: 150 }, { pad: 2, zoom: 5, cut: 120 }];

type Picture = { data: Buffer; raw: { width: number; height: number; channels: 1 | 2 | 3 | 4 } };

/** Reads each figure up to five ways and keeps the one most tries agree on. null = not sure. Rows are shared between workers. */
export async function readWithOcr(file: string, grid: Grid, daysInAverage: number): Promise<Reading[]> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const picture: Picture = { data, raw: { width: info.width, height: info.height, channels: info.channels } };
  const depth = Math.round((grid.avg[1] - grid.avg[0]) * 0.177); // tall rows keep their figures at the bottom, one text line deep
  const out: Reading[] = new Array(grid.rows.length);
  let next = 0;
  const readRows = async () => {
    const worker = await createWorker("eng", 1, { langPath: LANG, gzip: true, cacheMethod: "none" });
    try {
      while (next < grid.rows.length) {
        const i = next++, { span } = grid.rows[i], row: Reading = [];
        for (const col of grid.days) row.push(await readCell(worker, picture, col, span, depth, isHours, "0123456789"));
        row.push(await readCell(worker, picture, grid.avg, span, depth, (t) => /^\d{1,2}\.\d\d$/.test(t) && averageFits(Number(t), daysInAverage), "0123456789."));
        out[i] = row;
      }
    } finally { await worker.terminate(); }
  };
  const workers = Math.min(4, Math.max(1, os.availableParallelism() - 1)); // leaves one core free
  await Promise.all(Array.from({ length: workers }, readRows));
  return out;
}

/** Tesseract often reads 11 as 1 in this table, so a lone 1 counts as "not sure". */
export function isHours(text: string): boolean {
  return /^(0|[1-9]\d?)$/.test(text) && Number(text) <= 24 && text !== "1";
}

/** Two matching tries are enough when no other try gave a different figure. Otherwise it takes three. */
export function pickVote(votes: Map<string, number>): string | null {
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= (second ? 3 : 2) ? first[0] : null;
}

async function readCell(worker: Worker, picture: Picture, [x0, x1]: Span, [y0, y1]: Span, depth: number, accept: (t: string) => boolean, letters: string): Promise<number | null> {
  const isAverage = letters.includes("."), rowTop = Math.max(y0, y1 - depth);
  const votes = new Map<string, number>();
  await worker.setParameters({ tessedit_char_whitelist: letters, tessedit_pageseg_mode: PSM.SINGLE_LINE });
  for (const t of TRIES) {
    const width = x1 - x0 - 9, height = y1 - rowTop - 2 * t.pad;
    const cell = sharp(picture.data, { raw: picture.raw }).extract({ left: x0 + 5, top: rowTop + t.pad, width, height });
    const plain = await (isAverage ? cell.extractChannel("green") : cell.greyscale()).resize({ width: width * t.zoom, kernel: "lanczos3" }).normalise().png({ compressionLevel: 1 }).toBuffer();
    const sharpened = t.cut ? sharp(plain).threshold(t.cut) : sharp(plain);
    const image = await sharpened.extend({ top: 40, bottom: 40, left: 40, right: 40, background: "white" }).withMetadata({ density: 72 }).png({ compressionLevel: 1 }).toBuffer();
    const text = (await worker.recognize(image)).data.text.replace(/\s/g, "");
    if (!accept(text)) continue;
    votes.set(text, (votes.get(text) ?? 0) + 1);
    if (votes.get(text) === 3) return Number(text);
  }
  const picked = pickVote(votes);
  return picked === null ? null : Number(picked);
}
