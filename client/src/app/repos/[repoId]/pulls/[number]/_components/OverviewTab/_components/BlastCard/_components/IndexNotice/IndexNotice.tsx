/* IndexNotice — why the map is incomplete or unknown (badge + visible reason) and
   a Rebuild button when a rebuild can help (D16). */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { BlastIndexReason } from "@devdigest/shared";
import { NOT_REBUILDABLE } from "../../constants";
import { s } from "../../styles";
import { useIndexRebuild } from "./useIndexRebuild";

interface IndexNoticeProps {
  repoId: string;
  /** True when there is no map at all; false when it is shown but incomplete. */
  noIndex: boolean;
  reason: BlastIndexReason | null | undefined;
  hasClone: boolean;
}

export function IndexNotice({ repoId, noIndex, reason, hasClone }: IndexNoticeProps) {
  const t = useTranslations("blast");
  const { phase, start } = useIndexRebuild(repoId);
  const why = reason ?? (noIndex ? "no_data" : "index_partial");
  const rebuildable = !NOT_REBUILDABLE.has(why);
  const running = phase === "running";

  return (
    <div style={s.notice("warn")}>
      <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
        {t(noIndex ? "badge.noIndex" : "badge.incomplete")}
      </Badge>
      <p style={s.noticeText}>
        {t(`reason.${why}`)}
        {noIndex && rebuildable && !hasClone && <> {t("noClone")}</>}
      </p>
      {rebuildable && hasClone && (
        <Button kind="secondary" size="sm" icon="RefreshCw" loading={running} onClick={() => void start()}>
          {t(running ? "resync.running" : "resync.action")}
        </Button>
      )}
      {phase !== "idle" && !running && (
        <p role="status" style={s.noticeStatus}>
          {t(`resync.${phase}`)}
        </p>
      )}
    </div>
  );
}
