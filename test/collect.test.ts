import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { collect, findPicture, type Get } from "../src/collect.ts";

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
