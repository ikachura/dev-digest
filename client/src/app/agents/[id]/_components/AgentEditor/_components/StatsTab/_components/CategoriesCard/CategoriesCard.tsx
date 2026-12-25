"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, SectionLabel } from "@devdigest/ui";
import type { AgentStats } from "@devdigest/shared";
import { DonutList } from "@/components/agent-metrics";

/** Number of findings per category. The names come from model output: text only. */
export function CategoriesCard({ categories }: { categories: AgentStats["findings_by_category"] }) {
  const t = useTranslations("agents.stats");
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
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>{t("noFindings")}</p>
      ) : (
        <DonutList label={t("categories.title")} items={items} />
      )}
    </Card>
  );
}
