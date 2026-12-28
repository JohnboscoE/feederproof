import type { FeederHistory } from "./history.ts";
import { PROMISED_HOURS, checkDays } from "./rules.ts";

/** https://eversight.numinouslabs.io/docs/signals/numinous-1 */
export const NUMINOUS = "https://signals.numinouslabs.io/api/v1/numinous-1";

export type Question = { system: string; prompt: string };
export type Forecast = { feeder: string; target: string; chance: number; guess: boolean | null; askedAt: string };
export type NuminousConfig = { baseUrl: string; key: string; fetch?: typeof fetch; waitMs?: number };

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

/** Written the way Numinous-1 was trained: the question, how it is settled, then dated evidence. All dates are ISO dates. */
export function question(feeder: FeederHistory, target: string, today: string): Question {
  const evidence = feeder.days.slice(-14).map((d) => `${d.date} - ${d.value === null ? "The figure for this day is not known." : `EEDC published ${d.value} ${d.value === 1 ? "hour" : "hours"} of supply for this feeder.`}`);
  if (feeder.average) evidence.push(`${feeder.average.throughDay} - EEDC's average for this feeder from the 1st of the month to this day is ${feeder.average.value.toFixed(2)} hours a day.`);
  return {
    system: `You are Numinous-1, a calibrated forecasting model by Numinous. You forecast from the evidence you are given. Today is ${today}.`,
    prompt: [
      `QUESTION: Will EEDC, a Nigerian electricity company, publish fewer than ${PROMISED_HOURS} hours of supply on ${target} for its feeder "${feeder.name}"?`,
      `RESOLVES YES IF: EEDC's Band A availability table shows a figure below ${PROMISED_HOURS} for this feeder on ${target}. Figures are whole hours of supply in the day, from 0 to 24.`,
      "EVIDENCE:", ...evidence.sort((a, b) => a.slice(0, 10).localeCompare(b.slice(0, 10))).map((e, i) => `[${i + 1}] ${e}`),
    ].join("\n"),
  };
}

const SHAPE = { type: "json_schema", json_schema: { name: "forecast", schema: { type: "object", properties: { probability: { type: "number" } }, required: ["probability"] } } };

/** Asks Numinous-1, the forecasting model of subnet 6, for the chance of YES. Returns what the call cost in US dollars. */
export async function askNuminous(q: Question, cfg: NuminousConfig): Promise<{ chance: number; cost: number }> {
  const call = cfg.fetch ?? fetch, body = JSON.stringify({ model: "numinous/numinous-1", messages: [{ role: "system", content: q.system }, { role: "user", content: q.prompt }], response_format: SHAPE, max_tokens: 1000 });
  for (let attempt = 1; ; attempt++) {
    const res = await call(`${cfg.baseUrl}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(120_000) })
      .then(async (r) => ({ status: r.status, text: await r.text() }), (e: Error & { cause?: { code?: string } }) => ({ status: 0, text: e.cause?.code ?? e.name }));
    if (res.status >= 200 && res.status < 300) return readAnswer(res.text);
    if (res.status === 401 || res.status === 403) throw new Error("Numinous refused the API key");
    if (res.status === 402) throw new Error("Numinous says the account has no credit. Nothing more was sent");
    if ((res.status && res.status !== 429 && res.status < 500) || attempt === 4) throw new Error(res.status ? `Numinous answered ${res.status}` : `Could not reach Numinous (${res.text})`);
    await new Promise((r) => setTimeout(r, (cfg.waitMs ?? 5_000) * attempt));
  }
}

function readAnswer(text: string): { chance: number; cost: number } {
  let chance: unknown, cut = false, cost = 0;
  try {
    const reply = JSON.parse(text), choice = reply.choices[0];
    cut = choice.finish_reason === "length"; cost = Number(reply.usage?.cost ?? 0);
    if (!cut) chance = JSON.parse(choice.message.content).probability;
  } catch { /* chance stays unset */ }
  if (cut) throw new Error("Numinous's answer was cut short");
  if (typeof chance !== "number" || !(chance >= 0 && chance <= 1)) throw new Error("Numinous sent a forecast that is not between 0 and 1");
  return { chance, cost };
}

/** Hides a feeder's last published day, so a forecast can be checked against it now. The month's average includes that day, so it is worked back to the days before the picture's. */
export function lookBack(f: FeederHistory): { feeder: FeederHistory; target: string; short: boolean } | null {
  const last = f.days[f.days.length - 1], hours = f.days.map((d) => d.value);
  if (!f.bandA || last.value === null) return null;
  let average: FeederHistory["average"] = null;
  const n = Number(last.date.slice(8)), before = n - f.days.length;
  if (f.average?.throughDay === last.date && before > 0 && hours.every((h): h is number => h !== null)) {
    const total = Math.round(f.average.value * n) - hours.reduce((a, b) => a + b, 0);
    average = { value: Number((total / before).toFixed(2)), throughDay: `${last.date.slice(0, 8)}${String(before).padStart(2, "0")}`, picture: f.average.picture };
  }
  return { feeder: { ...f, days: f.days.slice(0, -1), average }, target: last.date, short: last.value < PROMISED_HOURS };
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
