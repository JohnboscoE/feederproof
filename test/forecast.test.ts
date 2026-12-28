import { describe, expect, it } from "vitest";
import { askNuminous, lookBack, onStreak, question, sameAsLastDay, scoreForecasts, targetDay, type Forecast } from "../src/forecast.ts";
import type { FeederHistory } from "../src/history.ts";

const feeder = (hours: (number | null)[], bandA = true, name = "TEST 11KV"): FeederHistory => ({
  sn: 1, name, subco: "FIRSTPOWER", bandA, average: null,
  days: hours.map((value, i) => ({ date: `2026-12-${String(18 + i).padStart(2, "0")}`, value, seen: [] })),
});
const answer = (content: unknown, extra: object = {}) => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: typeof content === "string" ? content : JSON.stringify(content) }, ...extra }], usage: { cost: 0.0002 } }));
const status = (code: number) => new Response("do-not-print-me", { status: code });
/** Gives each answer in turn, then repeats the last one. "drop" is a lost connection. */
const service = (...answers: (Response | "drop")[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  return { calls, cfg: { baseUrl: "https://numinous.test/v1", key: "do-not-print-me", waitMs: 0, fetch: (async (url: string, init: RequestInit) => {
    calls.push({ url, init }); const a = answers[Math.min(calls.length, answers.length) - 1];
    if (a === "drop") throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
    return a.clone();
  }) as typeof fetch } };
};
const known = feeder([14, 11, null, 1]), q = question({ ...known, average: { value: 20.57, throughDay: "2026-12-21", picture: "a.png" } }, "2026-12-23", "2026-12-22");

describe("the question", () => {
  it("has the shape Numinous-1 was trained on, with only what EEDC published as evidence", () => {
    expect(q).toEqual({
      system: "You are Numinous-1, a calibrated forecasting model by Numinous. You forecast from the evidence you are given. Today is 2026-12-22.",
      prompt: `QUESTION: Will EEDC, a Nigerian electricity company, publish fewer than 20 hours of supply on 2026-12-23 for its feeder "TEST 11KV"?
RESOLVES YES IF: EEDC's Band A availability table shows a figure below 20 for this feeder on 2026-12-23. Figures are whole hours of supply in the day, from 0 to 24.
EVIDENCE:
[1] 2026-12-18 - EEDC published 14 hours of supply for this feeder.
[2] 2026-12-19 - EEDC published 11 hours of supply for this feeder.
[3] 2026-12-20 - The figure for this day is not known.
[4] 2026-12-21 - EEDC published 1 hour of supply for this feeder.
[5] 2026-12-21 - EEDC's average for this feeder from the 1st of the month to this day is 20.57 hours a day.`,
    });
  });
  it("is asked only for Band A feeders on day 4 to 6 of a run", () => {
    const run = (n: number, bandA = true) => feeder([22, ...Array(n).fill(9)], bandA, `RUN ${n}${bandA ? "" : " not A"}`);
    expect(onStreak([run(3), run(4), run(6), run(7), run(5, false), feeder([9, 9, 9, 9, null])]).map((f) => f.name)).toEqual(["RUN 4", "RUN 6"]);
  });
});

describe("asking Numinous-1", () => {
  it("sends the question once and returns the chance and the cost", async () => {
    const s = service(answer({ probability: 0.72 }));
    expect(await askNuminous(q, s.cfg)).toEqual({ chance: 0.72, cost: 0.0002 });
    expect(s.calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(["POST https://numinous.test/v1/chat/completions"]);
    expect(new Headers(s.calls[0].init.headers).get("Authorization")).toBe("Bearer do-not-print-me");
    expect(JSON.parse(String(s.calls[0].init.body))).toMatchObject({ model: "numinous/numinous-1", messages: [{ role: "system", content: q.system }, { role: "user", content: q.prompt }], response_format: { type: "json_schema" }, max_tokens: 1000 });
  });
  it("tries again after a dropped connection or a busy answer", async () => {
    const s = service("drop", status(503), answer({ probability: 0.1 }));
    expect((await askNuminous(q, s.cfg)).chance).toBe(0.1);
    expect(s.calls).toHaveLength(3);
  });
  it.each([
    ["a refused key", [status(401)], "Numinous refused the API key", 1],
    ["a request for payment", [status(402)], "Numinous says the account has no credit. Nothing more was sent", 1],
    ["a question it rejects", [status(400)], "Numinous answered 400", 1],
    ["a service that stays busy", [status(503)], "Numinous answered 503", 4],
    ["a connection that stays lost", ["drop"], "Could not reach Numinous (ENOTFOUND)", 4],
    ["an answer that was cut short", [answer({ probability: 0.5 }, { finish_reason: "length" })], "Numinous's answer was cut short", 1],
    ["a chance outside 0 to 1", [answer({ probability: 72 })], "Numinous sent a forecast that is not between 0 and 1", 1],
    ["an answer that is not JSON", [answer("maybe")], "Numinous sent a forecast that is not between 0 and 1", 1],
  ] as [string, (Response | "drop")[], string, number][])("explains %s, without the key", async (_, answers, message, times) => {
    const s = service(...answers), error = await askNuminous(q, s.cfg).catch((e: Error) => e) as Error;
    expect(error.message).toBe(message);
    expect(s.calls).toHaveLength(times);
  });
});

describe("the look-back test", () => {
  const full = (hours: (number | null)[], total: number | null): FeederHistory => ({ ...feeder(hours), average: total === null ? null : { value: Number((total / 21).toFixed(2)), throughDay: "2026-12-21", picture: "a.png" } });
  it("hides the last day, and takes it out of the average too", () => {
    const c = lookBack(full([14, 11, 14, 24], 432))!;
    expect([c.target, c.short]).toEqual(["2026-12-21", false]);
    expect(c.feeder.days.map((d) => d.value)).toEqual([14, 11, 14]);
    // 432 hours in 21 days, less 63 in the last four, is 369 in 17 days.
    expect(c.feeder.average).toEqual({ value: 21.71, throughDay: "2026-12-17", picture: "a.png" });
    const sent = question(c.feeder, c.target, c.target);
    expect(sent.prompt).not.toContain("24 hours");
    expect(sent.prompt).not.toContain("20.57");
  });
  it("leaves the average out when a day is unknown, and skips a feeder whose last day is unknown or not Band A", () => {
    expect(lookBack(full([14, null, 14, 24], 432))!.feeder.average).toBeNull();
    expect(lookBack(full([14, 11, 14, null], 432))).toBeNull();
    expect(lookBack({ ...full([14, 11, 14, 24], 432), bandA: false })).toBeNull();
  });
});

describe("measuring the forecast against a simple guess", () => {
  it("guesses that the last published day repeats", () => {
    expect([sameAsLastDay(feeder([22, 9])), sameAsLastDay(feeder([9, 20])), sameAsLastDay(feeder([9, null]))]).toEqual([true, false, null]);
  });
  it("scores both on the same days, and leaves out a day that is unknown or not published yet", () => {
    const made = (target: string, chance: number, guess: boolean | null): Forecast => ({ feeder: "TEST 11KV", target, chance, guess, askedAt: "2026-12-18T09:00:00Z" });
    const history = [feeder([9, 9, 21, null])];
    const log = [made("2026-12-19", 0.9, true), made("2026-12-20", 0.2, true), made("2026-12-21", 0.9, true), made("2026-12-30", 0.9, true), made("2026-12-18", 0.4, null)];
    expect(scoreForecasts(log, history)).toEqual({ days: 2, numinousRight: 2, guessRight: 1, notScored: 3 });
  });
});

describe("choosing the day to forecast", () => {
  it("is tomorrow in Lagos, even late at night", () => {
    expect(targetDay(new Date("2026-12-22T09:00:00Z"), "2026-12-21")).toBe("2026-12-23");
    expect(targetDay(new Date("2026-12-22T23:30:00Z"), "2026-12-21")).toBe("2026-12-24");
  });
  it("refuses when no figures are saved yet", () => {
    expect(() => targetDay(new Date("2026-12-22T09:00:00Z"), undefined)).toThrow("No figures are saved yet. Read a picture first");
  });
  it("refuses when EEDC's figures are too old to say anything about tomorrow", () => {
    expect(() => targetDay(new Date("2026-12-26T18:00:00Z"), "2026-12-21")).toThrow("EEDC's figures stop at 2026-12-21, too long before 2026-12-27");
  });
});
