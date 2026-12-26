import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findGrid } from "../src/grid.ts";
import { makeStrips, type Strip } from "../src/strips.ts";
import { buildRows, parseCsv, parseFeeders, score } from "../src/table.ts";
import type { Table } from "../src/types.ts";
import { parseReply, readWithVision, visionConfig, type VisionConfig } from "../src/vision.ts";

const picture = "fixtures/eedc-2026-12-22.jpg", keyCsv = fs.readFileSync("fixtures/eedc-2026-12-22.key.csv", "utf8");
const key = parseCsv(keyCsv), feeders = parseFeeders(fs.readFileSync("data/feeders.csv", "utf8"));
/** OCR figures recorded from a real run on the same picture. */
const ocr = (JSON.parse(fs.readFileSync("fixtures/eedc-2026-12-22.ocr.json", "utf8")) as Table).rows.map((r) => [...r.days, r.avg].map((c) => c.ocr));

describe("reading the model's reply", () => {
  it("keeps clean rows and ignores chatter, headings and rows from another strip", () => {
    const rows = parseReply("Here you go:\n```\n| 90|UNN 11KV|A|14|11|14|24|20.57 |\n52|ARMY BARRACKS OGIDI 11KV|-|14|14|16|17|15.00\n91|X|A|1|2|3|4|5.00\n```", 46, 90, 4);
    expect([...rows.keys()]).toEqual([90, 52]);
    expect(rows.get(90)).toEqual({ name: "UNN 11KV", bandA: true, reading: [14, 11, 14, 24, 20.57] });
    expect(rows.get(52)!.bandA).toBe(false);
  });
  it("turns anything that is not a possible figure into null", () => {
    expect(parseReply("7|A B|A|?|25|-3|12h|14", 1, 15, 4).get(7)!.reading).toEqual([null, null, null, null, null]);
  });

  it("ignores the model's thinking, and keeps a first row written on the closing tag's line", () => {
    const rows = parseReply("<thought>draft:\n1|A|A|9|9|9|9|9.00\n2 is correct</thought>1|A|A|24|24|23|24|23.29\n2|B|A|24|24|21|24|23.14", 1, 15, 4);
    expect([...rows].map(([sn, r]) => [sn, ...r.reading])).toEqual([[1, 24, 24, 23, 24, 23.29], [2, 24, 24, 21, 24, 23.14]]);
    expect(parseReply("<thought>cut off early\n1|A|A|9|9|9|9|9.00", 1, 15, 4).size).toBe(0);
  });
});

it("needs all three settings before it will call a model", () => {
  expect(visionConfig({ VISION_BASE_URL: "https://x.test/v1/", VISION_MODEL: "m" }, "c")).toBeNull();
  expect(visionConfig({ VISION_BASE_URL: "https://x.test/v1/", VISION_MODEL: "m", VISION_API_KEY: "k" }, "c")!.baseUrl).toBe("https://x.test/v1");
});

describe("the whole path with a pretend model", () => {
  const answers = key.map((r) => [r[0], r[1], r[2] || "-", ...r.slice(3)]);
  answers[22][3] = "17"; // row 23, day 1: printed 11, and OCR is unsure here
  answers[89][4] = "17"; // row 90, day 2: printed 11, and OCR read it
  answers[2][7] = "12.92"; // row 3: printed 12.29
  answers.splice(133, 1); // row 134 missing from the reply
  let calls = 0, server: http.Server, cfg: VisionConfig;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = ""; req.on("data", (d) => (body += d)).on("end", () => {
        calls++;
        if (calls === 1) return res.writeHead(429).end("slow down");
        const sent = JSON.parse(body), ok = req.headers.authorization === "Bearer k" && sent.messages[0].content[1].image_url.url.startsWith("data:image/jpeg;base64,");
        const strip = calls - 2;
        res.writeHead(ok ? 200 : 400).end(JSON.stringify({ choices: [{ message: { content: answers.filter((a) => Math.floor((Number(a[0]) - 1) / 15) === strip).map((a) => a.join("|")).join("\n") } }] }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    cfg = { baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, model: "pretend/model:free", key: "k", retryMs: 1, cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-")) };
  });
  afterAll(() => { server.close(); });

  it("retries, reads, settles, and counts every planted mistake", async () => {
    const grid = await findGrid(picture), strips = await makeStrips(picture, grid);
    const model = await readWithVision(strips, 4, "abc", cfg);
    expect(calls).toBe(10); // nine strips and one retry
    await readWithVision(strips, 4, "abc", cfg);
    expect(calls).toBe(10); // the second run came from disk

    const { rows, nameNotes } = buildRows(grid, feeders, model, ocr, 21), s = score(rows, keyCsv);
    expect(nameNotes).toEqual([]);
    expect(s.modelRight).toBe(675 - 3 - 5);
    expect(rows[89].days[1]).toMatchObject({ value: null, how: "held", model: 17, ocr: 11 });
    expect(rows[2].avg).toMatchObject({ value: null, how: "held" });
    expect(rows[133].days.every((d) => d.value === null)).toBe(true);
    // Known gap: when OCR is unsure, nothing here can catch a wrong day figure from the model.
    expect(s.wrong).toEqual(["row 23 MGBEMENA 11KV, column 1: key 11, table 17 (model only)"]);
  });
  it("refuses to line rows up with a feeder list of a different length", async () => {
    const grid = await findGrid(picture);
    expect(() => buildRows(grid, feeders.slice(1), null, ocr, 21)).toThrow("135 rows but data/feeders.csv has 134");
  });
});

describe("a connection that drops", () => {
  const strip = { firstRow: 1, lastRow: 1, jpeg: Buffer.from("x") } as Strip;
  const dropping = async (drops: number) => {
    let calls = 0;
    const server = http.createServer((req, res) => { calls++; if (calls <= drops) return void req.socket.destroy(); res.end(JSON.stringify({ choices: [{ message: { content: "1|TEST 11KV|A|9|9|9|9|9.00" } }] })); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const cfg = { baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, model: "m", key: "do-not-print-me", retryMs: 1, cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), "feederproof-")) };
    return { cfg, calls: () => calls, close: () => { server.closeAllConnections(); server.close(); } };
  };
  it("is tried again, like a busy answer", async () => {
    const s = await dropping(2);
    expect((await readWithVision([strip], 4, "abc", s.cfg)).get(1)?.reading).toEqual([9, 9, 9, 9, 9]);
    expect(s.calls()).toBe(3);
    s.close();
  });
  it("is reported after four tries, without the key", async () => {
    const s = await dropping(99), error = await readWithVision([strip], 4, "abc", s.cfg).catch((e: Error) => e) as Error;
    expect(error.message).toMatch(/^Could not reach 127\.0\.0\.1: connection lost \(\w+\)$/);
    expect(s.calls()).toBe(4);
    s.close();
  });
});
