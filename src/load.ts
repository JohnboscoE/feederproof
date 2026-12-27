import fs from "node:fs/promises";
import path from "node:path";
import { matches, type Store } from "./evidence.ts";
import type { Forecast } from "./forecast.ts";
import { buildHistory, type FeederHistory } from "./history.ts";
import type { Table } from "./types.ts";

/** Reads every saved table, such as data/2026-12-21.ocr.json. */
export async function loadHistory(dir: string): Promise<FeederHistory[]> {
  const files = (await fs.readdir(dir)).filter((f) => /^\d{4}-\d\d-\d\d\..+\.json$/.test(f)).sort();
  return buildHistory(await Promise.all(files.map(async (f): Promise<Table> => JSON.parse(await fs.readFile(path.join(dir, f), "utf8")))));
}

export async function loadForecasts(file: string): Promise<Forecast[]> {
  return fs.readFile(file, "utf8").then(JSON.parse, (e) => { if (e.code === "ENOENT") return []; throw e; });
}

export type Original = { file: Buffer; from: "Hippius" | "Feederproof" };

/** Finds an original picture by fingerprint: on Hippius first, then in these folders if Hippius cannot give an unchanged copy. */
export async function findOriginal(sha256: string, store: Store | null, dirs: string[]): Promise<Original | null> {
  if (store) try {
    for (const ext of ["png", "jpg"]) if (await store.has(`${sha256}.${ext}`)) {
      const file = await store.get(`${sha256}.${ext}`);
      if (matches(file, sha256)) return { file, from: "Hippius" };
      console.error(`The copy of ${sha256} on Hippius does not match its fingerprint`);
    }
  } catch (e) { console.error((e as Error).message); }
  for (const dir of dirs) for (const f of (await fs.readdir(dir).catch((): string[] => [])).filter((n) => /\.(png|jpe?g)$/i.test(n))) {
    const file = await fs.readFile(path.join(dir, f));
    if (matches(file, sha256)) return { file, from: "Feederproof" };
  }
  return null;
}

/** Remembers checked pictures, so visitors don't wait for Hippius each time. A local copy is remembered for one minute, then Hippius is tried again. */
export function keepOriginals(find: (sha256: string) => Promise<Original | null>, now: () => number = Date.now, limit = 20): (sha256: string) => Promise<Original | null> {
  const kept = new Map<string, { until: number; found: Promise<Original | null> }>();
  return (sha256) => {
    const had = kept.get(sha256);
    if (had && had.until > now()) return had.found;
    const entry = { until: Infinity, found: find(sha256) };
    kept.delete(sha256);
    kept.set(sha256, entry);
    if (kept.size > limit) kept.delete(kept.keys().next().value!);
    entry.found.then((o) => { if (o?.from !== "Hippius") entry.until = now() + 60_000; }, () => { kept.delete(sha256); });
    return entry.found;
  };
}
