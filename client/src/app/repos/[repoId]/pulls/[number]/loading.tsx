/* Suspense fallback while navigating to a PR review page (route chunk / RSC
   payload in flight). Same skeleton the page shows while its query loads.
   Client component: @devdigest/ui and AppShell are client-only. loading.tsx gets
   no params, so the breadcrumb is filled in once the page renders. */
"use client";

import { AppShell } from "../../../../../components/app-shell";
import { PrDetailSkeleton } from "./_components/PrDetailSkeleton";

export default function PrDetailLoading() {
  return (
    <AppShell>
      <PrDetailSkeleton />
    </AppShell>
  );
}
