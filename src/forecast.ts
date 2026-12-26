import type { FeederHistory } from "./history.ts";
import { PROMISED_HOURS, checkDays } from "./rules.ts";

const PAGE = "https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability";
const WAIT_MS = 5_000, LIMIT_MS = 5 * 60_000;
const longDate = (iso: string, year = true) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

export type Question = { title: string; description: string; cutoff: string; topics: string[] };
export type Forecast = { feeder: string; target: string; chance: number; guess: boolean | null; askedAt: string };
export type NuminousConfig = { baseUrl: string; key: string; fetch?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<unknown> };

/** Band A feeders whose latest run of short days could reach seven soon. Others are not asked about, to limit cost. */
export function onStreak(feeders: FeederHistory[]): FeederHistory[] {
  return feeders.filter((f) => { const run = checkDays(f.days.map((d) => d.value)).currentRun; return f.bandA && run >= 4 && run <= 6; });
}

/** Tomorrow in Lagos. Refuses when the newest figures are more than three days older, because a run that old says little about tomorrow. */
export function targetDay(now: Date, lastPublished: string | undefined): string {
  if (!lastPublished) throw new Error("No figures are saved yet. Read a picture first");
  const target = new Date(now.getTime() + 25 * 3_600_000).toISOString().slice(0, 10);
  if (Date.parse(target) - Date.parse(lastPublished) > 3 * 86_400_000) throw new Error(`EEDC's figures stop at ${lastPublished}, too long before ${target}`);
  return target;
}

/** target is an ISO date. Lagos is one hour ahead of UTC, so its day ends at 22:59:59Z. */
export function question(feeder: FeederHistory, target: string): Question {
  const hours = feeder.days.slice(-14).map((d) => `${longDate(d.date, false)} ${d.value ?? "unknown"}`).join(", ");
  return {
    title: `Will EEDC publish fewer than ${PROMISED_HOURS} hours of supply on ${longDate(target)} for its feeder "${feeder.name}"?`,
    description: `Resolves YES if the Band A availability table on EEDC's website (${PAGE}) shows a figure below ${PROMISED_HOURS} hours for this feeder on ${longDate(target)}. Resolves NO if it shows ${PROMISED_HOURS} hours or more. EEDC (Enugu Electricity Distribution Company, Nigeria) publishes each feeder's hours as whole numbers from 0 to 24. Latest published hours: ${hours}.`,
    cutoff: `${target}T22:59:59Z`, topics: ["energy", "Nigeria"],
  };
}

/** Asks Numinous, subnet 6, for the chance of YES. It uses an API key only and never makes a payment. */
export async function askNuminous(q: Question, cfg: NuminousConfig): Promise<number> {
  const { fetch: call = fetch, now = Date.now, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = cfg;
  const url = `${cfg.baseUrl}/api/v1/forecasters/prediction-jobs`;
  const send = async (to: string, init: RequestInit = {}) => {
    const res = await call(to, { ...init, headers: { "X-API-Key": cfg.key, "Content-Type": "application/json" }, signal: AbortSignal.timeout(60_000) });
    if (res.status === 401 || res.status === 403) throw new Error("Numinous refused the API key");
    if (res.status === 402) throw new Error("Numinous asked for a payment. Nothing was paid");
    if (!res.ok) throw new Error(`Numinous answered ${res.status}`);
    return res.json() as Promise<{ prediction_id?: string; status?: string; error?: unknown; result?: { prediction?: unknown } }>;
  };
  const start = now(), { prediction_id: id } = await send(url, { method: "POST", body: JSON.stringify(q) });
  if (!id) throw new Error("Numinous did not return a job number");
  while (now() - start < LIMIT_MS) {
    const job = await send(`${url}/${encodeURIComponent(id)}`);
    if (job.status === "FAILED") throw new Error(`Numinous could not make a forecast: ${String(job.error ?? "no reason given")}`);
    if (job.status === "COMPLETED") {
      const p = job.result?.prediction;
      if (typeof p !== "number" || !(p >= 0 && p <= 1)) throw new Error("Numinous sent a forecast that is not between 0 and 1");
      return p;
    }
    await sleep(WAIT_MS);
  }
  throw new Error("Numinous had not answered after 5 minutes");
}

/** The simple guess to beat: the last published day repeats. Null when that day is unknown. */
export function sameAsLastDay(feeder: FeederHistory): boolean | null {
  const last = feeder.days[feeder.days.length - 1]?.value ?? null;
  return last === null ? null : last < PROMISED_HOURS;
}

/** Compares forecasts with what EEDC later published, on the days where both methods gave an answer. */
export function scoreForecasts(log: Forecast[], feeders: FeederHistory[]) {
  const s = { days: 0, numinousRight: 0, guessRight: 0, notScored: 0 };
  for (const f of log) {
    const hours = feeders.find((h) => h.name === f.feeder)?.days.find((d) => d.date === f.target)?.value ?? null;
    if (hours === null || f.guess === null) { s.notScored++; continue; }
    const short = hours < PROMISED_HOURS;
    s.days++;
    if ((f.chance >= 0.5) === short) s.numinousRight++;
    if (f.guess === short) s.guessRight++;
  }
  return s;
}
