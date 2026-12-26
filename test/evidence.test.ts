import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { matches, openStore, storePictures, type Store } from "../src/evidence.ts";
import { findOriginal, keepOriginals, type Original } from "../src/load.ts";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const picture = Buffer.from("pretend picture bytes");
const memory = (spoil = false) => {
  const files = new Map<string, Buffer>(), sent: string[] = [];
  const store: Store = { has: async (n) => files.has(n), get: async (n) => files.get(n)!, put: async (n, f) => { sent.push(n); files.set(n, spoil ? Buffer.concat([f, Buffer.from("!")]) : f); } };
  return { store, sent };
};
const folder = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-"));
  fs.writeFileSync(path.join(d, "eedc-2026-12-22.png"), picture);
  for (const other of ["saved.csv", "README.txt", "holiday.png", "Band A Compensation.xlsx"]) fs.writeFileSync(path.join(d, other), other);
  return d;
};

describe("checking a stored picture", () => {
  it("fails when one byte has changed", () => {
    const changed = Buffer.from(picture); changed[3] ^= 1;
    expect(matches(picture, sha(picture))).toBe(true);
    expect(matches(changed, sha(picture))).toBe(false);
  });
});

describe("storing the pictures", () => {
  it("sends only EEDC's pictures, named by fingerprint, and never sends one twice", async () => {
    const { store, sent } = memory(), d = folder(), name = `${sha(picture)}.png`;
    expect(await storePictures(d, store)).toEqual([`stored eedc-2026-12-22.png as ${name}`]);
    expect(await storePictures(d, store)).toEqual(["already stored eedc-2026-12-22.png"]);
    expect(sent).toEqual([name]);
  });
  it("stops when the stored copy differs from what was sent, now or on a later run", async () => {
    const { store } = memory(true), d = folder();
    await expect(storePictures(d, store)).rejects.toThrow("does not match its fingerprint");
    await expect(storePictures(d, store)).rejects.toThrow("does not match its fingerprint");
  });
});

describe("finding an original", () => {
  it("takes it from Hippius first, and says so", async () => {
    const { store } = memory(), d = folder();
    await storePictures(d, store);
    expect(await findOriginal(sha(picture), store, [])).toEqual({ file: picture, from: "Hippius" });
  });
  it("uses the copy kept here when Hippius is off, down, missing it, or has a changed copy", async () => {
    const d = folder(), down = async () => { throw new Error("Could not reach Hippius (TimeoutError)"); }, spoilt = memory(true).store;
    await storePictures(d, spoilt).catch(() => undefined);
    for (const store of [null, { has: down, get: down, put: down }, memory().store, spoilt]) expect(await findOriginal(sha(picture), store, [d])).toEqual({ file: picture, from: "Feederproof" });
    expect(await findOriginal("0".repeat(64), null, [d])).toBeNull();
  });
});

describe("remembering a picture that has been checked", () => {
  const setup = (...answers: (Original | null | Error)[]) => {
    let clock = 0; const asked: string[] = [];
    const get = keepOriginals(async (s) => { const a = answers[Math.min(asked.push(s), answers.length) - 1]; if (a instanceof Error) throw a; return a; }, () => clock, 2);
    return { get, asked, wait: (ms: number) => { clock += ms; } };
  };
  const hippius: Original = { file: picture, from: "Hippius" }, local: Original = { file: picture, from: "Feederproof" };
  it("asks Hippius once, even for two visitors at the same moment", async () => {
    const s = setup(hippius);
    expect(await Promise.all([s.get("a"), s.get("a")])).toEqual([hippius, hippius]);
    s.wait(86_400_000); await s.get("a");
    expect(s.asked).toEqual(["a"]);
  });
  it("tries Hippius again a minute after using the local copy", async () => {
    const s = setup(local, hippius);
    expect([await s.get("a"), await s.get("a")]).toEqual([local, local]);
    s.wait(60_001);
    expect(await s.get("a")).toEqual(hippius);
    expect(s.asked).toHaveLength(2);
  });
  it("does not remember a failure, and lets go of the oldest when full", async () => {
    const s = setup(new Error("disk"), hippius);
    await expect(s.get("a")).rejects.toThrow("disk");
    for (const name of ["a", "b", "c", "a"]) await s.get(name);
    expect(s.asked).toEqual(["a", "a", "b", "c", "a"]);
  });
});

describe("talking to Hippius", () => {
  let server: http.Server | undefined;
  afterEach(() => { server?.closeAllConnections(); server?.close(); });
  const keys = { HIPPIUS_BUCKET: "proof", HIPPIUS_ACCESS_KEY: "hip_test", HIPPIUS_SECRET_KEY: "do-not-print-me" };
  const listen = async (handler: http.RequestListener) => {
    server = http.createServer(handler);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  };
  it("is off until all three settings are there", () => {
    expect(openStore({})).toBeNull();
    expect(openStore({ ...keys, HIPPIUS_SECRET_KEY: "" })).toBeNull();
  });
  it("saves and reads back the same bytes, signed for Hippius's region", async () => {
    const files = new Map<string, Buffer>(), auth: string[] = [];
    const url = await listen(async (req, res) => {
      const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
      const key = req.url!.split("?")[0]; auth.push(String(req.headers.authorization));
      if (req.method === "PUT") { files.set(key, Buffer.concat(parts)); return res.end(); }
      if (!files.has(key)) { res.statusCode = 404; return res.end(); }
      res.end(req.method === "HEAD" ? undefined : files.get(key));
    });
    const store = openStore({ ...keys, HIPPIUS_ENDPOINT: url })!;
    expect(await store.has("a.png")).toBe(false);
    await store.put("a.png", picture);
    expect(await store.has("a.png")).toBe(true);
    expect(await store.get("a.png")).toEqual(picture);
    expect([...files.keys()]).toEqual(["/proof/a.png"]);
    expect(auth.every((a) => a.includes("/decentralized/s3/") && !a.includes("do-not-print-me"))).toBe(true);
  });
  it("explains a refused key without printing it", async () => {
    const url = await listen((req, res) => { req.resume(); res.statusCode = 403; res.end("<Error><Code>AccessDenied</Code><Message>do-not-print-me</Message></Error>"); });
    const error = await openStore({ ...keys, HIPPIUS_ENDPOINT: url })!.put("a.png", picture).catch((e: Error) => e) as Error;
    expect(error.message).toBe("Hippius answered 403 (AccessDenied)");
  });
  it("names the fault when Hippius cannot be reached", async () => {
    const error = await openStore({ ...keys, HIPPIUS_ENDPOINT: "http://127.0.0.1:1" })!.has("a.png").catch((e: Error) => e) as Error;
    expect(error.message).toBe("Could not reach Hippius (ECONNREFUSED)");
  });
});
