import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { packageServer, siteConfig } from "../deploy/package.ts";

describe("the package that goes online", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-")), hippius = Object.keys(process.env).filter((k) => k.startsWith("HIPPIUS_")).map((k) => [k, process.env[k]] as const);
  let server: http.Server, base = "";
  beforeAll(async () => {
    for (const [k] of hippius) delete process.env[k];
    await packageServer(out);
    server = http.createServer((await import(pathToFileURL(path.join(out, "index.mjs")).href)).default);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { for (const [k, v] of hippius) process.env[k] = v; server.closeAllConnections(); server.close(); });

  it("has the server, the figures and the pictures, and nothing else", () => {
    const files = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(out, path.join(f.parentPath, f.name)).replaceAll("\\", "/"));
    expect(files).toContain("data/2026-12-21.ocr.json");
    expect(files).toContain("pictures/eedc-2026-12-22.png");
    expect(files).toContain("data/areas.csv");
    expect(files.filter((f) => !/^(index\.mjs|\.vc-config\.json|data\/(forecasts|\d{4}-\d\d-\d\d\..+)\.json|data\/areas\.csv|data\/checked\.json|pictures\/eedc-.+\.(png|jpg))$/.test(f))).toEqual([]);
  });
  it("answers from its own folder, without any key", async () => {
    const list = await (await fetch(`${base}/api/feeders`)).json() as { feeders: unknown[] };
    expect(list.feeders).toHaveLength(135);
    const unn = await (await fetch(`${base}/api/feeders/UNN%2011KV`)).json() as { run: { longestRun: number }; days: { seen: { sha256: string }[] }[] };
    expect(unn.run.longestRun).toBe(3);
    const sha = unn.days[0].seen[0].sha256, picture = await fetch(`${base}/api/pictures/${sha}`);
    expect(createHash("sha256").update(Buffer.from(await picture.arrayBuffer())).digest("hex")).toBe(sha);
    expect(picture.headers.get("X-Picture-From")).toBe("Feederproof");
  });
  it("is described to Vercel in the fields its docs require", () => {
    expect(JSON.parse(fs.readFileSync(path.join(out, ".vc-config.json"), "utf8"))).toMatchObject({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false });
    expect(siteConfig.version).toBe(3);
    expect(siteConfig.routes.at(-1)).toEqual({ src: "/api/.*", dest: "/api" });
  });
});
