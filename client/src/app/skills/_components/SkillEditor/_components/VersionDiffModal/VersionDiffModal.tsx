/* VersionDiffModal — line diff of one skill version against the version before
   it: changed name / description / type first, then the body (removed lines red
   with "-", added green with "+"). The first version has
   nothing before it: its body shows as unchanged. Read-only; × or Esc closes. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { SkillVersion } from "@devdigest/shared";
import { diffStats, lineDiff } from "@/lib/line-diff";
import { metaChanges } from "./helpers";
import { s } from "./styles";

const PREFIX = { same: " ", add: "+", del: "-" } as const;

export function VersionDiffModal({
  from,
  to,
  onClose,
}: {
  /** The version before `to`; undefined for the first version. */
  from: SkillVersion | undefined;
  to: SkillVersion;
  onClose: () => void;
}) {
  const t = useTranslations("skills.versions");
  const fromBody = from?.body ?? to.body;
  const lines = React.useMemo(() => lineDiff(fromBody, to.body), [fromBody, to.body]);
  const { added, removed } = diffStats(lines);
  const meta = from ? metaChanges(from, to) : [];
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <Modal
      width={820}
      title={from ? t("diffTitle", { from: from.version, to: to.version }) : t("diffTitleFirst", { version: to.version })}
      onClose={onClose}
    >
      <div style={s.body}>
        {!from ? (
          <p style={s.note}>{t("diffFirst")}</p>
        ) : added + removed + meta.length === 0 ? (
          <p style={s.note}>{t("diffNoChanges")}</p>
        ) : null}
        {meta.length > 0 && (
          <dl style={s.meta} aria-label={t("metaLabel")}>
            {meta.map((m) => (
              <div key={m.field} style={s.metaRow}>
                <dt style={s.metaField}>{t(`meta.${m.field}`)}</dt>
                <dd style={s.metaValues}>
                  <span style={s.metaBefore}>{m.before}</span>
                  <span aria-hidden>→</span>
                  <span style={s.metaAfter}>{m.after}</span>
                </dd>
              </div>
            ))}
          </dl>
        )}
        {/* Line counts belong to the body, so they sit right above it. */}
        <div style={s.bodyHead}>
          <span style={s.metaField}>{t("bodyLabel")}</span>
          {from && added + removed > 0 && (
            <>
              <span className="mono" style={s.added}>
                {t("diffAdded", { count: added })}
              </span>
              <span className="mono" style={s.removed}>
                {t("diffRemoved", { count: removed })}
              </span>
            </>
          )}
          {from && added + removed === 0 && meta.length > 0 && <span style={s.unchanged}>{t("bodyUnchanged")}</span>}
        </div>
        <pre className="mono" style={s.pre} aria-label={t("diffLabel")}>
          {lines.map((l, i) => (
            <span key={i} style={s.line(l.kind)} data-kind={l.kind}>
              {PREFIX[l.kind]} {l.text}
            </span>
          ))}
        </pre>
      </div>
    </Modal>
  );
}
