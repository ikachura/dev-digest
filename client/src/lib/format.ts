/** Shared display formatters. */

/**
 * USD amount for run/PR cost badges — ONE format everywhere (timeline, PR
 * list, trace) so decimals line up in columns:
 *   < $1 → 4 decimals ($0.0041, $0.0140, $0.0000 for a free model)
 *   ≥ $1 → 2 decimals ($1.27)
 *   > 0 but < $0.0001 → "<$0.0001" (a real run cost $0.0000498 — must not read as free)
 *   null/undefined → "—" (unknown)
 * `estimated` (tokens × list price, not the billed amount) only prefixes "~";
 * the digits follow the same rules: ~$0.0041.
 */
export function formatUsd(
  value: number | null | undefined,
  opts?: { estimated?: boolean | null },
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const approx = opts?.estimated ? "~" : "";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.0001) return `${approx}<$0.0001`;
  return `${approx}$${value.toFixed(abs < 1 ? 4 : 2)}`;
}

/** Run duration: "8.2s" · "1m 5s" · "1h 2m"; null → "—" (unknown). */
export function formatDuration(ms: number | null): string {
  if (ms == null) return "—";
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** "src/a.ts:10-12"; one number for one line. */
export function formatPlace(at: { file: string; start_line: number; end_line: number }): string {
  return `${at.file}:${at.start_line === at.end_line ? at.start_line : `${at.start_line}-${at.end_line}`}`;
}

/** Calendar-day bucket of a timestamp relative to `now`, in the viewer's local time zone. */
export type DayBucket =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "daysAgo"; days: number } // 2–6 calendar days back
  | { kind: "thisYear" } // ≥ 7 days back, same calendar year → "Nov 22"
  | { kind: "olderYear" }; // another calendar year → "Nov 22, 2025"

/**
 * Buckets by CALENDAR days, not 24h spans: 23:50 yesterday is "yesterday" at 00:10
 * today. A timestamp slightly in the future (clock skew) counts as today.
 */
export function dayBucket(date: Date, now: Date = new Date()): DayBucket {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Math.round absorbs the 23h/25h days around DST switches.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days <= 0) return { kind: "today" };
  if (days === 1) return { kind: "yesterday" };
  if (days < 7) return { kind: "daysAgo", days };
  return date.getFullYear() === now.getFullYear() ? { kind: "thisYear" } : { kind: "olderYear" };
}
