import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, siteData } from "./server.ts";

/** The server as one Vercel function. The figures and pictures are packed beside it by deploy/package.ts. */
export default createApp(siteData(path.dirname(fileURLToPath(import.meta.url)), process.env));
