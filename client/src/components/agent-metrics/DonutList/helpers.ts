import type { ReactNode } from "react";
import type { DonutSegment } from "@devdigest/ui";
import { ITEM_COLORS, OTHER_COLOR } from "./constants";

export interface DonutItem {
  key: string;
  label: string;
  /** Size of the segment; null = unknown, shown as "—" and without a segment. */
  value: number | null;
  /** The value as shown in the list, e.g. a <CostValue>. */
  display: ReactNode;
}

/** Items get the colours in their order; the ones after the last colour share a grey. */
export function colorOf(index: number): string {
  return ITEM_COLORS[index] ?? OTHER_COLOR;
}

export function toSegments(items: DonutItem[]): DonutSegment[] {
  return items.flatMap((item, i) =>
    item.value !== null && item.value > 0 ? [{ label: item.label, value: item.value, color: colorOf(i) }] : [],
  );
}
