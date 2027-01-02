import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { collect, daily, findPicture, type Get } from "../src/collect.ts";
import type { Store } from "../src/evidence.ts";

const page = (src = "/images/Financials/Band A Feeders 21st December 2026.png", updated = "Last Updated on Tuesday, 22 December 2026 10:12") =>
  `<img src="/templates/printButton.png"><a href="/files/Band A Compensation.xlsx">Compensation</a><p>${updated}</p><img style="display: block" src="${src}" alt="">`;
const picture = (grey: number) => sharp({ create: { width: 9, height: 9, channels: 3, background: { r: grey, g: grey, b: grey } } }).png().toBuffer();
const site = (html: string, image: Buffer): Get & { asked: string[] } => {
  const asked: string[] = [];
  return Object.assign(async (url: string) => { asked.push(url); return url.endsWith("availability") ? Buffer.from(html) : image; }, { asked });
};

describe("finding the picture on EEDC's page", () => {
  it("picks the Band A picture and the date the page was updated", () => {
    expect(findPicture(page())).toEqual({ url: "https://enugudisco.com/images/Financials/Band%20A%20Feeders%2021st%20December%202026.png", updated: "2026-12-22" });
  });
  it("stops when there is no Band A picture, or more than one", () => {
    expect(() => findPicture("<p>Under maintenance</p>")).toThrow("found 0");
    expect(() => findPicture(page() + page())).toThrow("found 2");
  });
  it("refuses a picture on another site", () => {
    expect(() => findPicture(page("https://example.com/Band A Feeders.png"))).toThrow("example.com");
  });
});

describe("saving the picture", () => {
  const now = new Date("2026-12-23T08:00:00Z"), dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-"));
  it("saves a new picture once, logs its fingerprint, and asks for nothing else", async () => {
    const d = dir(), get = site(page(), await picture(10));
    expect(await collect(d, get, now)).toBe("saved eedc-2026-12-22.png");
    expect(await collect(d, get, now)).toBe("nothing new, already have eedc-2026-12-22.png");
    expect(fs.readdirSync(d).sort()).toEqual(["eedc-2026-12-22.png", "saved.csv"]);
    expect(fs.readFileSync(path.join(d, "saved.csv"), "utf8")).toMatch(/^file,saved_at,page_updated,sha256,url\needc-2026-12-22\.png,2026-12-23T08:00:00\.000Z,2026-12-22,[0-9a-f]{64},https:/);
    expect(get.asked.filter((u) => /Compensation|xlsx/.test(u))).toEqual([]);
  });
  it("keeps both when EEDC replaces a picture without changing the date", async () => {
    const d = dir();
    await collect(d, site(page(), await picture(10)), now);
    expect(await collect(d, site(page(), await picture(200)), now)).toMatch(/^saved eedc-2026-12-22-[0-9a-f]{6}\.png$/);
  });
  it("saves nothing when the file is not a picture", async () => {
    const d = dir();
    await expect(collect(d, site(page(), Buffer.from("<html>error</html>")), now)).rejects.toThrow("not a picture");
    expect(fs.readdirSync(d)).toEqual([]);
  });
  it("uses the day it was seen when the page has no date", async () => {
    expect(await collect(dir(), site(page(undefined, ""), await picture(10)), now)).toBe("saved eedc-seen-2026-12-23.png");
  });
});

describe("the daily run", () => {
  const now = new Date("2026-12-23T08:00:00Z"), dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-"));
  const hippius = () => {
    const files = new Map<string, Buffer>(), done: string[] = [], state = { down: false };
    const step = (what: string) => { if (state.down) throw new Error("Could not reach Hippius (ENOTFOUND)"); done.push(what); };
    const store: Store = { has: async (n) => { step("has"); return files.has(n); }, get: async (n) => { step("get"); return files.get(n)!; }, put: async (n, b) => { step("put"); files.set(n, b); } };
    return { store, done, state };
  };
  it("saves a new picture and copies it, then only checks that the copy is there", async () => {
    const d = dir(), get = site(page(), await picture(10)), h = hippius();
    expect(await daily(d, get, now, h.store)).toBe("saved eedc-2026-12-22.png; copied 1 to Hippius");
    expect(h.done).toEqual(["has", "put", "get"]);
    expect(await daily(d, get, now, h.store)).toBe("nothing new, already have eedc-2026-12-22.png; all 1 on Hippius");
    expect(h.done).toEqual(["has", "put", "get", "has"]);
  });
  it("keeps the picture when Hippius is down, says so, and copies it on the next run", async () => {
    const d = dir(), get = site(page(), await picture(10)), h = hippius();
    h.state.down = true;
    await expect(daily(d, get, now, h.store)).rejects.toThrow("saved eedc-2026-12-22.png, but not copied: Could not reach Hippius (ENOTFOUND)");
    expect(fs.existsSync(path.join(d, "eedc-2026-12-22.png"))).toBe(true);
    h.state.down = false;
    expect(await daily(d, get, now, h.store)).toBe("nothing new, already have eedc-2026-12-22.png; copied 1 to Hippius");
  });
  it("still copies earlier pictures when EEDC's site is down, and reports the site", async () => {
    const d = dir(), h = hippius(), image = await picture(10);
    await collect(d, site(page(), image), now);
    await expect(daily(d, async () => { throw new Error("EEDC's site answered 503"); }, now, h.store)).rejects.toThrow("EEDC's site answered 503; copied 1 to Hippius");
  });
  it("notes when EEDC's page was checked and the update it showed, and leaves the note alone when the site is down", async () => {
    const d = dir(), note = path.join(dir(), "checked.json"), get = site(page(), await picture(10));
    await daily(d, get, now, null, note);
    await daily(d, get, new Date("2027-01-02T23:30:00Z"), null, note);
    expect(JSON.parse(fs.readFileSync(note, "utf8"))).toEqual({ on: "2027-01-03", updated: "2026-12-22" });
    await expect(daily(d, async () => { throw new Error("EEDC's site answered 503"); }, new Date("2027-01-05T08:00:00Z"), null, note)).rejects.toThrow("503");
    expect(JSON.parse(fs.readFileSync(note, "utf8")).on).toBe("2027-01-03");
  });
  it("only saves when Hippius is not set up", async () => {
    expect(await daily(dir(), site(page(), await picture(10)), now, null)).toBe("saved eedc-2026-12-22.png");
  });
});
