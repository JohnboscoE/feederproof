import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Store } from "./evidence.ts";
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

/** Finds an original picture by fingerprint, in the outside store first and then in these folders. */
export async function findOriginal(sha256: string, store: Store | null, dirs: string[]): Promise<Buffer | null> {
  for (const ext of store ? ["png", "jpg"] : []) if (await store!.has(`${sha256}.${ext}`)) return store!.get(`${sha256}.${ext}`);
  for (const dir of dirs) for (const f of (await fs.readdir(dir)).filter((n) => /\.(png|jpe?g)$/i.test(n))) {
    const file = await fs.readFile(path.join(dir, f));
    if (createHash("sha256").update(file).digest("hex") === sha256) return file;
  }
  return null;
}
