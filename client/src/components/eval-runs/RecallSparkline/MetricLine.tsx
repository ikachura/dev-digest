import React from "react";
import { Sparkline } from "@devdigest/ui";
import { shared } from "../styles";

const ROOT: React.CSSProperties = { position: "relative" };
const MIN_POINTS = 2; // one point makes no line, and Sparkline divides by zero for it

/** A small line with the same values as text for screen readers. */
export function MetricLine({ values, label }: { values: number[]; label: string }) {
  if (values.length < MIN_POINTS) return null;
  return (
    <div style={ROOT}>
      <div aria-hidden>
        <Sparkline data={values} w={96} h={24} />
      </div>
      <span style={shared.srOnly}>{label}</span>
    </div>
  );
}
