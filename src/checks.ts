import type { Cell, Colour } from "./types.ts";

/** Days are published as whole hours, so an average over N days must be a whole number divided by N. */
export function averageFits(avg: number, daysInAverage: number): boolean {
  return avg >= 0 && avg <= 24 && Math.abs(Math.round(avg * daysInAverage) / daysInAverage - avg) < 0.00501;
}

/** EEDC colours the average: green from 20 hours, yellow from 18, red below. */
export function expectedColour(avg: number): Colour {
  return avg >= 20 ? "green" : avg >= 18 ? "yellow" : "red";
}

/** The month's total minus the visible days must be possible for the days we cannot see. */
export function hiddenDaysPossible(avg: number, visible: number[], daysInAverage: number): boolean {
  const hidden = Math.round(avg * daysInAverage) - visible.reduce((a, b) => a + b, 0);
  return hidden >= 0 && hidden <= (daysInAverage - visible.length) * 24;
}

/** Settles one figure from two independent readings. */
export function settle(model: number | null, ocr: number | null, modelRan: boolean): Cell {
  if (!modelRan) return ocr === null ? { value: null, how: "held", model, ocr, why: "OCR could not read it" } : { value: ocr, how: "ocr only", model, ocr };
  if (model === null) return { value: null, how: "held", model, ocr, why: "the model gave no figure" };
  if (ocr === null) return { value: model, how: "model only", model, ocr };
  if (model === ocr) return { value: model, how: "both agree", model, ocr };
  return { value: null, how: "held", model, ocr, why: `the model read ${model}, OCR read ${ocr}` };
}

/** Holds back an average that fails any of the three checks above. */
export function checkRow(days: Cell[], avg: Cell, colour: Colour, daysInAverage: number): Cell {
  if (avg.value === null) return avg;
  const hold = (why: string): Cell => ({ ...avg, value: null, how: "held", why });
  if (!averageFits(avg.value, daysInAverage)) return hold(`${avg.value} is not a whole number of hours over ${daysInAverage} days`);
  if (expectedColour(avg.value) !== colour) return hold(`${avg.value} does not match the ${colour} cell`);
  const visible = days.map((d) => d.value);
  if (visible.every((v): v is number => v !== null) && !hiddenDaysPossible(avg.value, visible, daysInAverage)) return hold("the visible days do not fit this average");
  return avg;
}

export function isWholeHours(h: number): boolean {
  return Number.isInteger(h) && h >= 0 && h <= 24;
}
