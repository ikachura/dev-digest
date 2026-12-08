/* Suspense fallback while navigating to the PR list (route chunk / RSC payload in
   flight). Mirrors the page layout: header + table card with skeleton rows.
   Client component: @devdigest/ui and AppShell are client-only. loading.tsx gets
   no params, so the breadcrumb is filled in once the page renders. */
"use client";

import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { SKELETON_ROWS } from "./constants";
import { s } from "./styles";

export default function PullsLoading() {
  const t = useTranslations("prReview");
  return (
    <AppShell>
      <div style={s.pageHeader}>
        <div>
          <h1 style={s.pageTitle}>{t("list.title")}</h1>
          <p style={s.pageSubtitle}>{t("list.loading")}</p>
        </div>
      </div>
      <div style={s.tableCard}>
        <div style={s.loadingStack} role="status" aria-busy="true" aria-label={t("list.loading")}>
          {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
            <Skeleton key={i} height={28} />
          ))}
        </div>
      </div>
    </AppShell>
  );
}
