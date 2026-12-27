"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@devdigest/ui";
import type { EvalComparison } from "@devdigest/shared";
import { shared } from "../styles";
import { s } from "./styles";

type CaseSide = EvalComparison["cases"][number]["left"];

/** Every case with its result in both runs. */
export function CaseChanges({ comparison: { cases, left, right } }: { comparison: EvalComparison }) {
  const t = useTranslations("evalRuns");
  const [changedOnly, setChangedOnly] = React.useState(false);
  const shown = changedOnly ? cases.filter((c) => c.changed) : cases;
  return (
    <section>
      <div style={s.casesHead}>
        <h3 style={s.casesTitle}>{t("compare.cases")}</h3>
        <Checkbox checked={changedOnly} onChange={setChangedOnly} label={t("compare.changedOnly")} />
      </div>
      {/* Always mounted: a live region is announced when its text changes. */}
      <div role="status">{shown.length === 0 && <p style={s.text}>{t("compare.noChangedCases")}</p>}</div>
      {shown.length > 0 && (
        <div style={shared.frame}>
          <table aria-label={t("compare.cases")} style={shared.table}>
            <thead>
              <tr>
                {(["case", "older", "newer", "note"] as const).map((column) => (
                  <th key={column} scope="col" style={shared.head}>
                    {t(`compare.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((c, i) => (
                <tr key={`${c.name}:${i}`}>
                  <th scope="row" style={{ ...shared.cell, ...shared.wrap }}>
                    {c.name}
                  </th>
                  <td style={shared.cell}>
                    <CaseState side={c.left} trials={left.run.trials} />
                  </td>
                  <td style={shared.cell}>
                    <CaseState side={c.right} trials={right.run.trials} />
                  </td>
                  <td style={shared.cell}>
                    {!c.in_both && t("compare.notInBoth")}
                    {c.changed && <strong>{t("compare.changed")}</strong>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** "Passed 3/3", in words only: a colour would say "better" also for runs that cannot be compared. */
function CaseState({ side, trials }: { side: CaseSide; trials: number }) {
  const t = useTranslations("evalRuns.details");
  if (!side) return <span>—</span>;
  return (
    <span className="tnum">
      {t(`caseState.${side.state}`)} {t("passedTrials", { passed: side.passed_trials, total: trials })}
    </span>
  );
}
