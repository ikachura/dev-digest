/* RunTraceDrawer — A5 Run Trace + Live Log drawer (720px). Ported from
   screen_trace.jsx. Tabs: Trace (Configuration / Stats / Prompt assembly /
   Tool calls / Raw output) and Live log (SSE via useRunEvents → LiveLogStream,
   which has client-side Filter-input search). Shared by the PR page and the
   Stats tab of an agent. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer, LiveLogStream, Tabs, type LogLine } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useRunTrace } from "@/lib/hooks/trace";
import { useRunEvents } from "@/lib/hooks/reviews";
import { ApiError } from "@/lib/api";
import { DRAWER_WIDTH, LOG_HEIGHT, TABS } from "./constants";
import { eventsToLog, traceLog } from "./helpers";
import { s } from "./styles";
import { TraceBody } from "./_components/TraceBody";

export interface RunTraceDrawerProps {
  runId: string;
  /** Title context (agent name / PR number). */
  agentName?: string | null;
  prNumber?: number | null;
  /** Persisted findings of this run; null = unknown, the Findings section is hidden. */
  findings?: FindingRecord[] | null;
  /** The status of the run, from the caller. While true, the live log is streamed and
      opened first, and the trace is not read yet. */
  running?: boolean;
  onClose: () => void;
}

/**
 * Run Trace + Live Log drawer. While `running`, the Live-log tab streams events
 * over SSE (useRunEvents). The Trace tab loads the persisted single-document
 * RunTrace (useRunTrace) once the run completes (or for historical runs).
 */
export function RunTraceDrawer({
  runId,
  agentName,
  prNumber,
  findings = [],
  running = false,
  onClose,
}: RunTraceDrawerProps) {
  const t = useTranslations("runs");
  const [tab, setTab] = React.useState<string>(running ? "log" : "trace");
  // Its `running` flag is not used: it is false on the first render.
  const { events } = useRunEvents(running ? [runId] : []);
  const { data: trace, isLoading, error, refetch } = useRunTrace(runId, !running);

  // Copy the model's raw output to the clipboard (footer button), with a brief
  // visual confirmation. Disabled until the trace (and its raw output) loads.
  const [rawCopied, setRawCopied] = React.useState(false);
  const copyRaw = () => {
    if (!trace?.raw_output) return;
    void navigator.clipboard?.writeText(trace.raw_output);
    setRawCopied(true);
    setTimeout(() => setRawCopied(false), 1500);
  };

  // The streamed log stays after the end of the run until its saved one is there.
  const shownLog: LogLine[] = !running && trace ? traceLog(trace) : eventsToLog(events);

  const prCtx = prNumber != null ? `${t("drawer.pr", { number: prNumber })} · ` : "";
  const subtitle = `${prCtx}${running ? t("drawer.running") : t("drawer.completed")}`;

  return (
    <Drawer
      width={DRAWER_WIDTH}
      title={t("drawer.title", { agent: agentName ?? trace?.config.agent ?? t("drawer.run") })}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button
            kind="secondary"
            size="sm"
            icon={rawCopied ? "Check" : "Copy"}
            onClick={copyRaw}
            disabled={!trace?.raw_output}
          >
            {rawCopied ? t("drawer.copied") : t("drawer.copyRawOutput")}
          </Button>
        </div>
      }
    >
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} pad="0" />
      <div style={s.tabBody}>
        {tab === "trace" ? (
          trace ? (
            <TraceBody trace={trace} findings={findings} />
          ) : running ? (
            <div style={s.emptyNote}>{t("drawer.tracePending")}</div>
          ) : isLoading ? (
            <div style={s.emptyNote}>{t("drawer.loadingTrace")}</div>
          ) : (
            // A run is marked finished before its trace is saved, so a 404 can be temporary.
            <div role="alert" style={s.errorNote}>
              {error instanceof ApiError && error.status === 404 ? t("drawer.noTrace") : t("drawer.traceError")}
              <Button kind="secondary" size="sm" icon="RefreshCw" onClick={() => void refetch()}>
                {t("drawer.retry")}
              </Button>
            </div>
          )
        ) : (
          <LiveLogStream log={shownLog} running={running} height={LOG_HEIGHT} />
        )}
      </div>
    </Drawer>
  );
}
