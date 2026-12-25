/* LimitWarning — names the documents a review will cut or skip because the
   attached text is over the context limit. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { DocumentAttachments } from "@devdigest/shared";
import { s } from "./styles";

const OUTCOMES = ["cut", "skipped"] as const;

export function LimitWarning({ overLimit, limit }: { overLimit: DocumentAttachments["over_limit"]; limit: number }) {
  const t = useTranslations("context.limit");
  if (overLimit.length === 0) return null;
  return (
    <div role="status" style={s.box}>
      <div style={s.title}>
        <Icon.AlertTriangle size={15} aria-hidden />
        {t("title", { limit })}
      </div>
      {OUTCOMES.map((outcome) => {
        const paths = overLimit.filter((d) => d.outcome === outcome).map((d) => d.path);
        if (paths.length === 0) return null;
        return (
          <p key={outcome} style={s.line}>
            {t(outcome)} <span className="mono">{paths.join(", ")}</span>
          </p>
        );
      })}
    </div>
  );
}
