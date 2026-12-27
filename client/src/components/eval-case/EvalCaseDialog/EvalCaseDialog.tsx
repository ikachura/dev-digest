/* EvalCaseDialog — the form of one eval case (SPEC-11): new, made from a finding, or saved.
   A drawer in a portal, so that the opacity or the click handler of a card never reaches
   it. Nothing is sent before Save or Run case. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, Drawer, ErrorState, Skeleton, Textarea, TextInput } from "@devdigest/ui";
import { EVAL_LIMITS } from "@devdigest/shared/eval-rules";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { BusyButton } from "@/components/eval-runs/BusyButton";
import { isNotFound, useStartedEvalRun } from "@/lib/hooks/eval-runs";
import { AgentField } from "./_components/AgentField";
import { CaseInputTabs } from "./_components/CaseInputTabs";
import { ExpectedOutput } from "./_components/ExpectedOutput";
import { Field } from "./_components/Field";
import { RunPanel } from "./_components/RunPanel";
import { DRAWER_WIDTH } from "./constants";
import { s } from "./styles";
import type { CaseFailure, EvalCaseSource } from "./types";
import { useCaseForm } from "./useCaseForm";
import { useCaseStart } from "./useCaseStart";
import { useProblemTexts } from "./useProblemTexts";

interface EvalCaseDialogProps {
  source: EvalCaseSource;
  onClose: () => void;
}

export function EvalCaseDialog({ source, onClose }: EvalCaseDialogProps) {
  // The case that the finding got in another tab meanwhile (P9).
  const [otherCaseId, setOtherCaseId] = React.useState<string | null>(null);
  if (typeof document === "undefined") return null;
  return createPortal(
    // React events still bubble through portals: keep them away from the opener.
    <div onClick={(e) => e.stopPropagation()}>
      <CaseDrawer
        key={otherCaseId}
        source={otherCaseId ? { kind: "case", caseId: otherCaseId } : source}
        onOpenCase={setOtherCaseId}
        onClose={onClose}
      />
    </div>,
    document.body,
  );
}

function CaseDrawer({ source, onOpenCase, onClose }: EvalCaseDialogProps & { onOpenCase: (caseId: string) => void }) {
  const t = useTranslations("evalCase");
  const { start, error, retry } = useCaseStart(source);
  const form = useCaseForm(start, onClose);
  const run = useStartedEvalRun(form.runId);
  const problems = useProblemTexts(form.problems);
  const [asking, setAsking] = React.useState(false);
  const askedFrom = React.useRef<Element | null>(null);
  const nameProblemId = React.useId();

  const { values, change } = form;
  const isRunning =
    !!form.runId && !isNotFound(run.error) && (run.data?.run.status ?? "running") === "running";

  const requestClose = () => {
    if (!form.dirty) return onClose();
    askedFrom.current = document.activeElement;
    setAsking(true);
  };
  const keepEditing = () => {
    setAsking(false);
    if (askedFrom.current instanceof HTMLElement) askedFrom.current.focus();
  };

  const footer = (
    <div style={s.footer}>
      <div role="alert" style={s.footerMessage}>
        {form.failure && <FailureText failure={form.failure} onOpenCase={onOpenCase} />}
        {(!form.failure || form.failure.kind === "problems") && form.problems.length > 0 && t("failure.problems")}
      </div>
      <Button kind="ghost" disabled={!!form.busy} onClick={requestClose}>
        {t("cancel")}
      </Button>
      <BusyButton
        icon="Play"
        disabled={!form.canSubmit}
        busy={!!form.busy || isRunning}
        spinning={form.busy === "run"}
        onClick={() => void form.submit("run")}
      >
        {isRunning ? t("running") : t("runCase")}
      </BusyButton>
      <BusyButton
        kind="primary"
        disabled={!form.canSubmit}
        busy={!!form.busy}
        spinning={form.busy === "save"}
        onClick={() => void form.submit("save")}
      >
        {t("save")}
      </BusyButton>
    </div>
  );

  let body: React.ReactNode;
  if (start) {
    body = (
      <>
        {start.decision && (
          <div role="note" style={s.notice}>
            <p style={s.noticeLine}>{t("checkLines")}</p>
            {start.decision === "dismissed" && <p style={s.noticeLine}>{t("dismissedNote")}</p>}
          </div>
        )}
        {/* Typing during a save would be lost when the form closes after it. */}
        <fieldset disabled={!!form.busy} style={s.fields}>
          <AgentField agentId={values.agentId} saved={!!form.caseId} onChange={(agentId) => change({ agentId })} />
          <div>
            <Field label={t("name")}>
              <TextInput
                value={values.name}
                placeholder={t("namePlaceholder")}
                aria-invalid={problems.name.length > 0 || undefined}
                aria-describedby={problems.name.length > 0 ? nameProblemId : undefined}
                onChange={(name) => change({ name })}
              />
            </Field>
            {problems.name.length > 0 && (
              <p id={nameProblemId} style={s.problem}>
                {problems.name.join(" ")}
              </p>
            )}
          </div>
          <CaseInputTabs
            values={values}
            diffMissing={start.diffMissing && values.diff === ""}
            problems={problems.diff}
            onChange={change}
          />
          <ExpectedOutput
            value={values.expected}
            parsed={form.parsed}
            problems={problems.expected}
            rowProblems={problems.rows}
            onChange={(expected) => change({ expected })}
          />
          <Field label={t("notes")}>
            <Textarea rows={3} value={values.notes} onChange={(notes) => change({ notes })} />
          </Field>
          {problems.form.map((text) => (
            <p key={text} style={s.problem}>
              {text}
            </p>
          ))}
        </fieldset>
        <RunPanel runId={form.runId} detail={run.data} error={run.error} lastResult={start.lastResult} />
      </>
    );
  } else if (error) {
    body = isNotFound(error) ? (
      <ErrorState title={t("load.notFound")} body={t("load.notFoundBody")} />
    ) : (
      <ErrorState title={t("load.failed")} body={error.message} retryLabel={t("load.retry")} onRetry={retry} />
    );
  } else {
    body = (
      <div role="status" style={s.loading}>
        <span style={s.srOnly}>{t("load.loading")}</span>
        <Skeleton height={40} />
        <Skeleton height={220} />
        <Skeleton height={160} />
      </div>
    );
  }

  const isSaved = !!form.caseId || source.kind === "case";
  return (
    <>
      <Drawer
        width={DRAWER_WIDTH}
        title={isSaved ? t("editTitle") : t("newTitle")}
        subtitle={t("subtitle")}
        onClose={form.busy ? undefined : requestClose}
        footer={start ? footer : undefined}
      >
        <div style={s.body}>{body}</div>
      </Drawer>
      {asking && (
        <ConfirmDialog
          title={t("discard.title")}
          body={t("discard.body")}
          confirmLabel={t("discard.confirm")}
          danger
          onConfirm={onClose}
          onCancel={keepEditing}
        />
      )}
    </>
  );
}

function FailureText({ failure, onOpenCase }: { failure: CaseFailure; onOpenCase: (caseId: string) => void }) {
  const t = useTranslations("evalCase.failure");
  switch (failure.kind) {
    case "problems":
      return null;
    case "case_limit":
      return t("caseLimit", { limit: EVAL_LIMITS.cases });
    case "has_case":
      return (
        <>
          {t("hasCase")}{" "}
          <Button size="sm" onClick={() => onOpenCase(failure.caseId)}>
            {t("openCase")}
          </Button>
        </>
      );
    case "refused":
      return t(`refused.${failure.reason}`);
    case "not_started":
      return t("notStarted", { message: failure.message });
    case "not_saved":
      return t("notSaved", { message: failure.message });
  }
}
