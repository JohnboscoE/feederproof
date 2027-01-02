import type { HistoryDay } from "../../src/history.ts";
import type { Place } from "../../src/places.ts";
import type { DayCheck } from "../../src/rules.ts";

export type Summary = { name: string; subco: string; bandA: boolean; hours: (number | null)[]; currentRun: number; average: number | null; place: Place | null };
export type Detail = {
  name: string; subco: string; bandA: boolean; place: Place | null; days: HistoryDay[]; average: { value: number; throughDay: string } | null;
  run: DayCheck; runMayBeLonger: boolean; ownRegulator: boolean; dayRule: string | null; averageRule: string | null;
  forecast: { target: string; chance: number; askedAt: string } | null; complaint: string | null;
};

export const day = (iso: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
/** How old EEDC's table was when its page was last checked. Null while it is at most two days old. */
export function notUpdated(checked: { on: string; updated: string | null } | null | undefined): string | null {
  if (!checked?.updated) return null;
  const late = (Date.parse(checked.on) - Date.parse(checked.updated)) / 86_400_000, full: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
  return late > 2 ? `EEDC's page said this table was last updated on ${day(checked.updated, full)}. When we checked on ${day(checked.on, full)}, ${late} days later, there was no newer one.` : null;
}
const count = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The one sentence a customer came for. It never says more than the published figures do. */
export function verdict(f: Pick<Detail, "days" | "run" | "runMayBeLonger">): string {
  const known = f.days.filter((d) => d.value !== null).length, { currentRun, longestRun, shortDays } = f.run;
  if (!known) return "No figure could be read for this feeder yet";
  if (!shortDays) return `No day under 20 hours in the ${count(known)} we could read`;
  if (currentRun > 1) return `${f.runMayBeLonger ? "At least " : ""}${count(currentRun)} in a row under 20 hours`;
  if (longestRun > 1) return `${count(longestRun)} in a row under 20 hours`;
  return `${shortDays} of ${count(known)} under 20 hours`;
}

/** What NERC's April 2025 order for EEDC says about the longest run in these figures. */
export function ruleText(f: Pick<Detail, "run">): string {
  const run = f.run.longestRun, order = "NERC's April 2025 order for EEDC";
  if (run >= 7) return `After seven short days in a row, ${order} calls for a downgrade from Band A.`;
  if (run >= 2) return `After two short days in a row, ${order} says the company must publish an explanation.`;
  return `${order} acts on two or more short days in a row. These figures show no such run.`;
}

/** The feeder shown first: one whose average looks fine although its days do not. */
export function firstToShow(feeders: Summary[]): string | null {
  const short = (f: Summary) => f.hours.filter((h) => h !== null && h < 20).length;
  const hidden = feeders.filter((f) => f.bandA && f.subco !== "MAINPOWER" && (f.average ?? 0) >= 20).sort((a, b) => short(b) - short(a));
  return (hidden[0] ?? feeders[0])?.name ?? null;
}

/** Band A feeders short on every day shown. An unknown day is never counted as short, so the count may be too low, and then it says so. */
export function alwaysShort(all: Summary[]): { feeders: Summary[]; text: string } {
  const bandA = all.filter((f) => f.bandA), feeders = bandA.filter((f) => f.hours.every((h) => h !== null && h < 20));
  const maybe = bandA.some((f) => f.hours.includes(null) && f.hours.every((h) => h === null || h < 20)), one = feeders.length === 1;
  return { feeders, text: `${maybe ? "At least " : ""}${feeders.length} Band A ${one ? "feeder was" : "feeders were"} under 20 hours on all of the last ${feeders[0]?.hours.length ?? 0} days` };
}

const plain = (s: string) => s.toUpperCase().replace(/\./g, "");

/** Every word typed must appear in the feeder's name, areas, town or district. Matches in the name come first. */
export function search(feeders: Summary[], typed: string): Summary[] {
  const words = plain(typed).split(/\s+/).filter(Boolean), has = (text: string) => words.every((w) => plain(text).includes(w));
  if (!words.length) return [];
  const found = feeders.filter((f) => has([f.name, f.place?.areas, f.place?.town, f.place?.district].join(" ")));
  return [...found.filter((f) => has(f.name)), ...found.filter((f) => !has(f.name))];
}

/** "Nkwelle, Amachalla, Umuzocha, in Awka" */
export function serves(p: Place): string {
  return p.areas.toUpperCase().includes(p.town.toUpperCase()) ? p.areas : `${p.areas}, in ${p.town}`;
}
