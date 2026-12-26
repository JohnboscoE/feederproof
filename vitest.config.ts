import { defineConfig } from "vitest/config";

// The laptop this runs on is often short of memory, so tests get more time and fewer run at once.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 30_000, maxWorkers: 2 } });
