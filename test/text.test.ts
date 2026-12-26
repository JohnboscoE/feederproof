import { describe, expect, it } from "vitest";
import { checkDays } from "../src/rules.ts";
import { firstToShow, ruleText, search, verdict, type Summary } from "../web/src/text.ts";

const say = (hours: (number | null)[], runMayBeLonger = false) => verdict({ days: hours.map((value, i) => ({ date: `2026-12-${10 + i}`, value, seen: [] })), run: checkDays(hours), runMayBeLonger });
const f = (name: string, hours: number[], average: number, extra: Partial<Summary> = {}): Summary => ({ name, subco: "FIRSTPOWER", bandA: true, hours, currentRun: 0, average, ...extra });

describe("the sentence a customer reads first", () => {
  it.each([
    [[9, 9, 9, 9], true, "At least 4 days in a row under 20 hours"], [[22, 9, 9], false, "2 days in a row under 20 hours"], [[14, 11, 14, 24], false, "3 days in a row under 20 hours"],
    [[9, null, 9], false, "2 of 2 days under 20 hours"], [[22, 9], false, "1 of 2 days under 20 hours"], [[20, 24, null], false, "No day under 20 hours in the 2 days we could read"], [[null], false, "No figure could be read for this feeder yet"],
  ] as [(number | null)[], boolean, string][])("%j gives the right words", (hours, longer, words) => { expect(say(hours, longer)).toBe(words); });
});
it.each([[1, "These figures show no such run."], [2, "the company must publish an explanation."], [6, "the company must publish an explanation."], [7, "calls for a downgrade from Band A."]])("a run of %i gives the right rule", (n, words) => {
  expect(ruleText({ run: checkDays(Array(n).fill(9)) })).toContain(words);
});
it("opens with a feeder whose good average hides short days", () => {
  expect(firstToShow([f("GOOD", [24, 24], 23), f("RED", [9, 9], 9), f("HIDDEN", [14, 11], 20.5), f("ENUGU", [14, 11], 20.5, { subco: "MAINPOWER" })])).toBe("HIDDEN");
});
it("has nothing to open with when no figures are saved", () => { expect(firstToShow([])).toBeNull(); });
it("finds a feeder from any of its words, in any case", () => {
  const all = [f("AWKA TR1, 15MVA 33KV/11KV", [9], 9), f("AWKA ROAD 11KV", [9], 9)];
  expect(search(all, "awka 33").map((x) => x.name)).toEqual(["AWKA TR1, 15MVA 33KV/11KV"]);
  expect([search(all, "  "), search(all, "lagos")]).toEqual([[], []]);
});
