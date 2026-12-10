/* IntentFooter — model · cost (estimated marker) · generated time · Regenerate. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { PrIntentRecord } from "@devdigest/shared";
import { formatUsd } from "@/lib/format";
import { s } from "../../styles";

interface IntentFooterProps {
  intent: PrIntentRecord;
  regenerating: boolean;
  onRegenerate: () => void;
}

export function IntentFooter({ intent, regenerating, onRegenerate }: IntentFooterProps) {
  const t = useTranslations("brief.intent");
  const format = useFormatter();
  const parts: React.ReactNode[] = [];
  if (intent.model) {
    parts.push(
      <span key="model">
        {t("footer.model")}{" "}
        <span className="mono" style={s.footerValue}>
          {intent.model}
        </span>
      </span>,
    );
  }
  if (intent.cost_usd != null) {
    parts.push(
      <span key="cost" title={intent.cost_estimated ? t("footer.estimated") : undefined}>
        {t("footer.cost")}{" "}
        <span className="mono tnum" style={s.footerValue}>
          {formatUsd(intent.cost_usd, { estimated: intent.cost_estimated })}
        </span>
      </span>,
    );
  }
  if (intent.generated_at) {
    parts.push(
      <time key="generated" dateTime={intent.generated_at}>
        {t("footer.generated", { when: format.relativeTime(new Date(intent.generated_at), new Date()) })}
      </time>,
    );
  }

  return (
    <footer style={s.footer}>
      <div style={s.footerMeta}>
        {parts.map((p, i) => (
          <React.Fragment key={i}>
            {i > 0 && <Icon.Dot size={12} aria-hidden />}
            {p}
          </React.Fragment>
        ))}
      </div>
      <Button kind="ghost" size="sm" icon="RefreshCw" loading={regenerating} onClick={onRegenerate}>
        {regenerating ? t("regenerating") : t("regenerate")}
      </Button>
    </footer>
  );
}
