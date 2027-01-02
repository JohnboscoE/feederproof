import { describe, expect, it } from "vitest";
import { checkDays } from "../src/rules.ts";
import { alwaysShort, firstToShow, notUpdated, ruleText, search, verdict, type Summary } from "../web/src/text.ts";

const say = (hours: (number | null)[], runMayBeLonger = false) => verdict({ days: hours.map((value, i) => ({ date: `2026-12-${10 + i}`, value, seen: [] })), run: checkDays(hours), runMayBeLonger });
const f = (name: string, hours: number[], average: number, extra: Partial<Summary> = {}): Summary => ({ name, subco: "FIRSTPOWER", bandA: true, hours, currentRun: 0, average, place: null, ...extra });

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
it("says how old EEDC's table was when its page was last checked, and nothing while it is fresh", () => {
  expect(notUpdated({ on: "2027-01-02", updated: "2026-12-22" })).toBe("EEDC's page said this table was last updated on 22 December 2026. When we checked on 2 January 2027, 11 days later, there was no newer one.");
  expect([notUpdated({ on: "2026-12-23", updated: "2026-12-22" }), notUpdated(null), notUpdated(undefined)]).toEqual([null, null, null]);
});
it("has nothing to open with when no figures are saved", () => { expect(firstToShow([])).toBeNull(); });
it("finds a feeder from any of its words, in any case", () => {
  const all = [f("AWKA TR1, 15MVA 33KV/11KV", [9], 9), f("AWKA ROAD 11KV", [9], 9)];
  expect(search(all, "awka 33").map((x) => x.name)).toEqual(["AWKA TR1, 15MVA 33KV/11KV"]);
  expect([search(all, "  "), search(all, "lagos")]).toEqual([[], []]);
});
describe("finding a feeder by area", () => {
  const at = (name: string, district: string, town: string, areas: string) => f(name, [9], 9, { place: { district, town, areas } });
  const all = [at("INDUSTRIAL AWKA 11KV", "Awka", "Awka", "Nkwelle, Amachalla, Umuzocha"), at("ENUGU AGIDI 11KV", "Awka", "Enugu Agidi", "Ngozika Estate, Enugu Agidi"), at("GOLF 11KV", "Ogui", "Enugu", "Golf Estate, G.R.A"), at("AWADA 11KV", "Obosi", "Obosi", "Awada, Oraifite Street"), at("IUNT 11KV", "Ogbaru", "Okpoko", "Owerri Road, Okpoko, Awada")];
  const names = (typed: string) => search(all, typed).map((x) => x.name);
  it("finds it from its area, town or district", () => {
    expect([names("nkwelle"), names("okpoko"), names("ogbaru")]).toEqual([["INDUSTRIAL AWKA 11KV"], ["IUNT 11KV"], ["IUNT 11KV"]]);
  });
  it("matches GRA with G.R.A, and words from different parts together", () => {
    expect([names("gra"), names("G.R.A enugu"), names("ngozika awka")]).toEqual([["GOLF 11KV"], ["GOLF 11KV"], ["ENUGU AGIDI 11KV"]]);
  });
  it("puts feeders with the word in their own name first", () => {
    expect(search([...all].reverse(), "awada").map((x) => x.name)).toEqual(["AWADA 11KV", "IUNT 11KV"]);
  });
});
describe("counting the feeders that were short every day", () => {
  const of = (name: string, hours: (number | null)[], bandA = true): Summary => ({ name, subco: "FIRSTPOWER", bandA, hours, currentRun: 0, average: null, place: null });
  it("gives a plain count when every figure is known", () => {
    const r = alwaysShort([of("A", [9, 9]), of("B", [9, 20]), of("C", [9, 9], false)]);
    expect([r.feeders.map((x) => x.name), r.text]).toEqual([["A"], "1 Band A feeder was under 20 hours on all of the last 2 days"]);
  });
  it("says at least when an unknown day could add one more", () => {
    expect(alwaysShort([of("A", [9, 9]), of("B", [9, 9]), of("C", [9, null])]).text).toBe("At least 2 Band A feeders were under 20 hours on all of the last 2 days");
  });
  it("does not say at least when the unknown day changes nothing", () => {
    expect(alwaysShort([of("A", [9, 9]), of("B", [22, null]), of("C", [9, null], false)]).text).toBe("1 Band A feeder was under 20 hours on all of the last 2 days");
  });
});
