/* Root 404 — unknown URLs and any `notFound()` call without a closer
   not-found.tsx. Renders inside the root layout, so providers + next-intl work. */
"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState } from "@devdigest/ui";
import { AppShell } from "../components/app-shell";

export default function NotFound() {
  const t = useTranslations("common");
  const router = useRouter();
  return (
    <AppShell crumb={[{ label: t("notFound.title") }]}>
      <EmptyState
        icon="Search"
        title={t("notFound.title")}
        body={
          <>
            <p>{t("notFound.body")}</p>
            <div style={{ marginTop: 16 }}>
              <Button kind="secondary" icon="ChevronLeft" onClick={() => router.push("/")}>
                {t("notFound.cta")}
              </Button>
            </div>
          </>
        }
      />
    </AppShell>
  );
}
