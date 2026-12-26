import { describe, expect, it } from "vitest";
import { askNuminous, onStreak, question, sameAsLastDay, scoreForecasts, targetDay, type Forecast } from "../src/forecast.ts";
import type { FeederHistory } from "../src/history.ts";

const feeder = (hours: (number | null)[], bandA = true, name = "TEST 11KV"): FeederHistory => ({
  sn: 1, name, subco: "FIRSTPOWER", bandA, average: null,
  days: hours.map((value, i) => ({ date: `2026-12-${String(18 + i).padStart(2, "0")}`, value, seen: [] })),
});
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
/** Answers each call in turn, then repeats the last answer. Time only moves when the code waits. */
const service = (...answers: Response[]) => {
  const calls: { url: string; init?: RequestInit }[] = []; let clock = 0;
  return { calls, cfg: { baseUrl: "https://numinous.test", key: "do-not-print-me", now: () => clock, sleep: async (ms: number) => { clock += ms; },
    fetch: (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return answers[Math.min(calls.length, answers.length) - 1].clone(); }) as typeof fetch } };
};
const q = question(feeder([14, 11, null, 9]), "2026-12-23");

describe("the question", () => {
  it("states what is asked, how it is settled and what EEDC published", () => {
    expect(q).toEqual({
      title: 'Will EEDC publish fewer than 20 hours of supply on 23 December 2026 for its feeder "TEST 11KV"?',
      description: "Resolves YES if the Band A availability table on EEDC's website (https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability) shows a figure below 20 hours for this feeder on 23 December 2026. Resolves NO if it shows 20 hours or more. EEDC (Enugu Electricity Distribution Company, Nigeria) publishes each feeder's hours as whole numbers from 0 to 24. Latest published hours: 18 December 14, 19 December 11, 20 December unknown, 21 December 9.",
      cutoff: "2026-12-23T22:59:59Z", topics: ["energy", "Nigeria"],
    });
  });
  it("is asked only for Band A feeders on day 4 to 6 of a run", () => {
    const run = (n: number, bandA = true) => feeder([22, ...Array(n).fill(9)], bandA, `RUN ${n}${bandA ? "" : " not A"}`);
    expect(onStreak([run(3), run(4), run(6), run(7), run(5, false), feeder([9, 9, 9, 9, null])]).map((f) => f.name)).toEqual(["RUN 4", "RUN 6"]);
  });
});

describe("asking Numinous", () => {
  it("sends the question once, waits for the job, and returns the chance", async () => {
    const s = service(reply(202, { prediction_id: "abc", status: "PENDING" }), reply(200, { status: "RUNNING" }), reply(200, { status: "COMPLETED", result: { prediction: 0.72 } }));
    expect(await askNuminous(q, s.cfg)).toBe(0.72);
    expect(s.calls.map((c) => `${c.init?.method ?? "GET"} ${c.url}`)).toEqual(["POST https://numinous.test/api/v1/forecasters/prediction-jobs", ...Array(2).fill("GET https://numinous.test/api/v1/forecasters/prediction-jobs/abc")]);
    expect(JSON.parse(String(s.calls[0].init!.body))).toEqual(q);
    expect(new Headers(s.calls[0].init!.headers).get("X-API-Key")).toBe("do-not-print-me");
  });
  it("gives up after five minutes", async () => {
    await expect(askNuminous(q, service(reply(202, { prediction_id: "abc" }), reply(200, { status: "RUNNING" })).cfg)).rejects.toThrow("Numinous had not answered after 5 minutes");
  });
  it.each([
    ["a refused key", [reply(401)], "Numinous refused the API key"],
    ["a request for payment", [reply(402)], "Numinous asked for a payment. Nothing was paid"],
    ["any other error", [reply(503)], "Numinous answered 503"],
    ["a failed job", [reply(202, { prediction_id: "abc" }), reply(200, { status: "FAILED", error: "no agents" })], "Numinous could not make a forecast: no agents"],
    ["a chance outside 0 to 1", [reply(202, { prediction_id: "abc" }), reply(200, { status: "COMPLETED", result: { prediction: 72 } })], "Numinous sent a forecast that is not between 0 and 1"],
  ])("explains %s", async (_, answers, message) => {
    const error = await askNuminous(q, service(...answers).cfg).catch((e: Error) => e) as Error;
    expect(error.message).toBe(message);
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
