/* CaseInputTabs — what the case sends to the model: the diff, and the PR title and
   description. Its problems stay visible on both tabs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs, Textarea, TextInput } from "@devdigest/ui";
import { s } from "../../styles";
import type { CaseValues } from "../../types";
import { Field } from "../Field";

interface CaseInputTabsProps {
  values: Pick<CaseValues, "diff" | "title" | "description">;
  /** The finding's file has no stored diff (AC-7). */
  diffMissing: boolean;
  problems: string[];
  onChange: (patch: Partial<CaseValues>) => void;
}

export function CaseInputTabs({ values, diffMissing, problems, onChange }: CaseInputTabsProps) {
  const t = useTranslations("evalCase.input");
  const [tab, setTab] = React.useState<"diff" | "meta">("diff");
  const missingId = React.useId();
  const problemsId = React.useId();
  const hasProblems = problems.length > 0;
  const describedBy = [diffMissing && missingId, hasProblems && problemsId].filter(Boolean).join(" ");

  return (
    <section aria-label={t("label")}>
      <h3 style={s.sectionTitle}>{t("label")}</h3>
      <div role="group" aria-label={t("label")} style={s.tabs}>
        <Tabs
          pad="0"
          value={tab}
          onChange={(key) => setTab(key === "meta" ? "meta" : "diff")}
          tabs={[
            { key: "diff", label: t("diff") },
            { key: "meta", label: t("meta") },
          ]}
        />
      </div>
      {tab === "diff" ? (
        <>
          {diffMissing && (
            <p id={missingId} style={s.problem}>
              {t("diffMissing")}
            </p>
          )}
          <Textarea
            mono
            rows={12}
            aria-label={t("diff")}
            aria-invalid={hasProblems || undefined}
            aria-describedby={describedBy || undefined}
            placeholder={t("diffPlaceholder")}
            value={values.diff}
            onChange={(diff) => onChange({ diff })}
          />
        </>
      ) : (
        <div style={s.stack}>
          <Field label={t("title")}>
            <TextInput value={values.title} onChange={(title) => onChange({ title })} />
          </Field>
          <Field label={t("description")}>
            <Textarea rows={6} value={values.description} onChange={(description) => onChange({ description })} />
          </Field>
        </div>
      )}
      <div id={problemsId}>
        {problems.map((text) => (
          <p key={text} style={s.problem}>
            {text}
          </p>
        ))}
      </div>
    </section>
  );
}
