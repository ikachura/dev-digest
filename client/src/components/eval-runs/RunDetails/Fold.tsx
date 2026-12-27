import React from "react";
import { s } from "./styles";

/** Long content behind its title, closed at first. */
export function Fold({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <details style={s.fold}>
      <summary style={s.foldTitle}>{title}</summary>
      {children}
    </details>
  );
}
