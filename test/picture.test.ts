import fs from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { expectedColour } from "../src/checks.ts";
import { findGrid } from "../src/grid.ts";
import { isHours, pickVote } from "../src/ocr.ts";
import { makeStrips } from "../src/strips.ts";
import { parseCsv } from "../src/table.ts";

const picture = "fixtures/eedc-2026-12-22.jpg";
const key = parseCsv(fs.readFileSync("fixtures/eedc-2026-12-22.key.csv", "utf8"));

describe("finding the table in the real EEDC picture", () => {
  it("finds 135 rows, 4 day columns, and a colour that matches every average", async () => {
    const g = await findGrid(picture);
    expect(g.rows).toHaveLength(135);
    expect(g.days).toHaveLength(4);
    expect(g.rows.map((r) => r.colour)).toEqual(key.map((r) => expectedColour(Number(r[7]))));
  });
  it.each([1200, 1440, 1620, 2160])("finds the same rows and columns when the picture is %d pixels wide", async (width) => {
    const file = `data/cache/w${width}.png`, k = width / 1080;
    fs.mkdirSync("data/cache", { recursive: true });
    await sharp(picture).resize({ width }).toFile(file);
    const want = await findGrid(picture), got = await findGrid(file);
    expect(got.rows.map((r) => r.colour)).toEqual(want.rows.map((r) => r.colour));
    [want.name, ...want.days, want.avg].flat().forEach((x, i) => expect(Math.abs([got.name, ...got.days, got.avg].flat()[i] / k - x)).toBeLessThanOrEqual(3));
  });
  it("refuses a picture too small to read", async () => {
    const small = "data/cache/small.png";
    fs.mkdirSync("data/cache", { recursive: true });
    await sharp(picture).resize({ width: 800 }).toFile(small);
    await expect(findGrid(small)).rejects.toThrow("800px wide");
  });
  it("cuts nine strips that cover every row once", async () => {
    const s = await makeStrips(picture, await findGrid(picture));
    expect(s.map((x) => [x.firstRow, x.lastRow])).toEqual([[1, 15], [16, 30], [31, 45], [46, 60], [61, 75], [76, 90], [91, 105], [106, 120], [121, 135]]);
  });
});

it("OCR text counts as hours only when it is a clean 0 to 24, and never a lone 1", () => {
  expect(["0", "9", "11", "24"].every(isHours)).toBe(true);
  expect(["", "1", "25", "07", "1.5", "x"].some(isHours)).toBe(false);
});

describe("choosing between OCR's tries at one figure", () => {
  it.each([
    [[["1.76", 2], ["7.76", 1]], null], // row 131 of EEDC's original 22 December file, where the picture says 7.76
    [[["11.05", 3], ["1.05", 1]], "11.05"], [[["14", 2]], "14"], [[["14", 1]], null], [[["14", 2], ["11", 2]], null], [[], null],
  ] as [[string, number][], string | null][])("%j gives %s", (votes, want) => {
    expect(pickVote(new Map(votes))).toBe(want);
  });
});
