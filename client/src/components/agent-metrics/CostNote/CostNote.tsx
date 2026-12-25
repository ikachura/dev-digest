"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { shared } from "../styles";

const NOTE: React.CSSProperties = { ...shared.note, margin: 0 };

/** What the values of CostParts mean. Stands under the row of cards; pass its `id` to
    the `describedBy` of the card with the costs. */
export function CostNote({ id }: { id: string }) {
  const t = useTranslations("agentMetrics.cost");
  return (
    <p id={id} style={NOTE}>
      {t("explanation")}
    </p>
  );
}
