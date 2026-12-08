/* RouteError — body of the root error boundary (app/error.tsx): translated
   ErrorState + a "Try again" button that re-renders the failed segment. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState } from "@devdigest/ui";
import { s } from "./styles";

export function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("common");

  // Log to the browser console — the boundary otherwise swallows the error.
  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      fullScreen
      title={t("errorBoundary.title")}
      body={
        <>
          <p>{t("errorBoundary.body")}</p>
          {error.digest && (
            <p style={s.digest}>{t("errorBoundary.reference", { digest: error.digest })}</p>
          )}
          <div style={s.actions}>
            <Button kind="secondary" icon="RefreshCw" onClick={() => reset()}>
              {t("errorBoundary.retry")}
            </Button>
          </div>
        </>
      }
    />
  );
}
