import type { EvalMetric, EvalTrendPoint } from "@devdigest/shared";

export const HEIGHT = 240;
export const PAD = { top: 26, right: 24, bottom: 28, left: 46 } as const;
/** The scale, as fractions. */
export const TICKS = [0, 0.25, 0.5, 0.75, 1] as const;

export interface Dot {
  index: number;
  x: number;
  y: number;
}

/** Runs stand at equal distances, oldest first; a single one is in the middle. */
export function xOf(index: number, count: number, width: number): number {
  const inner = width - PAD.left - PAD.right;
  return PAD.left + (count > 1 ? (index / (count - 1)) * inner : inner / 2);
}

export function yOf(value: number): number {
  return PAD.top + (1 - value) * (HEIGHT - PAD.top - PAD.bottom);
}

/** The connected parts of a metric's line: it stops at a missing value and at a break. */
export function linePartsOf(points: readonly EvalTrendPoint[], metric: EvalMetric, width: number): Dot[][] {
  const parts: Dot[][] = [];
  let open: Dot[] | null = null;
  points.forEach((point, index) => {
    const value = point[metric];
    if (value === null || point.break_before) open = null;
    if (value === null) return;
    const dot = { index, x: xOf(index, points.length, width), y: yOf(value) };
    if (open) open.push(dot);
    else parts.push((open = [dot]));
  });
  return parts;
}

export interface Break {
  /** The first point after the break. */
  index: number;
  /** "A", "B"… : the mark in the chart and in the text below it. */
  mark: string;
  x: number;
  why: "dataset" | "scoring";
}

const letters = (n: number): string => (n < 26 ? "" : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

export function breaksOf(points: readonly EvalTrendPoint[], width: number): Break[] {
  const at = (index: number) => xOf(index, points.length, width);
  return points
    .flatMap((point, index) => (index > 0 && point.break_before ? [{ index, why: point.break_before }] : []))
    .map(({ index, why }, n) => ({ index, why, mark: letters(n), x: (at(index - 1) + at(index)) / 2 }));
}
