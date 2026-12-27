"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunsStarted } from "@devdigest/shared";

const BOX: React.CSSProperties = {
  marginBottom: 22,
  padding: "10px 14px",
  fontSize: 13,
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  overflowWrap: "anywhere",
};

/** What "Run all agents" did: the started agents, and each skipped one with the reason.
    Keep it mounted without a result: a live region is announced when its text changes. */
export function StartedRuns({ result }: { result: EvalRunsStarted | undefined }) {
  return <div role="status">{result && <Result result={result} />}</div>;
}

function Result({ result }: { result: EvalRunsStarted }) {
  const t = useTranslations("eval.dashboard");
  const refusal = useTranslations("evalRuns.refusal");
  const { started, skipped } = result;
  return (
    <div style={BOX}>
      <p>
        {started.length > 0
          ? t("started", { names: started.map(({ agent }) => agent.name).join(", ") })
          : t("noneStarted")}
      </p>
      {skipped.map(({ agent, reason }) => (
        <p key={agent.id}>{t("skipped", { name: agent.name, reason: refusal(reason) })}</p>
      ))}
    </div>
  );
}
