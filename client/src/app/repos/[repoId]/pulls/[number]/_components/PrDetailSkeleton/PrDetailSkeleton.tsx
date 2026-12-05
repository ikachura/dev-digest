/* PrDetailSkeleton — placeholder for the PR review page body. Shared by the
   route's loading.tsx (navigation) and page.tsx (while the PR query loads), so
   both loading states look identical. Render inside <AppShell>. */
"use client";

import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { s } from "./styles";

export function PrDetailSkeleton() {
  const t = useTranslations("common");
  return (
    <div style={s.wrap} role="status" aria-busy="true" aria-label={t("states.loading")}>
      <Skeleton height={28} width={420} />
      <Skeleton height={16} width={300} />
      <Skeleton height={200} />
    </div>
  );
}
