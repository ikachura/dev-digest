/* SmartDiffGroup — one role group of the Smart order (core, tests, wiring, docs,
   boilerplate). Sticky header = a disclosure button (chevron, role label,
   subtitle, files-with-findings count, file count) that shows/hides the group's
   file list, plus an "expand / collapse all files" button next to it. Open state
   is local, read from `defaultOpen` on mount; the all-files request is handed to
   the children render prop as an OpenAllSignal. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { SmartDiffRole } from "@devdigest/shared";
import type { OpenAllSignal } from "@/components/diff-viewer";
import { ROLE_META } from "../../constants";
import { AllFilesToggle } from "../AllFilesToggle";
import { s, chevron } from "./styles";

export function SmartDiffGroup({
  role,
  fileCount,
  findingFileCount,
  defaultOpen = true,
  children,
}: {
  role: SmartDiffRole;
  fileCount: number;
  /** Files of the group with at least one active finding (● N); hidden when 0. */
  findingFileCount: number;
  /** Initial open state (mount only); docs / boilerplate start closed. */
  defaultOpen?: boolean;
  /** Renders the group's files; gets the latest expand/collapse-all request. */
  children: (openAll: OpenAllSignal | null) => React.ReactNode;
}) {
  const t = useTranslations("prReview");
  const [open, setOpen] = React.useState(defaultOpen);
  const [openAll, setOpenAll] = React.useState<OpenAllSignal | null>(null);
  // Next action of the all-files button: a closed group (or the first click on
  // a closed-by-default group) expands everything; otherwise it alternates,
  // starting with "collapse all".
  const nextOpenAll = !open || (openAll ? !openAll.open : !defaultOpen);
  const onAllFiles = () => {
    setOpen(true);
    setOpenAll((prev) => ({ open: nextOpenAll, rev: (prev?.rev ?? 0) + 1 }));
  };
  const meta = ROLE_META[role];
  const labelId = `smart-diff-group-${role}`;
  const bodyId = `${labelId}-files`;
  return (
    <section aria-labelledby={labelId} style={s.root}>
      <h3 style={s.header}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
          style={s.toggle}
        >
          <Icon.ChevronRight size={14} aria-hidden style={chevron(open)} />
          <span aria-hidden style={{ ...s.swatch, background: meta.color }} />
          <span id={labelId} style={s.label}>
            {t(meta.label)}
          </span>
          <span style={s.subtitle}>{t(meta.subtitle)}</span>
          <span style={s.right}>
            {findingFileCount > 0 && (
              <span
                role="img"
                aria-label={t("smartDiff.filesWithFindingsAria", { count: findingFileCount })}
                style={s.findings}
              >
                {t("smartDiff.filesWithFindings", { count: findingFileCount })}
              </span>
            )}
            <span style={s.count}>{t("smartDiff.filesCount", { count: fileCount })}</span>
          </span>
        </button>
        <AllFilesToggle nextOpen={nextOpenAll} onToggle={onAllFiles} />
      </h3>
      {open && <div id={bodyId}>{children(openAll)}</div>}
    </section>
  );
}
