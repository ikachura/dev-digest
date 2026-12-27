"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalComparison } from "@devdigest/shared";
import { lineDiff } from "@/lib/line-diff";
import { shared } from "../styles";
import { s } from "./styles";

const PREFIX = { same: " ", add: "+", del: "-" } as const;

/** Provider, model, strategy, system prompt line by line, and skills. */
export function ConfigChanges({ comparison }: { comparison: EvalComparison }) {
  const t = useTranslations("evalRuns.compare");
  const { left, right, changed_fields: fields, skill_changes: skills, only_skills_changed } = comparison;
  const same = fields.length === 0 && skills.length === 0;
  return (
    <section aria-label={t("configuration")}>
      <h3 style={shared.heading}>{t("configuration")}</h3>
      {same && <p style={s.text}>{t("sameConfiguration")}</p>}
      {only_skills_changed && (
        <p style={s.text}>
          <strong>{t("skillsChanged")}</strong>. {t("skillsChangedNote")}
        </p>
      )}
      {(["provider", "model", "strategy"] as const)
        .filter((field) => fields.includes(field))
        .map((field) => (
          <p key={field} style={s.text}>
            {t(`field.${field}`)}:{" "}
            <span className="mono">
              {left.config[field]} → {right.config[field]}
            </span>
          </p>
        ))}
      {fields.includes("system_prompt") && (
        <>
          <h4 style={s.label}>{t("field.system_prompt")}</h4>
          <PromptDiff before={left.config.system_prompt} after={right.config.system_prompt} />
        </>
      )}
      {skills.length > 0 && (
        <>
          <h4 style={s.label}>{t("skills")}</h4>
          <ul aria-label={t("skills")} style={s.list}>
            {skills.map(({ name, change }, i) => (
              <li key={i}>
                {name}: {t(`skillChange.${change}`)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function PromptDiff({ before, after }: { before: string; after: string }) {
  const t = useTranslations("evalRuns.compare");
  const lines = React.useMemo(() => lineDiff(before, after), [before, after]);
  return (
    <pre className="mono" tabIndex={0} aria-label={t("promptDiff")} style={shared.pre}>
      {lines.map((line, i) => (
        <span key={i} data-kind={line.kind} style={s.line(line.kind)}>
          {PREFIX[line.kind]} {line.text}
        </span>
      ))}
    </pre>
  );
}
