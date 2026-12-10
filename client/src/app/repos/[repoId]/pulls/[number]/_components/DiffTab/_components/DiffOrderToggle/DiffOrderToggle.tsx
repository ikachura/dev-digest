/* DiffOrderToggle — "Smart order | Original order" segmented control of the
   Files changed tab. Pure view: the choice lives in DiffTab (D12). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { DiffOrder } from "../../constants";

const OPTIONS: readonly DiffOrder[] = ["smart", "original"];

const groupStyle: React.CSSProperties = {
  display: "inline-flex",
  gap: 2,
  padding: 2,
  borderRadius: 8,
  border: "1px solid var(--border)",
};

export function DiffOrderToggle({ value, onChange }: { value: DiffOrder; onChange: (next: DiffOrder) => void }) {
  const t = useTranslations("prReview");
  return (
    <div role="group" aria-label={t("smartDiff.order.label")} style={groupStyle}>
      {OPTIONS.map((opt) => (
        <Button
          key={opt}
          // `tertiary` is the Button kind that renders `active` (ghost ignores it).
          kind="tertiary"
          size="sm"
          active={value === opt}
          aria-pressed={value === opt}
          onClick={() => onChange(opt)}
        >
          {t(`smartDiff.order.${opt}`)}
        </Button>
      ))}
    </div>
  );
}
