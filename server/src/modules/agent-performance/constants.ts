export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** 366 calendar days with a clock change in them can be up to one day longer (AC-5). */
export const MAX_PERIOD_MS = 367 * DAY_MS;

/** Statuses of a counted run; a run in progress is not counted. */
export const COUNTED_STATUSES = ['done', 'failed', 'cancelled'] as const;

export const RECENT_RUNS = 5;

/** Length of a chart interval: the first entry whose `upTo` holds the period (AC-28). */
export const INTERVAL_STEPS = [
  { upTo: 48 * HOUR_MS, step: 4 * HOUR_MS },
  { upTo: 14 * DAY_MS, step: DAY_MS },
  { upTo: Infinity, step: 7 * DAY_MS },
] as const;
