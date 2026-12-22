import sharp from "sharp";
import type { Grid } from "./grid.ts";

export type Strip = { firstRow: number; lastRow: number; jpeg: Buffer };

/** Cuts the table into short, enlarged pictures holding only the columns we need: band, number, name, days, average. */
export async function makeStrips(path: string, grid: Grid, rowsPerStrip = 15, zoom = 3): Promise<Strip[]> {
  const nameWidth = grid.name[1] - grid.name[0];
  const left = Math.max(0, grid.name[0] - Math.round(nameWidth * 0.54)); // the band and number columns sit left of the name
  const leftWidth = grid.name[1] - left + 1, right = grid.days[0][0], rightWidth = grid.avg[1] - right + 1;
  const strips: Strip[] = [];
  for (let i = 0; i < grid.rows.length; i += rowsPerStrip) {
    const part = grid.rows.slice(i, i + rowsPerStrip), top = part[0].span[0], height = part[part.length - 1].span[1] - top + 1;
    const cut = (x: number, width: number) => sharp(path).extract({ left: x, top, width, height }).resize({ width: width * zoom, kernel: "lanczos3" }).png().toBuffer();
    const [a, b] = await Promise.all([cut(left, leftWidth), cut(right, rightWidth)]);
    const jpeg = await sharp({ create: { width: (leftWidth + rightWidth) * zoom, height: height * zoom, channels: 3, background: "white" } })
      .composite([{ input: a, left: 0, top: 0 }, { input: b, left: leftWidth * zoom, top: 0 }]).jpeg({ quality: 92 }).toBuffer();
    strips.push({ firstRow: i + 1, lastRow: i + part.length, jpeg });
  }
  return strips;
}
