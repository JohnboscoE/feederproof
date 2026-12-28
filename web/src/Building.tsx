import type { HistoryDay } from "../../src/history.ts";
import { day } from "./text.ts";

/** One day as a building of 24 windows, six floors of four. Five full floors make the promised 20 hours. */
export function Building({ d }: { d: HistoryDay }) {
  const windows = Array.from({ length: 24 }, (_, i) => { const hour = (5 - Math.floor(i / 4)) * 4 + (i % 4); return { hour, look: d.value === null ? "unknown" : hour < d.value ? "lit" : hour < 20 ? "missing" : "spare" }; });
  return (
    <li className="day">
      <div className="building" aria-hidden="true">{windows.map((w) => <i key={w.hour} className={w.look} style={{ animationDelay: `${w.hour * 22}ms` }} />)}</div>
      <strong className={d.value === null ? "no-figure" : undefined}>{d.value === null ? "Unknown" : <>{d.value}<small> {d.value === 1 ? "hour" : "hours"}</small></>}</strong>
      <time dateTime={d.date}>{day(d.date, { weekday: "short", day: "numeric", month: "short" })}</time>
    </li>
  );
}
