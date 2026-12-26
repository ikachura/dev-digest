import type { Severity } from '@devdigest/shared';

/** From the most to the least severe. */
export const SEVERITY_ORDER: readonly Severity[] = ['CRITICAL', 'WARNING', 'SUGGESTION'];

/** Shared words / words of the shorter title from which two titles are similar (AC-24). */
export const MIN_TITLE_SIMILARITY = 0.3;

/** Words that say nothing about the problem; `s` and `t` are left from "it's" and "don't". */
export const COMMON_WORDS: ReadonlySet<string> = new Set(
  (
    'a an the this that these those it its s t ' +
    'and or but if when while then than so ' +
    'of to in on at by for from with into via as ' +
    'is are was were be been being has have had do does did ' +
    'can could may might must should will would not no'
  ).split(' '),
);

/** An estimate is the average of this many latest runs (AC-6). */
export const ESTIMATE_RUNS = 5;
