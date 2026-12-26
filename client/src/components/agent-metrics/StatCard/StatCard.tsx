import React from "react";
import { s } from "./styles";

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  /** Details below the value. */
  children?: React.ReactNode;
  /** Id of a text outside the card that explains it. */
  describedBy?: string;
}

/** One summary card. Put the cards of a view into a StatCardRow. */
export function StatCard({ label, value, children, describedBy }: StatCardProps) {
  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} style={s.card}>
      <div style={s.label}>{label}</div>
      <div className="tnum" style={s.value}>
        {value}
      </div>
      {children && <div style={s.details}>{children}</div>}
    </div>
  );
}
