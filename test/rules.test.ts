import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { checkAverage, checkDays } from "../src/rules.ts";

const ikeja = JSON.parse(fs.readFileSync("fixtures/ikeja-streaks.json", "utf8")).feeders as Record<string, number[]>;

describe("runs of short days", () => {
  it.each(Object.entries(ikeja))("%s: 8 published short days in a row reach the seven-day streak", (_, hours) => {
    expect(checkDays(hours)).toMatchObject({ longestRun: 8, status: "seven-day" });
  });
  it.each([
    ["five days at 22h then two at 15h (the average is exactly 20)", [22, 22, 22, 22, 22, 15, 15], 2, "explanation"],
    ["six days at 19.99h then exactly 20h", [19.99, 19.99, 19.99, 19.99, 19.99, 19.99, 20], 6, "explanation"],
    ["one short day", [22, 18, 22, 23, 21, 22, 24], 1, "ok"],
    ["a good week", [21, 22, 20, 23, 24, 20.5, 22], 0, "ok"],
    ["a bad week with one unknown day", [15, 15, 15, null, 15, 15, 15], 3, "explanation"],
    ["no days at all", [], 0, "ok"],
  ])("%s", (_, hours, longestRun, status) => {
    expect(checkDays(hours as (number | null)[])).toMatchObject({ longestRun, status });
  });
  it("tells a finished run from one still going", () => {
    expect(checkDays([14, 11, 14, 24])).toMatchObject({ longestRun: 3, currentRun: 0 });
    expect(checkDays([24, 11, 14, 9])).toMatchObject({ longestRun: 3, currentRun: 3 });
  });
});

describe("the average, by month", () => {
  it.each([
    [15, "2026-02", "special-compensation"], [15, "2026-03", "special-compensation"], [15, "2026-12", "under-18"], [15, "2025-02", "under-18"],
    [17.99, "2026-12", "under-18"], [18, "2026-12", "compensation"], [19.99, "2026-12", "compensation"], [20, "2026-12", "ok"],
  ])("%d hours in %s is %s", (avg, month, want) => expect(checkAverage(avg, month)).toBe(want));
});
