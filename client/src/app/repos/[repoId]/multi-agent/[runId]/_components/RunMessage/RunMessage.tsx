/* RunMessage — what stands in place of the findings of an agent. */
import React from "react";
import { useTranslations } from "next-intl";
import type { AgentColumn } from "@devdigest/shared";
import { shared } from "../../styles";
import { s } from "./styles";

export function RunMessage({ column }: { column: AgentColumn }) {
  const t = useTranslations("runs.column");
  if (column.status === "failed") return <p style={s.error}>{column.error || t("noReason")}</p>;
  if (column.status === "running") return <p style={shared.note}>{t("pending")}</p>;
  if (column.status === "done" && column.findings.length === 0) return <p style={shared.note}>{t("noFindings")}</p>;
  return null;
}
