import type { FeederRow, Table } from "./types.ts";

export type Seen = { picture: string; sha256: string; value: number | null };
export type HistoryDay = { date: string; value: number | null; why?: string; seen: Seen[] };
export type FeederHistory = {
  sn: number; name: string; subco: string; bandA: boolean;
  /** Every date from the first picture to the last, with no gaps. A day without a figure has a reason. */
  days: HistoryDay[];
  average: { value: number; throughDay: string; picture: string } | null;
};

const lastDay = (t: Table) => t.dates[t.dates.length - 1];
const accepted = (t: Table) => t.rows.flatMap((r) => [...r.days, r.avg]).filter((c) => c.value !== null).length;
const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Keeps one reading per picture: a model reading before OCR alone, then the one with more figures. Oldest first. */
export function pickTables(tables: Table[]): Table[] {
  const best = new Map<string, Table>(), rank = (t: Table) => (t.readBy === "offline OCR only" ? 0 : 1e6) + accepted(t);
  for (const t of tables) { const had = best.get(t.sha256); if (!had || rank(t) > rank(had)) best.set(t.sha256, t); }
  return [...best.values()].sort((a, b) => lastDay(a).localeCompare(lastDay(b)) || a.sha256.localeCompare(b.sha256));
}

/** The month's total hours, which the published average gives exactly because days are whole hours. */
const total = (t: Table, row: FeederRow) => row.avg.value === null ? null : Math.round(row.avg.value * Number(lastDay(t).slice(8)));

/** Two pictures from one month: the rise in the total must equal the days added since. Returns the dates to hold, with the reason. */
function totalsClash(older: [Table, FeederRow], newer: [Table, FeederRow]): { dates: string[]; why: string } | null {
  const from = lastDay(older[0]), to = lastDay(newer[0]), a = total(...older), b = total(...newer);
  if (from >= to || from.slice(0, 7) !== to.slice(0, 7) || a === null || b === null) return null;
  const added = newer[0].dates.map((date, i) => ({ date, value: newer[1].days[i].value })).filter((d) => d.date > from);
  const days = Number(to.slice(8)) - Number(from.slice(8)), sum = added.reduce((n, d) => n + (d.value ?? 0), 0);
  if (added.length !== days || added.some((d) => d.value === null) || sum === b - a) return null;
  return { dates: added.map((d) => d.date), why: `the month's total rose by ${b - a} hours, but the new days add up to ${sum}` };
}

/** Joins every picture into one history per feeder. A day the pictures disagree on is held, never guessed. */
export function buildHistory(all: Table[]): FeederHistory[] {
  const tables = pickTables(all), feeders = new Map<string, [Table, FeederRow][]>();
  for (const t of tables) for (const row of t.rows) feeders.set(row.name, [...(feeders.get(row.name) ?? []), [t, row]]);
  return [...feeders.values()].map((found) => {
    const [lastTable, last] = found[found.length - 1], days: HistoryDay[] = [];
    const first = found.map(([t]) => t.dates[0]).sort()[0];
    for (let date = first; date <= lastDay(lastTable); date = nextDay(date)) {
      const seen = found.flatMap(([t, row]): Seen[] => { const i = t.dates.indexOf(date); return i < 0 ? [] : [{ picture: t.picture, sha256: t.sha256, value: row.days[i].value }]; });
      const read = seen.filter((s) => s.value !== null), agree = new Set(read.map((s) => s.value)).size === 1;
      if (agree) days.push({ date, value: read[0].value, seen });
      else days.push({ date, value: null, seen, why: !seen.length ? "no saved picture covers this day" : !read.length ? "the figure could not be read with confidence" : `the pictures differ: ${read.map((s) => `${s.picture} shows ${s.value}`).join(", ")}` });
    }
    for (let i = 1; i < found.length; i++) {
      const clash = totalsClash(found[i - 1], found[i]);
      for (const d of days) if (clash?.dates.includes(d.date) && d.value !== null) { d.value = null; d.why = clash.why; }
    }
    const averaged = found.filter(([, row]) => row.avg.value !== null).pop();
    return { sn: last.sn, name: last.name, subco: last.subco, bandA: last.bandA, days, average: averaged ? { value: averaged[1].avg.value!, throughDay: lastDay(averaged[0]), picture: averaged[0].picture } : null };
  });
}
