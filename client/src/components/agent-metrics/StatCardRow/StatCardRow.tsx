import React from "react";

/* Four cards in one row from 660px of the row's own width, two columns below that,
   never 3 + 1: under 660px the third value is huge, so a column is half the row. */
const ROW: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(max(150px, min(50% - 8px, (660px - 100%) * 9999)), 1fr))",
  gap: 14,
};

/** The row of the four StatCards of a view. */
export function StatCardRow({ children }: { children: React.ReactNode }) {
  return <div style={ROW}>{children}</div>;
}
