import fs from "node:fs";
import { expect, it } from "vitest";
import { describeFeeder } from "../src/feeder.ts";
import { datesUpTo } from "../src/table.ts";
import type { Table } from "../src/types.ts";

const table = JSON.parse(fs.readFileSync("fixtures/eedc-2026-12-22.ocr.json", "utf8")) as Table;
const show = (name: string) => describeFeeder(table.rows.find((r) => r.name === name)!, table);

it("a good average does not hide a run of short days", () => {
  const text = show("UNN 11KV");
  expect(text).toContain("18 Dec 14h, 19 Dec 11h, 20 Dec 14h, 21 Dec 24h");
  expect(text).toContain("Average for 1 to 21 Dec: 20.57h");
  expect(text).toContain("these 4 days: 3. The company must publish an explanation.");
  expect(text).toContain("own regulator");
});
it("a feeder not marked Band A gets no Band A rule", () => {
  expect(show("NEW FUTO 33KV")).toContain("not applied here");
});
it("never says the customer was cheated or is owed money", () => {
  for (const r of table.rows) expect(describeFeeder(r, table)).not.toMatch(/owed|owe |cheat|refund/i);
});
it("a held figure shows as unknown", () => {
  const row = structuredClone(table.rows[89]); row.days[0].value = null;
  expect(describeFeeder(row, table)).toContain("18 Dec unknown");
});
it("dates cross a month end, and a bad date is refused", () => {
  expect(datesUpTo("2027-01-02", 4)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  expect(() => datesUpTo("21/12/2026", 4)).toThrow("is not a date");
});
