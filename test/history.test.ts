import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHistory, pickTables } from "../src/history.ts";
import { checkDays } from "../src/rules.ts";
import { datesUpTo } from "../src/table.ts";
import type { Cell, Table } from "../src/types.ts";

const cell = (value: number | null): Cell => ({ value, how: value === null ? "held" : "both agree", model: value, ocr: value });
/** One picture with one feeder. The average is given as the month's total hours. */
const table = (lastDay: string, days: (number | null)[], total: number | null = null, extra: Partial<Table> = {}): Table => ({
  company: "EEDC", picture: `${lastDay}.png`, sha256: `sha-${lastDay}`, readBy: "a model", dates: datesUpTo(lastDay, days.length),
  rows: [{ sn: 1, name: "TEST 11KV", subco: "FIRSTPOWER", bandA: true, colour: "red", days: days.map(cell), avg: cell(total === null ? null : Number((total / Number(lastDay.slice(8))).toFixed(2))) }], ...extra,
});
const one = (...tables: Table[]) => buildHistory(tables)[0];
const values = (...tables: Table[]) => one(...tables).days.map((d) => d.value);

describe("joining pictures into one history", () => {
  it("joins two pictures that agree where they overlap", () => {
    expect(values(table("2026-12-21", [14, 11, 14, 22]), table("2026-12-23", [14, 22, 9, 10]))).toEqual([14, 11, 14, 22, 9, 10]);
  });
  it("holds a day when two pictures differ, and keeps both figures", () => {
    const day = one(table("2026-12-21", [14, 11, 14, 22]), table("2026-12-22", [11, 14, 12, 9])).days[3];
    expect(day).toMatchObject({ date: "2026-12-21", value: null, why: "the pictures differ: 2026-12-21.png shows 22, 2026-12-22.png shows 12" });
    expect(day.seen.map((s) => s.value)).toEqual([22, 12]);
  });
  it("takes a held figure from another picture that shows the same day", () => {
    expect(values(table("2026-12-21", [14, 11, null, 22]), table("2026-12-22", [11, 14, 22, 9]))).toEqual([14, 11, 14, 22, 9]);
  });
  it("leaves a day no picture covers as unknown, and it ends the run", () => {
    const days = one(table("2026-12-15", [5, 5, 5, 5]), table("2026-12-20", [6, 6, 6, 6])).days;
    expect(days.map((d) => d.value)).toEqual([5, 5, 5, 5, null, 6, 6, 6, 6]);
    expect(days[4]).toEqual({ date: "2026-12-16", value: null, why: "no saved picture covers this day", seen: [] });
    expect(checkDays(days.map((d) => d.value))).toMatchObject({ longestRun: 4, shortDays: 8 });
  });
  it("gives the same answer whatever order the pictures come in", () => {
    const a = table("2026-12-21", [14, 11, 14, 22], 300), b = table("2026-12-22", [11, 14, 22, 9], 309);
    expect(one(b, a)).toEqual(one(a, b));
    expect(one(b, a).average).toEqual({ value: 14.05, throughDay: "2026-12-22", picture: "2026-12-22.png" });
  });
});

describe("checking new days against the month's total", () => {
  const before = table("2026-12-21", [14, 11, 14, 22], 300);
  it("accepts a new day that matches the rise in the total", () => {
    expect(values(before, table("2026-12-22", [11, 14, 22, 9], 309))).toEqual([14, 11, 14, 22, 9]);
  });
  it("holds a new day that does not, which one picture alone cannot catch", () => {
    const day = one(before, table("2026-12-22", [11, 14, 22, 19], 309)).days[4];
    expect(day).toMatchObject({ value: null, why: "the month's total rose by 9 hours, but the new days add up to 19" });
  });
  it("does not compare totals from different months, or when a new day is unknown", () => {
    expect(values(table("2026-12-31", [9, 9, 9, 9], 300), table("2027-01-02", [9, 9, 9, 12], 21))).toEqual([9, 9, 9, 9, 9, 12]);
    expect(values(before, table("2026-12-23", [14, 22, null, 9], 320))).toEqual([14, 11, 14, 22, null, 9]);
  });
});

describe("choosing between readings of the same picture", () => {
  it("prefers a model reading to OCR alone, then the one with more figures", () => {
    const ocr = table("2026-12-21", [1, 2, 3, 4], 300, { readBy: "offline OCR only" }), poor = table("2026-12-21", [1, null, 3, 4]), good = table("2026-12-21", [1, 2, 3, 4]);
    expect(pickTables([ocr, poor, good])).toEqual([good]);
    expect(pickTables([ocr, poor])).toEqual([poor]);
  });
  it("finds the three short days that UNN 11KV's green average hides", () => {
    const real = ["fixtures/screenshot.ocr.json", "fixtures/screenshot.gemma-4-31b-it.json"].map((f): Table => JSON.parse(fs.readFileSync(f, "utf8")));
    const all = buildHistory(real), unn = all.find((f) => f.name === "UNN 11KV")!;
    expect(all).toHaveLength(135);
    expect(unn.days.slice(0, 3).map((d) => d.value)).toEqual([14, 11, 14]);
    expect(checkDays(unn.days.map((d) => d.value)).longestRun).toBe(3);
    expect(unn.average?.value).toBe(20.57);
  });
});
