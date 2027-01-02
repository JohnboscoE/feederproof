import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { openStore, storePictures, type Store } from "./evidence.ts";

const PAGE = "https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability";
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export type Get = (url: string) => Promise<Buffer>;

/** Finds the one Band A picture on EEDC's page. It never follows any other link. */
export function findPicture(html: string): { url: string; updated: string | null } {
  const found = [...html.matchAll(/<img\b[^>]*?\ssrc="([^"]*band a feeder[^"]*\.(?:png|jpe?g))"/gi)].map((m) => new URL(m[1], PAGE));
  if (found.length !== 1) throw new Error(`Expected one Band A picture on EEDC's page, found ${found.length}. Open the page and check it.`);
  if (found[0].host !== new URL(PAGE).host) throw new Error(`The picture is on ${found[0].host}, not EEDC's site`);
  const d = html.match(/Last Updated on\s+\w+,\s+(\d{1,2})\s+(\w+)\s+(\d{4})/i), month = d ? MONTHS.indexOf(d[2].toLowerCase()) + 1 : 0;
  return { url: found[0].href, updated: d && month ? `${d[3]}-${String(month).padStart(2, "0")}-${d[1].padStart(2, "0")}` : null };
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Saves the current picture unless the same file is already in the folder. Once the page and picture have been read, it notes in noteFile the day in Lagos and the update the page showed. */
export async function collect(dir: string, get: Get, now: Date, noteFile?: string): Promise<string> {
  const { url, updated } = findPicture((await get(PAGE)).toString("utf8"));
  const image = await get(url), hash = sha(image);
  const format = await sharp(image).metadata().then((m) => m.format, () => null);
  if (format !== "png" && format !== "jpeg") throw new Error("EEDC sent something that is not a picture, so nothing was saved");
  if (noteFile) await fs.writeFile(noteFile, JSON.stringify({ on: new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10), updated }) + "\n");
  const have = (await fs.readdir(dir)).filter((f) => /\.(png|jpe?g)$/i.test(f));
  for (const f of have) if (sha(await fs.readFile(path.join(dir, f))) === hash) return `nothing new, already have ${f}`;
  const ext = format === "png" ? "png" : "jpg", base = `eedc-${updated ?? `seen-${now.toISOString().slice(0, 10)}`}`;
  const file = have.some((f) => f.startsWith(`${base}.`)) ? `${base}-${hash.slice(0, 6)}.${ext}` : `${base}.${ext}`;
  await fs.writeFile(path.join(dir, `${file}.part`), image);
  await fs.rename(path.join(dir, `${file}.part`), path.join(dir, file));
  const log = path.join(dir, "saved.csv"), isNew = await fs.access(log).then(() => false, () => true);
  await fs.appendFile(log, `${isNew ? "file,saved_at,page_updated,sha256,url\n" : ""}${file},${now.toISOString()},${updated ?? ""},${hash},${url}\n`);
  return `saved ${file}`;
}

/** One daily run: save EEDC's picture, then copy to Hippius whatever is not there yet. A fault in one half does not stop the other. */
export async function daily(dir: string, get: Get, now: Date, store: Store | null, noteFile?: string): Promise<string> {
  const saved = await collect(dir, get, now, noteFile).catch((e: Error) => e), said = saved instanceof Error ? saved.message : saved;
  let copied = "";
  if (store) {
    const lines = await storePictures(dir, store, false).catch((e: Error) => { throw new Error(`${said}, but not copied: ${e.message}`); });
    const sent = lines.filter((l) => l.startsWith("stored")).length;
    copied = sent ? `; copied ${sent} to Hippius` : `; all ${lines.length} on Hippius`;
  }
  if (saved instanceof Error) throw new Error(said + copied);
  return said + copied;
}

/** EEDC's site can be slow: on 2 January 2027 its 829 KB picture needed about two minutes. */
const download: Get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`EEDC's site answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

/** Tries a few times, because the site or the network may be down for a moment. Every run is written to data/collect.log. */
async function main() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  try { process.loadEnvFile(path.join(root, ".env")); } catch { /* no .env file */ }
  const store = openStore(process.env);
  for (let attempt = 1; attempt <= 4; attempt++) {
    const result = await daily(path.join(root, "pictures"), download, new Date(), store, path.join(root, "data", "checked.json")).catch((e: Error) => e);
    const line = `${new Date().toISOString()} ${result instanceof Error ? `FAILED (try ${attempt} of 4): ${result.message}` : result}`;
    console.log(line);
    await fs.appendFile(path.join(root, "data", "collect.log"), line + "\n");
    if (!(result instanceof Error)) return;
    if (attempt < 4) await new Promise((r) => setTimeout(r, 60_000));
  }
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
