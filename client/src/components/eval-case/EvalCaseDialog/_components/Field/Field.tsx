import React from "react";
import { s } from "../../styles";

/** A label around its control: the controls of @devdigest/ui take no id for `htmlFor`. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={s.field}>
      <span style={s.fieldLabel}>{label}</span>
      {children}
    </label>
  );
}
