/* DonutList — a ring of the items with a known value next to a list of all items. */
import React from "react";
import { Donut } from "@devdigest/ui";
import { colorOf, toSegments, type DonutItem } from "./helpers";
import { s } from "./styles";

interface DonutListProps {
  /** Accessible name of the list. */
  label: string;
  items: DonutItem[];
}

export function DonutList({ label, items }: DonutListProps) {
  const segments = toSegments(items);
  return (
    <div style={s.root}>
      {segments.length > 0 && (
        // The list has the same values as text; `inert` takes the ring out of the tab order.
        <div aria-hidden inert style={s.ring}>
          <Donut segments={segments} size={120} legend={false} />
        </div>
      )}
      <ul aria-label={label} style={s.list}>
        {items.map((item, i) => (
          <li key={item.key} style={s.item}>
            <span aria-hidden style={s.swatch(item.value === null ? "transparent" : colorOf(i))} />
            <span style={s.label}>{item.label}</span>
            <span className="tnum" style={s.value}>
              {item.value === null ? "—" : item.display}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
