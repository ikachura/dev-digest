/* PanelFrame — title, counter, filter and hint around the panel's content, the
   same in every state. LoadingRows — the placeholder rows. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton, TextInput } from "@devdigest/ui";
import { s } from "./styles";

const SKELETON_ROWS = 4;

export function PanelFrame({
  title,
  counter,
  filter,
  hint,
  children,
}: {
  title: string;
  counter?: string;
  /** Omitted while there is nothing to filter. */
  filter?: { value: string; onChange: (value: string) => void };
  hint: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("context.panel");
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{title}</h2>
        {counter && (
          <Badge color="var(--accent-text)" bg="var(--accent-bg)">
            {counter}
          </Badge>
        )}
        {filter && (
          <div style={s.filter}>
            <TextInput
              value={filter.value}
              onChange={filter.onChange}
              placeholder={t("filterPlaceholder")}
              aria-label={t("filterPlaceholder")}
              suffix={<Icon.Search size={14} style={{ color: "var(--text-muted)" }} />}
            />
          </div>
        )}
      </div>
      <p style={s.hint}>{hint}</p>
      {children}
    </div>
  );
}

export function LoadingRows() {
  const t = useTranslations("context.panel");
  return (
    <div style={s.list} aria-busy="true" role="status" aria-label={t("loading")}>
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <div key={i} style={s.skeletonRow}>
          <Skeleton height={16} width={i % 2 ? "55%" : "70%"} />
        </div>
      ))}
    </div>
  );
}
