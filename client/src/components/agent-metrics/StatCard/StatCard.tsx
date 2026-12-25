import React from "react";
import { s } from "./styles";

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  /** Details below the value. */
  children?: React.ReactNode;
}

/** One summary card. Put several into a wrapping flex row; they share its width. */
export function StatCard({ label, value, children }: StatCardProps) {
  return (
    <div role="group" aria-label={label} style={s.card}>
      <div style={s.label}>{label}</div>
      <div className="tnum" style={s.value}>
        {value}
      </div>
      {children && <div style={s.details}>{children}</div>}
    </div>
  );
}
