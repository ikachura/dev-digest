import React from "react";
import type { EvalMetric } from "@devdigest/shared";
import { LOOKS } from "./looks";

const R = 4;

/** The dot of one metric; its shape tells the metric without the colour. */
export function Marker({ metric, x, y }: { metric: EvalMetric; x: number; y: number }) {
  const { color, shape } = LOOKS[metric];
  // Colours go through `style`: light-dark() does not work in SVG attributes.
  const look: React.CSSProperties = { fill: color, stroke: "var(--bg-elevated)", strokeWidth: 1.5 };
  if (shape === "circle") return <circle cx={x} cy={y} r={R} style={look} />;
  if (shape === "square") return <rect x={x - R} y={y - R} width={2 * R} height={2 * R} style={look} />;
  return <path d={`M${x} ${y - R - 1}L${x + R + 1} ${y + R}L${x - R - 1} ${y + R}Z`} style={look} />;
}
