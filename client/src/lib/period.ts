/* period.ts — the period of the agent statistics: page address ⇄ choice → API query,
   and how the period of an answer is shown. Days are calendar days of the browser's
   time zone. */
import type { MetricsPeriod } from "@devdigest/shared";

/** `from` / `to` are the first and the last day, as YYYY-MM-DD. */
export type PeriodChoice =
  | { kind: "1d" }
  | { kind: "30d" }
  | { kind: "custom"; from: string; to: string };

/** Why a custom range is not allowed. */
export type RangeProblem = "empty" | "order" | "future" | "too_long";

export const DEFAULT_PERIOD: PeriodChoice = { kind: "30d" };
export const MAX_RANGE_DAYS = 366;

const DAY_MS = 86_400_000;
const LOCALE = "en";

/** Local midnight `offset` days after `day`; null when `day` is not a real date.
    Built from date parts, so days of 23 and 25 hours keep their real length. */
function startOfDay(day: string, offset = 0): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(y, m, d);
  if (date.getFullYear() !== y || date.getMonth() !== m || date.getDate() !== d) return null;
  return offset ? new Date(y, m, d + offset) : date;
}

/** The browser's calendar day of a moment, as YYYY-MM-DD. */
export function dayOf(date: Date): string {
  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The first rule that a custom range breaks, or null when it is allowed. */
export function checkRange(from: string, to: string, now: Date = new Date()): RangeProblem | null {
  if (!startOfDay(from) || !startOfDay(to)) return "empty";
  // Days of this format compare correctly as text.
  if (from > to) return "order";
  if (to > dayOf(now)) return "future";
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1; // both UTC midnights
  return days > MAX_RANGE_DAYS ? "too_long" : null;
}

/** The choice in the page address; anything missing or not allowed is 30 days. */
export function readPeriod(params: { get(name: string): string | null }, now: Date = new Date()): PeriodChoice {
  const kind = params.get("period");
  if (kind === "1d") return { kind };
  if (kind === "custom") {
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    if (!checkRange(from, to, now)) return { kind, from, to };
  }
  return DEFAULT_PERIOD;
}

/** The choice as address parameters, without a leading "?" or "&". */
export function periodSearch(choice: PeriodChoice): string {
  return choice.kind === "custom"
    ? `period=custom&from=${choice.from}&to=${choice.to}`
    : `period=${choice.kind}`;
}

/** The choice as the query of both statistics routes: a custom range goes from the
    start of its first day to the start of the day after its last one. */
export function periodQuery(choice: PeriodChoice): string {
  if (choice.kind !== "custom") return `period=${choice.kind}`;
  const from = startOfDay(choice.from);
  const to = startOfDay(choice.to, 1);
  if (!from || !to) throw new RangeError(`Invalid period: ${choice.from} to ${choice.to}`);
  return new URLSearchParams({ from: from.toISOString(), to: to.toISOString() }).toString();
}

/** The last minute that belongs to a period: an end at the start of a day is 23:59 of the day before. */
function lastMoment(end: string): Date {
  const date = new Date(end);
  const isDayStart = startOfDay(dayOf(date))?.getTime() === date.getTime();
  return isDayStart ? new Date(date.getTime() - 60_000) : date;
}

/** The first and the last calendar day of a period. */
export function daysOfPeriod(period: MetricsPeriod): { from: string; to: string } {
  return { from: dayOf(new Date(period.start)), to: dayOf(lastMoment(period.end)) };
}

/** "Dec 26, 2026, 2:27 PM" in the browser's time zone. */
export function formatMoment(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }).format(new Date(iso));
}

/** "Nov 26, 2026, 2:27 PM – Dec 26, 2026, 2:27 PM". */
export function formatPeriod(period: MetricsPeriod): string {
  return `${formatMoment(period.start)} – ${formatMoment(lastMoment(period.end).toISOString())}`;
}
