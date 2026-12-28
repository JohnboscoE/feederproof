import fs from "node:fs";
import { expect, it } from "vitest";
import { parsePlaces } from "../src/places.ts";
import { parseFeeders } from "../src/table.ts";

const places = parsePlaces(fs.readFileSync("data/areas.csv", "utf8")), feeders = parseFeeders(fs.readFileSync("data/feeders.csv", "utf8"));

it("has the areas of every feeder in the list, and no other", () => {
  expect([...places.keys()]).toEqual(feeders.map((f) => f.name));
  for (const [name, p] of places) expect([name, p.district, p.town, p.areas].every(Boolean), name).toBe(true);
});
it("has the areas printed in EEDC's picture", () => {
  expect(places.get("INDUSTRIAL AWKA 11KV")).toEqual({ district: "Awka", town: "Awka", areas: "Nkwelle, Amachalla, Umuzocha" });
  expect(places.get("BRIDGE HEAD 11KV")).toEqual({ district: "Ogbaru", town: "Onitsha", areas: "Orange Drugs, Ogbo Abada" });
});
