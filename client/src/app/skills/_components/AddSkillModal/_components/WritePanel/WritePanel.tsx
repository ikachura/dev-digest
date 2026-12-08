/* WritePanel — the "Manual" tab of the Add Skill modal: name / description /
   type and the markdown body typed by hand. Saving is the modal's footer button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, Textarea } from "@devdigest/ui";
import { SkillFields } from "../../../SkillFields";
import type { SkillInputDraft } from "../../types";

export function WritePanel({
  value,
  onChange,
  nameError,
}: {
  value: SkillInputDraft;
  onChange: (patch: Partial<SkillInputDraft>) => void;
  nameError: string | null;
}) {
  const t = useTranslations("skills");
  return (
    <div>
      <SkillFields value={value} onChange={onChange} nameError={nameError} />
      <FormField label={t("config.body")} required hint={t("add.bodyHint")}>
        <Textarea
          value={value.body}
          onChange={(body) => onChange({ body })}
          rows={12}
          mono
          aria-label={t("config.body")}
        />
      </FormField>
    </div>
  );
}
