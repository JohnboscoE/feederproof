import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { draftComplaint } from "./complaint.ts";
import { matches, openStore } from "./evidence.ts";
import type { Forecast } from "./forecast.ts";
import type { FeederHistory } from "./history.ts";
import { findOriginal, keepOriginals, loadForecasts, loadHistory, type Original } from "./load.ts";
import { AVERAGE_TEXT, DAY_TEXT, checkAverage, checkDays } from "./rules.ts";

export type AppData = { feeders: FeederHistory[]; forecasts: Forecast[]; picture(sha256: string): Promise<Original | null> };
class Problem extends Error { constructor(readonly status: number, message: string) { super(message); } }

const lastDate = (f: FeederHistory) => f.days[f.days.length - 1].date;

function summary(f: FeederHistory) {
  const hours = f.days.map((d) => d.value);
  return { name: f.name, subco: f.subco, bandA: f.bandA, hours: hours.slice(-4), currentRun: checkDays(hours).currentRun, average: f.average?.value ?? null };
}

function detail(f: FeederHistory, forecasts: Forecast[]) {
  const run = checkDays(f.days.map((d) => d.value)), next = forecasts.filter((x) => x.feeder === f.name && x.target > lastDate(f)).sort((a, b) => a.target.localeCompare(b.target)).pop();
  return {
    ...f, run, runMayBeLonger: run.currentRun > 0 && run.currentRun === f.days.length,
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
      const { feeders, forecasts, picture } = await load();
      if (parts[1] === "feeders" && parts.length === 2) return json({ throughDay: feeders.map(lastDate).sort().pop() ?? null, feeders: feeders.map(summary) });
      if (parts[1] === "feeders" && parts.length === 3) {
        const found = feeders.find((f) => f.name.toUpperCase() === parts[2].trim().toUpperCase());
        if (!found) throw new Problem(404, "No feeder has that name");
        return json(detail(found, forecasts));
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(); } catch { /* no .env file */ }
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), at = (p: string) => path.join(root, p), store = openStore(process.env);
  const picture = keepOriginals((sha) => findOriginal(sha, store, [at("pictures"), at("fixtures")]));
  let kept: { time: number; data: Promise<AppData> } | undefined;
  const load = () => {
    if (!kept || Date.now() - kept.time > 60_000) {
      const data = Promise.all([loadHistory(at("data")), loadForecasts(at("data/forecasts.json"))]).then(([feeders, forecasts]): AppData => ({ feeders, forecasts, picture }));
      kept = { time: Date.now(), data };
      data.catch(() => { kept = undefined; });
    }
    return kept.data;
  };
  // Fetch the newest picture now, so the first visitor does not wait for it.
  load().then(({ feeders }) => { const newest = feeders[0]?.days.at(-1)?.seen.at(-1); return newest && picture(newest.sha256); }).catch((e: Error) => console.error(e.message));
  const port = Number(process.env.PORT ?? 4173), host = process.env.HOST ?? "127.0.0.1";
  http.createServer(createApp(load, at("web/dist"))).listen(port, host, () => console.log(`Feederproof is at http://${host}:${port}`));
}
