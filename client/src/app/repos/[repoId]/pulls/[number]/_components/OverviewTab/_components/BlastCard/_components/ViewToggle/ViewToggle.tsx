/* ViewToggle — "Tree | Graph" segmented control. Pure view, like DiffOrderToggle. */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { VIEW_MODES, type BlastViewMode } from "../../constants";
import { s } from "../../styles";

export function ViewToggle({ value, onChange }: { value: BlastViewMode; onChange: (next: BlastViewMode) => void }) {
  const t = useTranslations("blast.view");
  return (
    <div role="group" aria-label={t("label")} style={s.toggle}>
      {VIEW_MODES.map((mode) => (
        // `tertiary` is the Button kind that renders `active` (ghost ignores it).
        <Button
          key={mode}
          kind="tertiary"
          size="sm"
          active={value === mode}
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
        >
          {t(mode)}
        </Button>
      ))}
    </div>
  );
}
