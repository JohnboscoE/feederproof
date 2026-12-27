import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, siteData } from "./server.ts";

// Runs the web app on this computer: npm run build, then npm start.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch { /* no .env file */ }
const load = siteData(root, process.env);
// Fetch the newest picture now, so the first visitor does not wait for it.
load().then(({ feeders, picture }) => { const newest = feeders[0]?.days.at(-1)?.seen.at(-1); return newest && picture(newest.sha256); }).catch((e: Error) => console.error(e.message));
const port = Number(process.env.PORT ?? 4173), host = process.env.HOST ?? "127.0.0.1";
http.createServer(createApp(load, path.join(root, "web/dist"))).listen(port, host, () => console.log(`Feederproof is at http://${host}:${port}`));
