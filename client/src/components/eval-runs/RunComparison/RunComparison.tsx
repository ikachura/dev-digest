/* RunComparison — a drawer with two runs of one agent, the older one on the left. For
   runs that cannot be compared it shows both values, but no changes and no colours. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer } from "@devdigest/ui";
import type { EvalComparison } from "@devdigest/shared";
import { MetricsView } from "@/components/agent-metrics";
import { useEvalComparison } from "@/lib/hooks/eval-runs";
import { shared } from "../styles";
import { CaseChanges } from "./CaseChanges";
import { ConfigChanges } from "./ConfigChanges";
import { ValuesTable } from "./ValuesTable";
import { s } from "./styles";

interface RunComparisonProps {
  /** Ids of the two runs. */
  a: string;
  b: string;
  onClose: () => void;
}

export function RunComparison({ a, b, onClose }: RunComparisonProps) {
  const t = useTranslations("evalRuns.compare");
  const query = useEvalComparison(a, b);
  return (
    <Drawer width={920} title={t("title")} subtitle={query.data?.left.run.agent_name} onClose={onClose}>
      <MetricsView query={query}>
        {(comparison) => (
          <div style={shared.stack}>
            {comparison.reasons.length > 0 && <NotComparable comparison={comparison} />}
            <ValuesTable comparison={comparison} />
            <ConfigChanges comparison={comparison} />
            <CaseChanges comparison={comparison} />
          </div>
        )}
      </MetricsView>
    </Drawer>
  );
}

function NotComparable({ comparison: { reasons, left, right } }: { comparison: EvalComparison }) {
  const t = useTranslations("evalRuns.compare");
  return (
    <div role="alert" style={s.warning}>
      <ul style={s.reasons}>
        {reasons.map((reason) => (
          <li key={reason}>
            {t(`reason.${reason}`, {
              from: left.run.dataset_version ?? "—",
              to: right.run.dataset_version ?? "—",
            })}
          </li>
        ))}
      </ul>
      {t("notComparable")}
    </div>
  );
}
