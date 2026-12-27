import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** Somewhere outside this laptop that keeps the original pictures. */
export type Store = { has(name: string): Promise<boolean>; get(name: string): Promise<Buffer>; put(name: string, file: Buffer): Promise<void> };

const fingerprint = (file: Buffer) => createHash("sha256").update(file).digest("hex");
export const matches = (file: Buffer, sha256: string) => fingerprint(file) === sha256;

/** Says what went wrong without repeating the server's text, which could hold something private. */
function explain(e: unknown): Error {
  const { name, code, $metadata } = e as { name?: string; code?: string; $metadata?: { httpStatusCode?: number } };
  return new Error($metadata?.httpStatusCode ? `Hippius answered ${$metadata.httpStatusCode} (${name})` : `Could not reach Hippius (${code ?? name})`);
}

/** Hippius, subnet 75, which speaks the S3 protocol. Returns null until its three settings are in .env. */
export function openStore(env: Record<string, string | undefined>): Store | null {
  const { HIPPIUS_BUCKET: Bucket, HIPPIUS_ACCESS_KEY: accessKeyId, HIPPIUS_SECRET_KEY: secretAccessKey } = env;
  if (!Bucket || !accessKeyId || !secretAccessKey) return null;
  const s3 = new S3Client({
    endpoint: env.HIPPIUS_ENDPOINT || "https://s3.hippius.com", region: "decentralized", forcePathStyle: true, credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 2, requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  return {
    has: (Key) => s3.send(new HeadObjectCommand({ Bucket, Key })).then(() => true, (e) => { if (e?.$metadata?.httpStatusCode === 404) return false; throw explain(e); }),
    get: (Key) => s3.send(new GetObjectCommand({ Bucket, Key })).then(async (r) => Buffer.from(await r.Body!.transformToByteArray())).catch((e) => { throw explain(e); }),
    put: (Key, Body) => s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: Key.endsWith(".png") ? "image/png" : "image/jpeg" })).then(() => undefined, (e) => { throw explain(e); }),
  };
}

/** Sends each of EEDC's pictures once, then reads it back and compares fingerprints. Nothing else in the folder is sent. With recheck off, a picture that is already there is not downloaded again. */
export async function storePictures(dir: string, store: Store, recheck = true): Promise<string[]> {
  const out: string[] = [];
  for (const file of (await fs.readdir(dir)).filter((f) => /^eedc-.*\.(png|jpg)$/.test(f)).sort()) {
    const picture = await fs.readFile(path.join(dir, file)), sha256 = fingerprint(picture), name = sha256 + path.extname(file);
    const had = await store.has(name);
    if (!had) await store.put(name, picture);
    if ((!had || recheck) && !matches(await store.get(name), sha256)) throw new Error(`The stored copy of ${file} does not match its fingerprint`);
    out.push(had ? `already stored ${file}` : `stored ${file} as ${name}`);
  }
  return out;
}
