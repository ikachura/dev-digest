"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { shared } from "../styles";

/** What the grounding pass rate does not say. Stands near every value of it. */
export function GroundingHint({ id, withName = false }: { id?: string; withName?: boolean }) {
  const t = useTranslations("evalRuns");
  return (
    <p id={id} style={shared.note}>
      {withName && `${t("metrics.citation_accuracy")}: `}
      {t("groundingHint")}
    </p>
  );
}
