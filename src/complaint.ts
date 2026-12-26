import type { FeederHistory } from "./history.ts";
import { PROMISED_HOURS, checkDays } from "./rules.ts";

export const EEDC_PAGE = "https://enugudisco.com/index.php/feeder-compliance/band-a-feeder-availability";
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A letter the customer can copy, change and send. The app never sends it. Null when there is nothing published to raise. */
export function draftComplaint(feeder: FeederHistory): string | null {
  const recent = feeder.days.slice(-14), short = recent.filter((d) => d.value !== null && d.value < PROMISED_HOURS);
  if (!feeder.bandA || !short.length) return null;
  const run = checkDays(recent.map((d) => d.value)).longestRun, national = feeder.subco !== "MAINPOWER";
  const prints = [...new Set(short.flatMap((d) => d.seen.filter((s) => s.value === d.value).map((s) => s.sha256)))];
  const rule = !national || run < 2 ? "" : `NERC's April 2025 order for EEDC calls for a published explanation after two short days in a row${run >= 7 ? ", and for a downgrade after seven" : ""}.`;
  return [
    `Subject: Hours of supply on the ${feeder.name} feeder`,
    `I am a customer on the ${feeder.name} feeder, which EEDC lists as Band A. Band A is the band for at least ${PROMISED_HOURS} hours of supply a day.`,
    `EEDC's own availability table shows fewer than ${PROMISED_HOURS} hours on ${short.length === 1 ? "this day" : "these days"}:\n${short.map((d) => `- ${longDate(d.date)}: ${d.value} ${d.value === 1 ? "hour" : "hours"}`).join("\n")}`,
    ...(rule ? [rule] : []),
    "Please tell me the reason for these hours, and what is being done to bring the feeder back to 20 hours a day.",
    `Source: ${EEDC_PAGE}\n${prints.map((p) => `Picture fingerprint (SHA-256): ${p}`).join("\n")}`,
    "Name:\nAccount or meter number:\nPhone:",
  ].join("\n\n") + "\n";
}
