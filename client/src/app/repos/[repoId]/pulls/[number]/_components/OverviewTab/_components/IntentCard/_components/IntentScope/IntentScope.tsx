/* IntentScope — the two "In scope" / "Out of scope" columns of IntentCard. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "../../styles";

interface IntentScopeProps {
  inScope: readonly string[];
  outOfScope: readonly string[];
}

export function IntentScope({ inScope, outOfScope }: IntentScopeProps) {
  const t = useTranslations("brief.intent");
  return (
    <div style={s.scopeGrid}>
      <ScopeColumn tone="in" title={t("inScope")} items={inScope} empty={t("nothingListed")} />
      <ScopeColumn tone="out" title={t("outOfScope")} items={outOfScope} empty={t("nothingListed")} />
    </div>
  );
}

function ScopeColumn({
  tone,
  title,
  items,
  empty,
}: {
  tone: "in" | "out";
  title: string;
  items: readonly string[];
  empty: string;
}) {
  const id = React.useId();
  const I = tone === "in" ? Icon.Check : Icon.X;
  const ItemIcon = tone === "in" ? Icon.CheckCircle : Icon.XCircle;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} style={s.scopeHeading(tone)}>
        <I size={13} aria-hidden />
        {title}
      </h3>
      {items.length > 0 ? (
        <ul style={s.list}>
          {items.map((item, i) => (
            <li key={`${i}:${item}`} style={s.listItem}>
              <span style={s.listIcon(tone)}>
                <ItemIcon size={15} aria-hidden />
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p style={s.empty}>{empty}</p>
      )}
    </section>
  );
}
