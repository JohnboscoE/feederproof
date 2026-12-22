import { checkRow, settle } from "./checks.ts";
import type { Grid } from "./grid.ts";
import type { FeederRow, Reading } from "./types.ts";
import type { VisionRow } from "./vision.ts";

export type Feeder = { sn: number; name: string; subco: string; bandA: boolean };

export function parseCsv(text: string): string[][] {
  return text.trim().split(/\r?\n/).slice(1).map((line) => [...line.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]).slice(0, line.replace(/"[^"]*"/g, "").split(",").length));
}

export function parseFeeders(text: string): Feeder[] {
  return parseCsv(text).map(([sn, name, subco, band]) => ({ sn: Number(sn), name, subco, bandA: band === "A" }));
}

/** The ISO dates of the day columns, oldest first. */
export function datesUpTo(lastDay: string, count: number): string[] {
  const end = Date.parse(`${lastDay}T00:00:00Z`);
  if (Number.isNaN(end)) throw new Error(`"${lastDay}" is not a date like 2026-12-21`);
  return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Joins both readings with the feeder list. Returns the rows and any place where the model's name differs from the list. */
export function buildRows(grid: Grid, feeders: Feeder[], model: Map<number, VisionRow> | null, ocr: Reading[], daysInAverage: number): { rows: FeederRow[]; nameNotes: string[] } {
  if (grid.rows.length !== feeders.length) throw new Error(`The picture has ${grid.rows.length} rows but data/feeders.csv has ${feeders.length}. Update the list before trusting any row.`);
  const nameNotes: string[] = [];
  const rows = feeders.map((f, i): FeederRow => {
    const seen = model?.get(f.sn), n = grid.days.length;
    if (seen && plain(seen.name) !== plain(f.name)) nameNotes.push(`row ${f.sn}: list says "${f.name}", the model read "${seen.name}"`);
    const cells = Array.from({ length: n + 1 }, (_, c) => settle(seen?.reading[c] ?? null, ocr[i][c], model !== null));
    const days = cells.slice(0, n), colour = grid.rows[i].colour;
    return { ...f, colour, days, avg: checkRow(days, cells[n], colour, daysInAverage) };
  });
  return { rows, nameNotes };
}

export type Score = { total: number; right: number; held: number; wrong: string[]; modelRight: number; ocrRight: number };

/** Compares a finished table with an answer key typed from the same picture. */
export function score(rows: FeederRow[], keyCsv: string): Score {
  const key = parseCsv(keyCsv), s: Score = { total: 0, right: 0, held: 0, wrong: [], modelRight: 0, ocrRight: 0 };
  if (key.length !== rows.length) throw new Error(`The key has ${key.length} rows, the table has ${rows.length}`);
  rows.forEach((row, i) => [...row.days, row.avg].forEach((cell, c) => {
    const want = Number(key[i][3 + c]); s.total++;
    if (cell.model === want) s.modelRight++;
    if (cell.ocr === want) s.ocrRight++;
    if (cell.value === null) s.held++; else if (cell.value === want) s.right++; else s.wrong.push(`row ${row.sn} ${row.name}, column ${c + 1}: key ${want}, table ${cell.value} (${cell.how})`);
  }));
  return s;
}
