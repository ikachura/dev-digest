/* BriefRisks — Risk areas of the PR Brief (SPEC-03), under the Intent card. A risk
   starts collapsed and opens to its explanation; its files link to Files changed,
   without a line. An empty list says why it is empty. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Card, Icon, SectionLabel } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { diffTargetHref } from "../../../../helpers";
import { RISK_ICONS, RISK_TONES } from "../../constants";
import { s as shared } from "../../styles";
import { s, SEVERITY_TONES } from "./styles";

interface BriefRisksProps {
  risks: readonly Risk[];
  /** The list is empty because no file of the model's risks could be confirmed. */
  leftOut: boolean;
  prPath: string;
}

export function BriefRisks({ risks, leftOut, prPath }: BriefRisksProps) {
  const t = useTranslations("brief.risks");
  return (
    <section aria-label={t("title")}>
      <Card>
        <SectionLabel icon="AlertTriangle">{t("title")}</SectionLabel>
        {risks.length === 0 ? (
          <p style={s.empty}>{leftOut ? t("leftOut") : t("none")}</p>
        ) : (
          <ul style={s.list}>
            {risks.map((risk, i) => (
              // The text is part of the key: the risks of a new brief start collapsed.
              <RiskItem key={`${i}:${risk.title}:${risk.explanation}`} risk={risk} prPath={prPath} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function RiskItem({ risk, prPath }: { risk: Risk; prPath: string }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const detailId = React.useId();
  const KindIcon = Icon[RISK_ICONS[risk.kind]];
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <li style={s.item}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen((v) => !v)}
        style={s.toggle}
      >
        <KindIcon size={15} aria-hidden style={s.icon(RISK_TONES[risk.kind].color)} />
        <span style={s.main}>
          <span style={s.title}>{risk.title}</span>{" "}
          <span style={s.meta}>
            <Badge {...SEVERITY_TONES[risk.severity]}>{t(`risks.severity.${risk.severity}`)}</Badge>{" "}
            <Badge>{t(`intent.risk.kind.${risk.kind}`)}</Badge>
          </span>
        </span>
        <Chevron size={15} aria-hidden style={s.icon("var(--text-muted)")} />
      </button>
      <ul style={s.files}>
        {risk.file_refs.map((file, i) => (
          <li key={`${i}:${file}`}>
            <Link href={diffTargetHref(prPath, file)} scroll={false} className="mono" style={shared.fileLink}>
              {file}
            </Link>
          </li>
        ))}
      </ul>
      {open && (
        <p id={detailId} style={s.explanation}>
          {risk.explanation}
        </p>
      )}
    </li>
  );
}
