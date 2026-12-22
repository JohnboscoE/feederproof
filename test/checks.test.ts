import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { averageFits, checkRow, hiddenDaysPossible, settle } from "../src/checks.ts";
import { parseCsv } from "../src/table.ts";
import type { Cell } from "../src/types.ts";

const key = parseCsv(fs.readFileSync("fixtures/eedc-2026-12-22.key.csv", "utf8"));
const both = (v: number): Cell => settle(v, v, true);

describe("checks on the published figures", () => {
  it("all 135 averages fit 21 whole-hour days", () => {
    expect(key).toHaveLength(135);
    expect(key.filter((r) => averageFits(Number(r[7]), 21))).toHaveLength(135);
  });
  it("those averages do not fit a 20-day month, so the check has teeth", () => {
    expect(key.filter((r) => averageFits(Number(r[7]), 20)).length).toBeLessThan(68);
  });
  it("the hidden days are possible in every row", () => {
    expect(key.every((r) => hiddenDaysPossible(Number(r[7]), r.slice(3, 7).map(Number), 21))).toBe(true);
  });
});

describe("settling two readings", () => {
  it.each([
    [11, 11, true, 11, "both agree"], [11, null, true, 11, "model only"], [11, 17, true, null, "held"],
    [null, 11, true, null, "held"], [null, 11, false, 11, "ocr only"], [null, null, false, null, "held"], [0, 0, true, 0, "both agree"],
  ])("model %s, OCR %s, model ran: %s", (model, ocr, ran, value, how) => {
    expect(settle(model, ocr, ran)).toMatchObject({ value, how });
  });
});

describe("holding back a bad average", () => {
  const days = [14, 11, 14, 24].map(both);
  it("keeps the real one", () => expect(checkRow(days, both(20.57), "green", 21).value).toBe(20.57));
  it("holds one that is not whole hours over 21 days", () => expect(checkRow(days, both(20.55), "green", 21)).toMatchObject({ value: null, how: "held" }));
  it("holds one that does not match the cell's colour", () => expect(checkRow(days, both(10.57), "green", 21)).toMatchObject({ value: null, how: "held" }));
  it("holds one the visible days make impossible", () => expect(checkRow([24, 24, 24, 24].map(both), both(4), "red", 21)).toMatchObject({ value: null, how: "held" }));
});
