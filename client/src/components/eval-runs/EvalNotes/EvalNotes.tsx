"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { shared } from "../styles";

/** What an eval does not send to the model, and where its cost is not counted. */
export function EvalNotes() {
  const t = useTranslations("evalRuns.notes");
  return (
    <div>
      <p style={shared.note}>{t("context")}</p>
      <p style={shared.note}>{t("cost")}</p>
    </div>
  );
}
