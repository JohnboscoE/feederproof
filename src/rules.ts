/** Band A promises 20 hours a day. Everything here works on published figures only. */
export const PROMISED_HOURS = 20;

export type DayCheck = { longestRun: number; currentRun: number; shortDays: number; status: "ok" | "explanation" | "seven-day" };

/** Counts runs of days under 20 hours. An unknown day ends a run and is never counted as short. */
export function checkDays(days: (number | null)[]): DayCheck {
  let run = 0, longestRun = 0, shortDays = 0;
  for (const h of days) {
    if (h !== null && h < PROMISED_HOURS) { run++; shortDays++; } else run = 0;
    longestRun = Math.max(longestRun, run);
  }
  return { longestRun, currentRun: run, shortDays, status: longestRun >= 7 ? "seven-day" : longestRun >= 2 ? "explanation" : "ok" };
}

export type AverageCheck = "ok" | "compensation" | "special-compensation" | "under-18";

/** month is "YYYY-MM". February and March 2026 had their own directive (NERC/2026/002). */
export function checkAverage(avg: number, month: string): AverageCheck {
  if (avg >= PROMISED_HOURS) return "ok";
  if (avg >= 18) return "compensation";
  return month === "2026-02" || month === "2026-03" ? "special-compensation" : "under-18";
}

export const DAY_TEXT: Record<DayCheck["status"], string> = {
  ok: "No run of two or more short days in these figures",
  explanation: "The company must publish an explanation",
  "seven-day": "Seven-day streak reached; the order calls for a downgrade",
};

export const AVERAGE_TEXT: Record<AverageCheck, string> = {
  ok: "Average is 20 hours or more",
  compensation: "Compensation rules apply",
  "special-compensation": "Special compensation, no downgrade",
  "under-18": "Average is under 18 hours; the standing rule looks at the daily run",
};
