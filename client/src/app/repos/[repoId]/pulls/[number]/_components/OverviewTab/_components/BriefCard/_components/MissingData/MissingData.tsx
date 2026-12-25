/* MissingData — the "Made without" list of a brief: one row per reason, with the
   paths or issue numbers it is about. Code made these paths, not the model. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BriefMissing } from "@devdigest/shared";
import { s } from "../../styles";

interface Row {
  /** Message under `brief.missing`. */
  key: string;
  values?: { stored: number; total: number };
  refs: string[];
}

function rowOf(item: BriefMissing): Row {
  switch (item.kind) {
    case "no_intent":
    case "old_intent":
    case "partial_index":
      return { key: item.kind, refs: [] };
    case "no_index":
      return { key: `no_index.${item.reason}`, refs: [] };
    case "issue":
      return { key: `issue.${item.reason}`, refs: [item.ref] };
    case "document":
      return { key: `document.${item.reason}`, refs: [item.path] };
    case "files":
      return { key: "files", values: { stored: item.stored, total: item.total }, refs: [] };
    case "cut":
    case "left_out":
      return { key: `${item.kind}.${item.part}`, refs: item.refs };
  }
}

/** One row per reason, in the order of its first case. */
function groupMissing(missing: readonly BriefMissing[]): Row[] {
  const rows = new Map<string, Row>();
  for (const row of missing.map(rowOf)) {
    const same = rows.get(row.key);
    rows.set(row.key, same ? { ...same, refs: [...same.refs, ...row.refs] } : row);
  }
  return [...rows.values()];
}

export function MissingData({ missing }: { missing: readonly BriefMissing[] }) {
  const t = useTranslations("brief.missing");
  const titleId = React.useId();
  if (missing.length === 0) return null;
  return (
    <div>
      <h3 id={titleId} style={s.missingTitle}>
        {t("title")}
      </h3>
      <ul aria-labelledby={titleId} style={s.missingList}>
        {groupMissing(missing).map(({ key, values, refs }) => {
          const text = t(key, values);
          return (
            <li key={key}>
              {refs.length === 0
                ? text
                : t.rich("withRefs", {
                    text,
                    refs: refs.join(", "),
                    mono: (chunks) => (
                      <span className="mono" style={s.missingRefs}>
                        {chunks}
                      </span>
                    ),
                  })}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
