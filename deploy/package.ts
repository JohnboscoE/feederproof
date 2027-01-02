import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** How Vercel should serve the package. See https://vercel.com/docs/build-output-api/configuration */
export const siteConfig = {
  version: 3,
  routes: [
    { src: "/.*", continue: true, headers: {
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "Referrer-Policy": "strict-origin-when-cross-origin", "X-Content-Type-Options": "nosniff",
    } },
    { src: "/assets/.*", continue: true, headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
    { handle: "filesystem" },
    { src: "/api/.*", dest: "/api" },
  ] as { src?: string; dest?: string; handle?: string; continue?: boolean; headers?: Record<string, string> }[],
};

/** Packs the server into one file, with the saved tables and EEDC's pictures beside it. Only files that match these names go in. */
export async function packageServer(out: string): Promise<void> {
  await build({
    entryPoints: [path.join(root, "src/hosted.ts")], outfile: path.join(out, "index.mjs"), bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "error",
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  for (const [dir, wanted] of [["data", /^((forecasts|\d{4}-\d\d-\d\d\..+)\.json|areas\.csv|checked\.json)$/], ["pictures", /^eedc-.+\.(png|jpg)$/]] as const) {
    await fs.mkdir(path.join(out, dir), { recursive: true });
    for (const f of (await fs.readdir(path.join(root, dir))).filter((n) => wanted.test(n))) await fs.copyFile(path.join(root, dir, f), path.join(out, dir, f));
  }
  await fs.writeFile(path.join(out, ".vc-config.json"), JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 60, regions: ["lhr1"] }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(root, ".vercel/output");
  await fs.rm(out, { recursive: true, force: true });
  await fs.cp(path.join(root, "web/dist"), path.join(out, "static"), { recursive: true });
  await packageServer(path.join(out, "functions/api.func"));
  await fs.writeFile(path.join(out, "config.json"), JSON.stringify(siteConfig, null, 1));
  console.log(`Packed for Vercel in ${path.relative(root, out)}`);
}
