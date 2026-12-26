/* ReadFailures — repositories GitHub could not be read for, with the reason. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiRunsView } from "@devdigest/shared";
import { s } from "../styles";

export function ReadFailures({ failures }: { failures: CiRunsView["read_failures"] }) {
  const t = useTranslations("ci.runs");
  if (failures.length === 0) return null;
  return (
    <div role="alert" style={s.notice}>
      <ul style={s.failures}>
        {failures.map((f) => (
          <li key={f.repo}>{t("readFailure", { repo: f.repo, message: f.message })}</li>
        ))}
      </ul>
    </div>
  );
}
