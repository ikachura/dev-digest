"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, SectionLabel } from "@devdigest/ui";
import type { AgentStats } from "@devdigest/shared";
import { DonutList } from "@/components/agent-metrics";
import { s } from "./styles";

/** Number of findings per category. The names come from model output: text only. */
export function CategoriesCard({
  categories,
  hasCiRuns,
}: {
  categories: AgentStats["findings_by_category"];
  /** The studio has only the number of findings of a CI run, not their categories. */
  hasCiRuns: boolean;
}) {
  const t = useTranslations("agents.stats");
  const tm = useTranslations("agentMetrics");
  const items = categories.map(({ category, count }) => ({
    key: category,
    label: category,
    value: count,
    display: count,
  }));
  return (
    <Card>
      <SectionLabel icon="Tag">{t("categories.title")}</SectionLabel>
      {items.length === 0 ? (
        !hasCiRuns && <p style={s.note}>{t("noFindings")}</p>
      ) : (
        <DonutList label={t("categories.title")} items={items} />
      )}
      {hasCiRuns && <p style={{ ...s.note, marginTop: 12 }}>{tm("ciFindings")}</p>}
    </Card>
  );
}
