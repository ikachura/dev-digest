/* SkillFields — name / description / type inputs, shared by the editor's
   Config tab and the import preview. Controlled; validation comes from the parent. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, SelectInput, TextInput } from "@devdigest/ui";
// Runtime value: import the contract file directly (the barrel uses `.js` specifiers).
import { SkillType } from "@devdigest/shared/contracts/knowledge";
import type { SkillMeta } from "./types";
import { s } from "./styles";

export function SkillFields({
  value,
  onChange,
  nameError,
}: {
  value: SkillMeta;
  onChange: (patch: Partial<SkillMeta>) => void;
  /** Shown in place of the name hint (slug format, name taken…). */
  nameError?: string | null;
}) {
  const t = useTranslations("skills");
  const typeOptions = SkillType.options.map((v) => ({ value: v, label: t(`types.${v}`) }));
  return (
    <>
      <FormField
        label={t("config.name")}
        required
        hint={nameError ? <span role="alert" style={s.error}>{nameError}</span> : t("config.nameHint")}
      >
        <TextInput
          mono
          value={value.name}
          onChange={(name) => onChange({ name })}
          placeholder={t("config.namePlaceholder")}
          aria-label={t("config.name")}
          aria-invalid={nameError ? true : undefined}
        />
      </FormField>
      <FormField label={t("config.description")} required hint={t("config.descriptionHint")}>
        <TextInput
          value={value.description}
          onChange={(description) => onChange({ description })}
          placeholder={t("config.descriptionPlaceholder")}
          aria-label={t("config.description")}
        />
      </FormField>
      <FormField label={t("config.type")}>
        <SelectInput
          mono={false}
          value={value.type}
          onChange={(v) => onChange({ type: v as SkillType })}
          options={typeOptions}
        />
      </FormField>
    </>
  );
}
