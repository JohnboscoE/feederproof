import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftComplaint } from "../src/complaint.ts";
import type { FeederHistory, HistoryDay } from "../src/history.ts";
import { createApp, lastCheck, type AppData } from "../src/server.ts";

const good = Buffer.from("the original picture"), sha = createHash("sha256").update(good).digest("hex"), spoilt = "b".repeat(64), lost = "c".repeat(64);
const seen = (value: number | null, sha256 = sha) => [{ picture: "eedc.png", sha256, value }];
const days = (hours: (number | null)[], sha256?: string): HistoryDay[] => hours.map((value, i) => ({ date: `2026-12-${18 + i}`, value, seen: seen(value, sha256), ...(value === null ? { why: "the pictures differ: a.png shows 22, b.png shows 12" } : {}) }));
const feeder = (name: string, hours: (number | null)[], extra: Partial<FeederHistory> = {}): FeederHistory => ({ sn: 1, name, subco: "FIRSTPOWER", bandA: true, days: days(hours), average: { value: 15.5, throughDay: "2026-12-21", picture: "eedc.png" }, ...extra });
const data: AppData = {
  feeders: [feeder("AWKA TR1, 15MVA 33KV/11KV", [14, 11, 14, 24]), feeder("LONG 11KV", [9, 9, 9, 9]), feeder("HELD 11KV", [9, 9, null, 9]), feeder("SPOILT 11KV", [9, 9, 9, 9], { days: days([9, 9, 9, 9], spoilt) }), feeder("LOST 11KV", [9], { days: days([9], lost) })],
  forecasts: [{ feeder: "LONG 11KV", target: "2026-12-23", chance: 0.8, guess: true, askedAt: "2026-12-22T09:00:00Z" }, { feeder: "LONG 11KV", target: "2026-12-20", chance: 0.1, guess: true, askedAt: "2026-12-19T09:00:00Z" }],
  places: new Map([["LONG 11KV", { district: "Ogbaru", town: "Onitsha", areas: "Orange Drugs, Ogbo Abada" }]]),
  picture: async (s) => (s === sha ? { file: good, from: "Hippius" } : s === spoilt ? { file: Buffer.from("changed"), from: "Hippius" } : null),
};
let server: http.Server, base = "";
beforeAll(async () => { server = http.createServer(createApp(async () => data)); await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => { server.closeAllConnections(); server.close(); });
const get = async (path: string) => { const res = await fetch(base + path); return { status: res.status, body: await res.json() as any }; };

describe("the server", () => {
  it("lists every feeder with its latest day and run", async () => {
    const { body } = await get("/api/feeders");
    expect(body.throughDay).toBe("2026-12-21");
    expect(body.feeders).toHaveLength(5);
    expect(body.feeders[1]).toEqual({ name: "LONG 11KV", subco: "FIRSTPOWER", bandA: true, hours: [9, 9, 9, 9], currentRun: 4, average: 15.5, place: { district: "Ogbaru", town: "Onitsha", areas: "Orange Drugs, Ogbo Abada" } });
    expect(body.feeders[2].place).toBeNull();
  });
  it("finds a feeder with a comma, a slash and a different case", async () => {
    const { status, body } = await get(`/api/feeders/${encodeURIComponent("awka tr1, 15mva 33kv/11kv")}`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "AWKA TR1, 15MVA 33KV/11KV", run: { longestRun: 3, currentRun: 0, shortDays: 3 }, runMayBeLonger: false, dayRule: "The company must publish an explanation" });
  });
  it("answers clearly when there is no such feeder, or the address is broken", async () => {
    expect(await get("/api/feeders/nowhere")).toEqual({ status: 404, body: { error: "No feeder has that name" } });
    expect(await get("/api/feeders/%E0%A4%A")).toEqual({ status: 400, body: { error: "That address cannot be read" } });
    expect((await get("/api/other")).status).toBe(404);
  });
  it("says a run may be longer when it reaches back to the first saved day", async () => {
    expect((await get("/api/feeders/LONG 11KV")).body).toMatchObject({ runMayBeLonger: true, run: { currentRun: 4 }, place: { town: "Onitsha" } });
  });
  it("shows a held day as unknown, with both figures and the reason", async () => {
    const { body } = await get("/api/feeders/HELD 11KV");
    expect(body.days[2]).toMatchObject({ value: null, why: "the pictures differ: a.png shows 22, b.png shows 12" });
    expect(body.run).toMatchObject({ longestRun: 2, currentRun: 1, shortDays: 3 });
  });
  it("gives only a forecast for a day after the last published one, and works without any", async () => {
    expect((await get("/api/feeders/LONG 11KV")).body.forecast).toEqual({ target: "2026-12-23", chance: 0.8, askedAt: "2026-12-22T09:00:00Z" });
    expect((await get("/api/feeders/HELD 11KV")).body.forecast).toBeNull();
  });
  it("shows a picture only while it still matches its fingerprint", async () => {
    const ok = await fetch(`${base}/api/pictures/${sha}`);
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(good);
    expect(ok.headers.get("X-Picture-From")).toBe("Hippius");
    expect(await get(`/api/pictures/${spoilt}`)).toEqual({ status: 502, body: { error: "The stored picture no longer matches its fingerprint, so it is not shown" } });
    expect(await get(`/api/pictures/${lost}`)).toEqual({ status: 404, body: { error: "That picture is not stored" } });
    expect((await get(`/api/pictures/${"d".repeat(64)}`)).status).toBe(404);
    expect((await get("/api/pictures/..%2F..%2F.env")).status).toBe(404);
  });
});

describe("when EEDC's page was last checked", () => {
  const named = (picture: string) => [feeder("A 11KV", [9], { days: [{ date: "2026-12-21", value: 9, seen: [{ picture, sha256: sha, value: 9 }] }] })];
  it("is given only when the newest figures come from the update the page showed", () => {
    const checked = { on: "2027-01-02", updated: "2026-12-22" };
    expect(lastCheck(named("eedc-2026-12-22.png"), checked)).toEqual(checked);
    expect(lastCheck(named("eedc-2026-12-19.png"), checked)).toBeNull();
    expect([lastCheck(named("eedc-2026-12-22.png"), null), lastCheck([], checked), lastCheck(named("eedc-2026-12-22.png"), { on: "2027-01-02", updated: null })]).toEqual([null, null, null]);
  });
  it("is null in the list when nothing was noted", async () => { expect((await get("/api/feeders")).body.checked).toBeNull(); });
});

describe("the complaint", () => {
  it("lists the published short days and where they came from", () => {
    const text = draftComplaint(feeder("UNN 11KV", [14, 11, null, 24]))!;
    expect(text).toContain("- 18 December 2026: 14 hours\n- 19 December 2026: 11 hours\n\n");
    expect(text).toContain("NERC's April 2025 order for EEDC calls for a published explanation after two short days in a row.");
    expect(text).toContain(`Picture fingerprint (SHA-256): ${sha}`);
    expect(text).not.toMatch(/20 December|21 December|owed|owe |cheat|refund|compensat/i);
  });
  it("leaves the national order out for MainPower, which has its own regulator", () => {
    expect(draftComplaint(feeder("UNN 11KV", [14, 11], { subco: "MAINPOWER" }))).not.toContain("NERC");
  });
  it("is not drafted without a short day, or for a feeder not marked Band A", () => {
    expect(draftComplaint(feeder("GOOD 11KV", [20, 24, null]))).toBeNull();
    expect(draftComplaint(feeder("OTHER 33KV", [9, 9], { bandA: false }))).toBeNull();
  });
});
