"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { BarRow, Card, SectionLabel } from "@devdigest/ui";
import type { AgentStats } from "@devdigest/shared";
import { s } from "./styles";

/** Share of the runs with a record that used each skill, in the order of the API. */
export function SkillsCard({ skills, runs }: { skills: AgentStats["skills"]; runs: number }) {
  const t = useTranslations("agents.stats.skills");
  return (
    <Card>
      <SectionLabel icon="Sparkles">{t("title")}</SectionLabel>
      {skills.runs_with_data === 0 ? (
        <p style={s.note}>{t("notRecorded")}</p>
      ) : (
        <>
          {skills.items.length === 0 ? (
            <p style={s.note}>{t("none")}</p>
          ) : (
            <ul aria-label={t("title")} style={s.list}>
              {skills.items.map((skill) => (
                <li key={skill.id} title={skill.name}>
                  <BarRow label={skill.name} value={skill.share} max={1} suffix={`${Math.round(skill.share * 100)}%`} />
                </li>
              ))}
            </ul>
          )}
          <p style={{ ...s.note, ...s.coverage }}>{t("coverage", { count: skills.runs_with_data, total: runs })}</p>
        </>
      )}
    </Card>
  );
}
