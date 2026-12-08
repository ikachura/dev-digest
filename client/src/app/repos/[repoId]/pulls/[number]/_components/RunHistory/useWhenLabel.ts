"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { dayBucket } from "../../../../../../../lib/format";

/**
 * Timeline timestamp: "Today, 2:27 PM" · "Yesterday, …" · "3 days ago, …" ·
 * "Nov 22, …" · "Nov 22, 2025, …"; `title` is the full date and time with
 * seconds for the hover tooltip.
 */
export function useWhenLabel(): (iso: string) => { label: string; title: string } {
  const t = useTranslations("prReview.timeline.when");
  const format = useFormatter();
  return React.useCallback(
    (iso: string) => {
      const date = new Date(iso);
      // The viewer's zone, same as dayBucket — and no next-intl "no timeZone" fallback warning.
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const time = format.dateTime(date, { hour: "numeric", minute: "2-digit", timeZone });
      const title = format.dateTime(date, { dateStyle: "full", timeStyle: "medium", timeZone });
      const b = dayBucket(date);
      let label: string;
      if (b.kind === "today") label = t("today", { time });
      else if (b.kind === "yesterday") label = t("yesterday", { time });
      else if (b.kind === "daysAgo") label = t("daysAgo", { days: b.days, time });
      else {
        const day = format.dateTime(date, {
          month: "short",
          day: "numeric",
          timeZone,
          ...(b.kind === "olderYear" ? { year: "numeric" } : {}),
        });
        label = t("date", { date: day, time });
      }
      return { label, title };
    },
    [t, format],
  );
}
