import { parseCsv } from "./table.ts";

/** Where a feeder is and the areas it serves, as printed in EEDC's picture. */
export type Place = { district: string; town: string; areas: string };

export function parsePlaces(csv: string): Map<string, Place> {
  return new Map(parseCsv(csv).map(([, name, district, town, areas]) => [name, { district, town, areas }]));
}
