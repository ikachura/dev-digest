/* Data and helpers for the tests of the eval pages; not imported by the app. */
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type {
  EvalAgentView,
  EvalCaseResult,
  EvalComparison,
  EvalConfig,
  EvalRunRecord,
  EvalTrendPoint,
  EvalTrialResult,
  Finding,
} from "@devdigest/shared";
import agentMetrics from "../../../messages/en/agentMetrics.json";
import common from "../../../messages/en/common.json";
import evalRuns from "../../../messages/en/evalRuns.json";

/** Day `n` of December 2026, noon, in the time zone of the test. */
export const day = (n: number) => new Date(2026, 11, n, 12).toISOString();

export const run = (over: Partial<EvalRunRecord> = {}): EvalRunRecord => ({
  id: "r1",
  agent_id: "a1",
  agent_name: "General Reviewer",
  kind: "full",
  status: "done",
  reason: null,
  error: null,
  ran_at: day(1),
  duration_ms: 65_000,
  provider: "openrouter",
  model: "deepseek/deepseek-chat",
  agent_version: 6,
  dataset_version: 3,
  scoring_version: 1,
  trials: 3,
  trials_total: 30,
  trials_finished: 30,
  trials_failed: 0,
  dropped_citations: 2,
  cost_usd: 0.0123,
  cost_estimated: false,
  trials_without_cost: 0,
  score: {
    recall: 0.8333,
    precision: 0.75,
    citation_accuracy: null,
    traces_passed: 8,
    traces_total: 10,
    spread: { recall: [0.8, 0.9], precision: [0.7, 0.8], citation_accuracy: null },
  },
  ...over,
});

export const agent: EvalAgentView["agent"] = {
  id: "a1",
  name: "General Reviewer",
  provider: "openrouter",
  model: "deepseek/deepseek-chat",
  version: 7,
  enabled: true,
};

export const view = (over: Partial<EvalAgentView> = {}): EvalAgentView => ({
  agent,
  period: null,
  cases: [],
  cases_passed: 0,
  estimate: { avg_trial_cost_usd: null, estimated: false },
  running: null,
  has_runs: true,
  runs: [],
  current: null,
  delta: null,
  trend: [],
  alert: null,
  config_changed: false,
  ...over,
});

export const point = (over: Partial<EvalTrendPoint> = {}): EvalTrendPoint => ({
  run_id: "r1",
  ran_at: day(1),
  recall: 0.8,
  precision: 0.7,
  citation_accuracy: 1,
  model: "deepseek/deepseek-chat",
  agent_version: 6,
  dataset_version: 3,
  cost_usd: 0.0123,
  cost_estimated: true,
  trials: 3,
  break_before: null,
  ...over,
});

export const finding = (over: Partial<Finding> = {}): Finding => ({
  id: "f1",
  severity: "WARNING",
  category: "bug",
  title: "Missing await",
  file: "src/a.ts",
  start_line: 10,
  end_line: 12,
  rationale: "The promise is lost.",
  confidence: 0.9,
  ...over,
});

export const trial = (over: Partial<EvalTrialResult> = {}): EvalTrialResult => ({
  trial: 1,
  status: "done",
  passed: true,
  expectations: [],
  findings: [],
  dropped: [],
  error: null,
  duration_ms: 8200,
  cost_usd: 0.0041,
  cost_estimated: false,
  cost_incomplete: false,
  ...over,
});

export const caseResult = (over: Partial<EvalCaseResult> = {}): EvalCaseResult => ({
  case: {
    case_id: "c1",
    content_key: "k1",
    name: "lost promise",
    input_diff: "--- a/src/a.ts\n+++ b/src/a.ts",
    input_meta: { title: "Add a queue", description: "It sends mails." },
    expected_output: [],
  },
  exists: true,
  state: "passed",
  passed_trials: 1,
  trials: [trial()],
  ...over,
});

export const config = (over: Partial<EvalConfig> = {}): EvalConfig => ({
  provider: "openrouter",
  model: "deepseek/deepseek-chat",
  strategy: "single-pass",
  system_prompt: "You review code.\nFind bugs.",
  skills: [],
  ...over,
});

type Side = EvalComparison["left"];
export const side = (over: Partial<Side> = {}): Side => ({
  run: run(),
  config: config(),
  differs_from_agent: false,
  skills_differ_from_agent: false,
  ...over,
});

export const comparison = (over: Partial<EvalComparison> = {}): EvalComparison => ({
  left: side({ run: run({ id: "r1", agent_version: 6, ran_at: day(1) }) }),
  right: side({ run: run({ id: "r2", agent_version: 7, ran_at: day(2) }) }),
  reasons: [],
  delta: { recall: -0.1667, precision: 0.05, citation_accuracy: null, cost_usd: 0.002 },
  changed_fields: [],
  skill_changes: [],
  only_skills_changed: false,
  cases: [],
  ...over,
});

/** Providers of the app with its query defaults. */
export function TestApp({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ evalRuns, agentMetrics, common }}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
