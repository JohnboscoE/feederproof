import { AVERAGE_TEXT, DAY_TEXT, checkAverage, checkDays } from "./rules.ts";
import type { FeederRow, Table } from "./types.ts";

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** What a customer sees for one feeder. States only what EEDC published. */
export function describeFeeder(row: FeederRow, table: Table): string {
  const last = table.dates[table.dates.length - 1], days = row.days.map((d) => d.value), run = checkDays(days);
  const out = [
    `${row.name} (${row.bandA ? "Band A" : "not marked Band A"}, ${row.subco})`,
    `EEDC published: ${row.days.map((d, i) => `${shortDate(table.dates[i])} ${d.value === null ? "unknown" : `${d.value}h`}`).join(", ")}`,
    `Average for 1 to ${shortDate(last)}: ${row.avg.value === null ? "unknown" : `${row.avg.value.toFixed(2)}h`}`,
  ];
  if (!row.bandA) return [...out, "The 20-hour rule is for Band A feeders, so it is not applied here."].join("\n");
  out.push(`Longest run under 20 hours in these ${days.length} days: ${run.longestRun}. ${DAY_TEXT[run.status]}.`);
  if (row.avg.value !== null) out.push(`${AVERAGE_TEXT[checkAverage(row.avg.value, last.slice(0, 7))]}.`);
  if (row.subco === "MAINPOWER") out.push("MainPower is in Enugu State, which has its own regulator, so these national rules may not apply.");
  return [...out, `Source: ${table.picture}, sha256 ${table.sha256.slice(0, 16)}`].join("\n");
}
