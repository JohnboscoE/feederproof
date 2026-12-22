export type Colour = "green" | "yellow" | "red";

/** How a figure was settled. Only "held" has no value. */
export type How = "both agree" | "model only" | "ocr only" | "held";
export type Cell = { value: number | null; how: How; model: number | null; ocr: number | null; why?: string };

export type FeederRow = { sn: number; name: string; subco: string; bandA: boolean; colour: Colour; days: Cell[]; avg: Cell };

export type Table = {
  company: "EEDC";
  picture: string;
  sha256: string;
  readBy: string;
  /** One ISO date per day column, oldest first. */
  dates: string[];
  rows: FeederRow[];
};

/** Raw figures from one reader for one row: the day columns, then the average. null = could not read. */
export type Reading = (number | null)[];
