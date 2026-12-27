import type { EvalRunRecord } from "@devdigest/shared";
import { formatUsd } from "@/lib/format";

/** "83.3%"; null = no value, "—". */
export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

const signOf = (value: number) => (value > 0 ? "+" : value < 0 ? "−" : "");

/** A change of a metric in percentage points: "+5.0", "−16.7", "0.0". */
export function formatPoints(delta: number): string {
  const points = Math.round(delta * 1000) / 10;
  return `${signOf(points)}${Math.abs(points).toFixed(1)}`;
}

/** A change of a cost: "+$0.0120", "~−$0.0031". */
export function formatCostChange(delta: number, estimated: boolean): string {
  return `${estimated ? "~" : ""}${signOf(delta)}${formatUsd(Math.abs(delta))}`;
}

/** "src/a.ts:10-12"; one number for one line. */
export function formatPlace({ file, start_line, end_line }: { file: string; start_line: number; end_line: number }) {
  return `${file}:${start_line === end_line ? start_line : `${start_line}-${end_line}`}`;
}

/** The numbers of a `partial` run are shown, but marked. */
export const isIncomplete = (run: Pick<EvalRunRecord, "status">) => run.status === "partial";
