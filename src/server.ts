import fs from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import { draftComplaint } from "./complaint.ts";
import { matches, openStore } from "./evidence.ts";
import type { Forecast } from "./forecast.ts";
import type { FeederHistory } from "./history.ts";
import { findOriginal, keepOriginals, loadForecasts, loadHistory, type Original } from "./load.ts";
import { parsePlaces, type Place } from "./places.ts";
import { AVERAGE_TEXT, DAY_TEXT, checkAverage, checkDays } from "./rules.ts";

export type AppData = { feeders: FeederHistory[]; forecasts: Forecast[]; places: Map<string, Place>; picture(sha256: string): Promise<Original | null>; checked?: Checked | null };
/** The day EEDC's page was last checked, and the update it showed then. Written by src/collect.ts. */
export type Checked = { on: string; updated: string | null };
class Problem extends Error { constructor(readonly status: number, message: string) { super(message); } }

const lastDate = (f: FeederHistory) => f.days[f.days.length - 1].date;

/** Given only when the newest figures come from the update the page showed. Otherwise a newer picture is waiting to be read, and EEDC is not the one behind. */
export function lastCheck(feeders: FeederHistory[], checked: Checked | null | undefined): Checked | null {
  const newest = feeders.map((f) => f.days[f.days.length - 1]).sort((a, b) => a.date.localeCompare(b.date)).pop();
  return checked?.updated && newest?.seen.some((s) => s.picture.startsWith(`eedc-${checked.updated}`)) ? checked : null;
}

function summary(f: FeederHistory, place: Place | null) {
  const hours = f.days.map((d) => d.value);
  return { name: f.name, subco: f.subco, bandA: f.bandA, hours: hours.slice(-4), currentRun: checkDays(hours).currentRun, average: f.average?.value ?? null, place };
}

function detail(f: FeederHistory, forecasts: Forecast[], place: Place | null) {
  const run = checkDays(f.days.map((d) => d.value)), next = forecasts.filter((x) => x.feeder === f.name && x.target > lastDate(f)).sort((a, b) => a.target.localeCompare(b.target)).pop();
  return {
    ...f, place, run, runMayBeLonger: run.currentRun > 0 && run.currentRun === f.days.length,
    ownRegulator: f.subco === "MAINPOWER",
    dayRule: f.bandA ? DAY_TEXT[run.status] : null,
    averageRule: f.bandA && f.average ? AVERAGE_TEXT[checkAverage(f.average.value, f.average.throughDay.slice(0, 7))] : null,
    forecast: next ? { target: next.target, chance: next.chance, askedAt: next.askedAt } : null,
    complaint: draftComplaint(f),
  };
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };

/** Answers the page's questions. webDir is the built page, and may be left out in tests. */
export function createApp(load: () => Promise<AppData>, webDir?: string): http.RequestListener {
  const answer = async (address: string): Promise<{ type: string; body: string | Buffer; keep?: boolean; from?: string }> => {
    let parts: string[];
    try { parts = address.split("?")[0].split("/").slice(1).map(decodeURIComponent); } catch { throw new Problem(400, "That address cannot be read"); }
    const json = (value: unknown) => ({ type: "application/json; charset=utf-8", body: JSON.stringify(value) });
    if (parts[0] === "api") {
      const { feeders, forecasts, picture, places, checked } = await load();
      if (parts[1] === "feeders" && parts.length === 2) return json({ throughDay: feeders.map(lastDate).sort().pop() ?? null, checked: lastCheck(feeders, checked), feeders: feeders.map((f) => summary(f, places.get(f.name) ?? null)) });
      if (parts[1] === "feeders" && parts.length === 3) {
        const found = feeders.find((f) => f.name.toUpperCase() === parts[2].trim().toUpperCase());
        if (!found) throw new Problem(404, "No feeder has that name");
        return json(detail(found, forecasts, places.get(found.name) ?? null));
      }
      if (parts[1] === "pictures" && parts.length === 3) {
        const known = feeders.some((f) => f.days.some((d) => d.seen.some((s) => s.sha256 === parts[2]))), found = known ? await picture(parts[2]) : null;
        if (!found) throw new Problem(404, "That picture is not stored");
        if (!matches(found.file, parts[2])) throw new Problem(502, "The stored picture no longer matches its fingerprint, so it is not shown");
        return { type: found.file[0] === 0x89 ? "image/png" : "image/jpeg", body: found.file, keep: true, from: found.from };
      }
    } else if (webDir) {
      const wanted = path.join(webDir, ...parts), inside = wanted.startsWith(webDir + path.sep) && path.extname(wanted) in TYPES;
      const file = inside ? await fs.readFile(wanted).catch(() => null) : null;
      if (file) return { type: TYPES[path.extname(wanted)], body: file, keep: parts[0] === "assets" };
      if (parts.length === 1 && !path.extname(parts[0])) return { type: TYPES[".html"], body: await fs.readFile(path.join(webDir, "index.html")) };
    }
    throw new Problem(404, "There is nothing at this address");
  };
  return async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (req.method !== "GET" && req.method !== "HEAD") throw new Problem(405, "Only reading is allowed");
      const { type, body, keep, from } = await answer(req.url ?? "/");
      if (from) res.setHeader("X-Picture-From", from);
      res.writeHead(200, { "Content-Type": type, "Cache-Control": keep ? "public, max-age=31536000, immutable" : "no-cache" }).end(req.method === "HEAD" ? undefined : body);
    } catch (e) {
      if (!(e instanceof Problem)) console.error(e);
      res.writeHead(e instanceof Problem ? e.status : 500, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: e instanceof Problem ? e.message : "Something went wrong on our side" }));
    }
  };
}

/** Reads the saved tables under root, at most once a minute, and finds pictures on Hippius or under root. */
export function siteData(root: string, env: Record<string, string | undefined>): () => Promise<AppData> {
  const at = (p: string) => path.join(root, p), store = openStore(env), picture = keepOriginals((sha) => findOriginal(sha, store, [at("pictures"), at("fixtures")]));
  let kept: { time: number; data: Promise<AppData> } | undefined;
  return () => {
    if (!kept || Date.now() - kept.time > 60_000) {
      const data = Promise.all([loadHistory(at("data")), loadForecasts(at("data/forecasts.json")), fs.readFile(at("data/areas.csv"), "utf8"), fs.readFile(at("data/checked.json"), "utf8").then(JSON.parse).catch(() => null)]).then(([feeders, forecasts, areas, checked]): AppData => ({ feeders, forecasts, checked, places: parsePlaces(areas), picture }));
      kept = { time: Date.now(), data };
      data.catch(() => { kept = undefined; });
    }
    return kept.data;
  };
}
