import fs from "node:fs/promises";
import path from "node:path";
import { isWholeHours } from "./checks.ts";
import type { Strip } from "./strips.ts";
import type { Reading } from "./types.ts";

export type VisionConfig = { baseUrl: string; model: string; key: string; cacheDir: string; retryMs?: number };
export type VisionRow = { name: string; bandA: boolean; reading: Reading };

export function visionConfig(env: NodeJS.ProcessEnv, cacheDir: string): VisionConfig | null {
  const { VISION_BASE_URL: baseUrl, VISION_MODEL: model, VISION_API_KEY: key } = env;
  return baseUrl && model && key ? { baseUrl: baseUrl.replace(/\/$/, ""), model, key, cacheDir } : null;
}

export function prompt(dayCount: number): string {
  const days = Array.from({ length: dayCount }, (_, i) => `DAY${i + 1}`).join("|");
  return [
    "This picture is part of a table of electricity feeders. Copy every row exactly as printed, top to bottom.",
    `The columns are: a band letter (sometimes blank), the row number, the feeder name, ${dayCount} whole numbers of hours, and an average with two decimals.`,
    `Write one line per row in this form: NUMBER|FEEDER NAME|BAND|${days}|AVERAGE`,
    "For a blank band write -. If you cannot read a figure write ? and do not guess.",
    "Write only those lines, with no heading and no explanation.",
  ].join("\n");
}

/** Reads the reply line by line, leaving out any <thought> or <think> part the model wrote first. Anything that is not a clean figure becomes null. */
export function parseReply(text: string, firstRow: number, lastRow: number, dayCount: number): Map<number, VisionRow> {
  const rows = new Map<number, VisionRow>();
  const answer = text.replace(/<(thought|think)>[\s\S]*?(<\/\1>|$)/g, "\n");
  for (const line of answer.split(/\r?\n/)) {
    const f = line.trim().replace(/^\||\|$/g, "").split("|").map((s) => s.trim());
    if (f.length !== dayCount + 4 || !/^\d+$/.test(f[0])) continue;
    const sn = Number(f[0]);
    if (sn < firstRow || sn > lastRow || rows.has(sn)) continue;
    const days = f.slice(3, 3 + dayCount).map((t) => (/^\d{1,2}$/.test(t) && isWholeHours(Number(t)) ? Number(t) : null));
    const avg = /^\d{1,2}\.\d{1,2}$/.test(f[3 + dayCount]) ? Number(f[3 + dayCount]) : null;
    rows.set(sn, { name: f[1], bandA: f[2].toUpperCase() === "A", reading: [...days, avg] });
  }
  return rows;
}

/** Sends each strip to the model, one at a time. Replies are kept on disk, so a rerun costs nothing. */
export async function readWithVision(strips: Strip[], dayCount: number, sha256: string, cfg: VisionConfig): Promise<Map<number, VisionRow>> {
  const all = new Map<number, VisionRow>();
  await fs.mkdir(cfg.cacheDir, { recursive: true });
  for (const s of strips) {
    const file = path.join(cfg.cacheDir, `${sha256.slice(0, 12)}-${cfg.model.replace(/[^\w.-]+/g, "_")}-${s.firstRow}.txt`);
    let reply = await fs.readFile(file, "utf8").catch(() => null);
    if (reply === null) { reply = await ask(s.jpeg, prompt(dayCount), cfg); await fs.writeFile(file, reply); }
    const rows = parseReply(reply, s.firstRow, s.lastRow, dayCount);
    console.log(`  rows ${s.firstRow} to ${s.lastRow}: the model returned ${rows.size} of ${s.lastRow - s.firstRow + 1}`);
    for (const [sn, r] of rows) all.set(sn, r);
  }
  return all;
}

async function ask(jpeg: Buffer, text: string, cfg: VisionConfig): Promise<string> {
  const wait = cfg.retryMs ?? 20_000;
  const body = JSON.stringify({
    model: cfg.model, temperature: 0, max_tokens: 4000,
    messages: [{ role: "user", content: [{ type: "text", text }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } }] }],
  });
  const send = async () => {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(180_000) });
    return { status: res.status, raw: await res.text() };
  };
  /** Status 0 means no whole answer came back. */
  const dropped = (e: Error & { cause?: { code?: string } }) => ({ status: 0, raw: e.name === "TimeoutError" ? "no answer in 3 minutes" : `connection lost (${e.cause?.code ?? e.name})` });
  for (let attempt = 1; ; attempt++) {
    const { status, raw } = await send().catch(dropped);
    if (status >= 200 && status < 300) {
      const content = JSON.parse(raw)?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) return content;
      throw new Error(`${cfg.model} sent an empty reply: ${raw.slice(0, 300)}`);
    }
    if (!status && attempt === 4) throw new Error(`Could not reach ${new URL(cfg.baseUrl).hostname}: ${raw}`);
    if ((status && status !== 429 && status < 500) || attempt === 4) throw new Error(`${cfg.model} answered ${status}: ${raw.slice(0, 300)}`);
    console.log(`  ${status ? `${status} from the model` : raw}, trying again in ${(wait * attempt) / 1000}s`);
    await new Promise((r) => setTimeout(r, wait * attempt));
  }
}
