import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { openStore, storePictures } from "./evidence.ts";
import { describeFeeder } from "./feeder.ts";
import { NUMINOUS, askNuminous, lookBack, onStreak, question, sameAsLastDay, scoreForecasts, targetDay, type Question } from "./forecast.ts";
import { findGrid } from "./grid.ts";
import { buildHistory } from "./history.ts";
import { loadForecasts, loadHistory } from "./load.ts";
import { readWithOcr } from "./ocr.ts";
import { PROMISED_HOURS } from "./rules.ts";
import { makeStrips } from "./strips.ts";
import { buildRows, datesUpTo, parseFeeders, score } from "./table.ts";
import type { Table } from "./types.ts";
import { readWithVision, visionConfig } from "./vision.ts";

const USAGE = `npm run read -- <picture> --last-day 2026-12-21 [--ocr-only]
npm run score -- <table.json> <key.csv>
npm run feeder -- <table.json> "UNN 11KV"
npm run store
npm run forecast -- [--ask 5]
npm run lookback -- <table.json> [--ask 5]`;

async function read(args: string[]) {
  const picture = args[0], at = args.indexOf("--last-day"), lastDay = at > 0 ? args[at + 1] : undefined;
  if (!picture || picture.startsWith("--") || !lastDay) throw new Error(`Usage:\n${USAGE}`);
  const dates = datesUpTo(lastDay, 4), daysInAverage = Number(lastDay.slice(8, 10));
  const sha256 = createHash("sha256").update(await fs.readFile(picture)).digest("hex");
  const grid = await findGrid(picture);
  console.log(`Found ${grid.rows.length} rows`);

  const cfg = args.includes("--ocr-only") ? null : visionConfig(process.env, "data/cache");
  if (!cfg && !args.includes("--ocr-only")) throw new Error("No vision model is set. Copy .env.example to .env and add a key, or add --ocr-only to run without one.");
  const model = cfg ? await readWithVision(await makeStrips(picture, grid), grid.days.length, sha256, cfg) : null;
  console.log("Reading again with offline OCR, which takes a minute or two");
  const ocr = await readWithOcr(picture, grid, daysInAverage);

  const { rows, nameNotes } = buildRows(grid, parseFeeders(await fs.readFile("data/feeders.csv", "utf8")), model, ocr, daysInAverage);
  const readBy = cfg ? `${cfg.model} at ${new URL(cfg.baseUrl).host}` : "offline OCR only";
  const table: Table = { company: "EEDC", picture: path.basename(picture), sha256, readBy, dates, rows };
  const file = `data/${lastDay}.${cfg ? cfg.model.replace(/[^\w.-]+/g, "_") : "ocr"}.json`;
  await fs.writeFile(file, JSON.stringify(table, null, 1) + "\n");
  const cells = rows.flatMap((r) => [...r.days, r.avg]), held = cells.filter((c) => c.value === null).length;
  console.log(`Accepted ${cells.length - held} of ${cells.length} figures, held back ${held}`);
  for (const n of nameNotes) console.log(`  name differs, ${n}`);
  console.log(`Saved ${file}`);
}

async function store() {
  const to = openStore(process.env);
  if (!to) throw new Error("Hippius is not set up. Add its three settings to .env, as shown in .env.example.");
  for (const line of await storePictures("pictures", to)) console.log(line);
}

const MOST_USD = 0.1;
/** --ask must come with a number, so nobody spends anything by accident. 0 means only show the questions. */
function howMany(args: string[]): number {
  const at = args.indexOf("--ask"), count = at < 0 ? 0 : Number(args[at + 1]);
  if (at >= 0 && !(Number.isInteger(count) && count > 0)) throw new Error("--ask needs a number, such as --ask 5");
  return count;
}

/** Asks one question at a time, hands back each answer to be saved, and stops at 10 US cents. */
async function askAll<T>(items: T[], ask: (t: T) => Question, save: (t: T, chance: number) => Promise<void>): Promise<void> {
  const key = process.env.NUMINOUS_API_KEY;
  if (!key) throw new Error("NUMINOUS_API_KEY is not set. Add it to .env, as shown in .env.example.");
  let spent = 0, asked = 0;
  for (const item of items) {
    if (spent >= MOST_USD) { console.log("Stopped at the 10 cent limit"); break; }
    const { chance, cost } = await askNuminous(ask(item), { baseUrl: NUMINOUS, key }).catch((e: Error) => { throw new Error(`${e.message}. ${asked} answers were saved, for $${spent.toFixed(4)}`); });
    spent += cost; asked++;
    await save(item, chance);
  }
  console.log(`Asked ${asked}, for $${spent.toFixed(4)}`);
}

/** Forecasts tomorrow for feeders on day 4 to 6 of a run. */
async function forecast(args: string[]) {
  const file = "data/forecasts.json", feeders = await loadHistory("data"), log = await loadForecasts(file), s = scoreForecasts(log, feeders), count = howMany(args);
  console.log(`So far, on ${s.days} days EEDC has since published: Numinous right ${s.numinousRight}, "same as the last day" right ${s.guessRight}. Not scored: ${s.notScored}`);
  const now = new Date(), target = targetDay(now, feeders.map((f) => f.days[f.days.length - 1].date).sort().pop()), today = new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
  const due = onStreak(feeders).filter((f) => !log.some((x) => x.feeder === f.name && x.target === target));
  console.log(`${due.length} feeders are on day 4 to 6 of a run`);
  if (!count) return due.slice(0, 1).forEach((f) => console.log(question(f, target, today).prompt));
  await askAll(due.slice(0, count), (f) => question(f, target, today), async (f, chance) => {
    log.push({ feeder: f.name, target, chance, guess: sameAsLastDay(f), askedAt: new Date().toISOString() });
    await fs.writeFile(file, JSON.stringify(log, null, 1) + "\n");
    console.log(`  ${f.name}: ${Math.round(chance * 100)}% chance of fewer than 20 hours on ${target}`);
  });
}

/** A test on days already published: hides each feeder's last day, asks about it, and compares two simple guesses. */
async function lookback(args: string[]) {
  if (!args[0] || args[0].startsWith("--")) throw new Error(`Usage:\n${USAGE}`);
  const table: Table = JSON.parse(await fs.readFile(args[0], "utf8")), cases = buildHistory([table]).flatMap((f) => lookBack(f) ?? []), count = howMany(args);
  if (!cases.length) throw new Error("No feeder in this table can be tested");
  const file = `data/lookback-${cases[0].target}.json`, log = await loadForecasts(file), due = cases.filter((c) => !log.some((x) => x.feeder === c.feeder.name));
  if (!count) console.log(`${due.length} of ${cases.length} feeders not asked about yet. The first question would be:\n${question(cases[0].feeder, cases[0].target, cases[0].target).prompt}`);
  else await askAll(due.slice(0, count), (c) => question(c.feeder, c.target, c.target), async (c, chance) => {
    log.push({ feeder: c.feeder.name, target: c.target, chance, guess: sameAsLastDay(c.feeder), askedAt: new Date().toISOString() });
    await fs.writeFile(file, JSON.stringify(log, null, 1) + "\n");
  });
  const done = cases.flatMap((c) => { const x = log.find((l) => l.feeder === c.feeder.name); return x && x.guess !== null && c.feeder.average ? [{ ...x, short: c.short, average: c.feeder.average.value < PROMISED_HOURS }] : []; });
  if (!done.length) return;
  const right = (say: (d: (typeof done)[number]) => boolean) => `${done.filter((d) => say(d) === d.short).length} of ${done.length}`;
  console.log(`${done.filter((d) => d.short).length} of these ${done.length} feeders were short on ${cases[0].target}\nNuminous-1 right:              ${right((d) => d.chance >= 0.5)}\n"Same as the day before" right: ${right((d) => d.guess!)}\n"Same as the average" right:    ${right((d) => d.average)}`);
}

async function main() {
  if (process.loadEnvFile) try { process.loadEnvFile(); } catch { /* no .env file */ }
  const [command, ...args] = process.argv.slice(2);
  if (command === "read") return read(args);
  if (command === "store") return store();
  if (command === "forecast") return forecast(args);
  if (command === "lookback") return lookback(args);
  if ((command !== "score" && command !== "feeder") || args.length < 2) throw new Error(`Usage:\n${USAGE}`);
  const table: Table = JSON.parse(await fs.readFile(args[0], "utf8"));
  if (command === "score") {
    const s = score(table.rows, await fs.readFile(args[1], "utf8")), pct = (n: number) => `${n} of ${s.total} (${((100 * n) / s.total).toFixed(1)}%)`;
    console.log(`Read by ${table.readBy}\nModel alone:        ${table.readBy === "offline OCR only" ? "not run" : pct(s.modelRight)}\nOCR alone:          ${pct(s.ocrRight)}\nAccepted and right: ${pct(s.right)}\nHeld for a person:  ${pct(s.held)}\nAccepted but WRONG: ${pct(s.wrong.length)}`);
    s.wrong.forEach((w) => console.log(`  ${w}`));
    const pass = s.modelRight >= Math.ceil(0.99 * s.total) && s.wrong.length === 0;
    console.log(pass ? "PASS" : "NOT YET: the target is a model score of 99% and no wrong figure accepted");
    return;
  }
  const want = args[1].trim().toUpperCase(), row = table.rows.find((r) => r.name === want);
  if (row) return console.log(describeFeeder(row, table));
  const near = table.rows.filter((r) => r.name.includes(want)).map((r) => r.name);
  throw new Error(near.length ? `Which one? ${near.join("; ")}` : `No feeder called "${args[1]}"`);
}

main().catch((e: Error) => { console.error(e.message); process.exitCode = 1; });
