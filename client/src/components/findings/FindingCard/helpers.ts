import type { FindingRecord } from "@devdigest/shared";

/** Format a line range ("11" when single-line, else "11-15"); the model may swap the ends. */
export function lineLabel(f: Pick<FindingRecord, "start_line" | "end_line">): string {
  const [start, end] = [Math.min(f.start_line, f.end_line), Math.max(f.start_line, f.end_line)];
  return start === end ? `${start}` : `${start}-${end}`;
}
