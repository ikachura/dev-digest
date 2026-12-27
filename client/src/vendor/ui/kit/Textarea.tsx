import React from "react";

/** REAL controlled textarea. */
export function Textarea({
  value,
  onChange,
  placeholder,
  rows = 5,
  mono,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: {
  value: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  /** FormField's <label> is not linked to its control, so name the field here. */
  "aria-label"?: string;
  /** Ids of the texts that describe the field, for example its error. */
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  return (
    <textarea
      className={mono ? "mono" : undefined}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(e) => onChange?.(e.target.value)}
      style={{
        width: "100%",
        resize: "vertical",
        padding: "10px 12px",
        borderRadius: 7,
        border: "1px solid var(--border-strong)",
        background: "var(--bg-elevated)",
        color: "var(--text-primary)",
        fontSize: 14,
        lineHeight: 1.55,
        outline: "none",
      }}
    />
  );
}
