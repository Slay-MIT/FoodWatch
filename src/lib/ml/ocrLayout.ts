export type OcrLine = { text: string; x: number; y: number; width: number; height: number };

/**
 * Vision returns separate boxes for table cells ("Protein", "13.0g", "3.9g").
 * Rebuild visual rows: boxes whose vertical centers are within half a line height
 * of each other form one row, read left to right. Coordinates are 0...1, origin top left.
 */
export function linesToText(lines: OcrLine[]): string {
  const boxes = lines
    .filter((l) => l.text.trim())
    .map((l) => ({ ...l, cy: l.y + l.height / 2 }))
    .sort((a, b) => a.cy - b.cy);
  const rows: (typeof boxes)[] = [];
  for (const b of boxes) {
    const row = rows[rows.length - 1];
    if (row) {
      const avgCy = row.reduce((s, r) => s + r.cy, 0) / row.length;
      const avgH = row.reduce((s, r) => s + r.height, 0) / row.length;
      if (Math.abs(b.cy - avgCy) <= Math.max(avgH, b.height) * 0.5) {
        row.push(b);
        continue;
      }
    }
    rows.push([b]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x).map((b) => b.text.trim()).join(' ')).join('\n');
}
