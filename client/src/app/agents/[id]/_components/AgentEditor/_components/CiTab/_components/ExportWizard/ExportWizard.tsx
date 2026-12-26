/* ExportWizard — Target → Preview → Configure → Install (SPEC-09). It owns every choice,
   so going back or a refused export loses nothing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent, CiExportInputBody, CiPostAs, CiTrigger } from "@devdigest/shared";
import { useCiExportPreview, useExportCi } from "@/lib/hooks/ci-export";
import { useRepos } from "@/lib/hooks/core";
import { ConfigureStep } from "./_components/ConfigureStep";
import { DoneStep } from "./_components/DoneStep";
import { InstallStep } from "./_components/InstallStep";
import { PreviewStep } from "./_components/PreviewStep";
import { TargetStep } from "./_components/TargetStep";
import { DEFAULT_TRIGGERS, STEPS, WIZARD_WIDTH } from "./constants";
import { downloadZip, isWorkflowTooLarge } from "./helpers";
import { s } from "./styles";
import { useDialogKeyboard } from "./useDialogKeyboard";

type Step = (typeof STEPS)[number];

export interface ExportWizardProps {
  agent: Agent;
  /** Saved settings of an installation. */
  initial?: { repo: string | null; triggers: CiTrigger[]; post_as: CiPostAs };
  /** Updates an installation: says that manual edits of its workflow are not carried over. */
  update?: boolean;
  onClose: () => void;
}

export function ExportWizard({ agent, initial, update = false, onClose }: ExportWizardProps) {
  const t = useTranslations("ciExport");
  const [step, setStep] = React.useState<Step>("target");
  const [chosenRepo, setChosenRepo] = React.useState(initial?.repo ?? null);
  const [triggers, setTriggers] = React.useState(initial?.triggers ?? DEFAULT_TRIGGERS);
  /** The last choice with a trigger: files cannot be generated without one. */
  const [validTriggers, setValidTriggers] = React.useState(triggers);
  const [postAs, setPostAs] = React.useState<CiPostAs>(initial?.post_as ?? "github_review");
  const [workflow, setWorkflow] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<CiExportInputBody["action"]>("open_pr");
  /** Fingerprint of the files the user has looked at; later reads must not replace it. */
  const [seenFingerprint, setSeenFingerprint] = React.useState("");

  const repos = useRepos();
  // The saved repository of an installation may be gone from the studio.
  const repo = repos.data?.some((r) => r.full_name === chosenRepo) ? chosenRepo : null;
  const supported = agent.provider === "openrouter";
  const previewQuery = useCiExportPreview({
    agentId: agent.id,
    repo: supported ? repo : null,
    triggers: validTriggers,
    postAs,
  });
  const previewError = previewQuery.isFetching ? null : previewQuery.error;
  const preview = previewQuery.isFetching || previewError ? undefined : previewQuery.data;

  const exportCi = useExportCi(agent.id);
  const result = exportCi.data;
  const pending = exportCi.isPending;
  const close = pending ? undefined : onClose;
  const { rootRef, headingRef } = useDialogKeyboard(`${step} ${pending} ${!!result}`, close);

  const goTo = (next: Step) => {
    exportCi.reset();
    setStep(next);
  };
  const goBack = () => {
    setTriggers(validTriggers);
    goTo(STEPS[STEPS.indexOf(step) - 1] ?? "target");
  };
  const goOn = () => {
    if (step === "preview" && preview) setSeenFingerprint(preview.fingerprint);
    goTo(STEPS[STEPS.indexOf(step) + 1] ?? "install");
  };
  const openNewPreview = () => {
    void previewQuery.refetch();
    goTo("preview");
  };
  const install = () => {
    if (!repo) return;
    exportCi.mutate(
      { repo, action, post_as: postAs, triggers, fingerprint: seenFingerprint, workflow },
      { onSuccess: ({ zip }) => zip && downloadZip(zip) },
    );
  };

  const canGoOn = {
    target: !!preview,
    preview: !!preview && !isWorkflowTooLarge(workflow),
    configure: triggers.length > 0,
    install: !!preview?.runner,
  }[step];
  const stepIndex = STEPS.indexOf(step);

  const footer = result ? (
    <Button kind="primary" onClick={onClose} style={s.forward}>
      {t("close")}
    </Button>
  ) : (
    <>
      {step !== "target" && (
        <Button kind="secondary" icon="ChevronLeft" onClick={goBack} disabled={pending}>
          {t("back")}
        </Button>
      )}
      {step === "install" ? (
        <Button kind="primary" icon="Check" onClick={install} disabled={!canGoOn} loading={pending} style={s.forward}>
          {t(pending ? "installing" : "install")}
        </Button>
      ) : (
        <Button kind="primary" iconRight="ArrowRight" onClick={goOn} disabled={!canGoOn} style={s.forward}>
          {t("continue")}
        </Button>
      )}
    </>
  );

  return (
    <Modal
      width={WIZARD_WIDTH}
      title={t("title")}
      subtitle={t("subtitle", { agentName: agent.name })}
      onClose={close}
      footer={<div style={s.footer}>{footer}</div>}
    >
      <div ref={rootRef} style={s.root}>
        <h3 ref={headingRef} tabIndex={-1} style={s.srOnly}>
          {result
            ? t("done.heading")
            : t("heading", { step: stepIndex + 1, total: STEPS.length, label: t(`steps.${step}`) })}
        </h3>
        <div aria-hidden style={s.steps}>
          <ExportWizardSteps step={result ? STEPS.length : stepIndex} labels={STEPS.map((k) => t(`steps.${k}`))} />
        </div>
        <div style={s.body}>
          {step === "target" && (
            <TargetStep
              repos={repos}
              repo={repo}
              onRepo={setChosenRepo}
              unsupportedProvider={supported ? null : agent.provider}
              replaces={preview?.replaces ?? null}
            />
          )}
          {step === "preview" && preview && (
            <PreviewStep preview={preview} workflow={workflow} onWorkflow={setWorkflow} update={update} />
          )}
          {step === "configure" && repo && (
            <ConfigureStep
              agentId={agent.id}
              repo={repo}
              triggers={triggers}
              onTriggers={(next) => {
                setTriggers(next);
                if (next.length > 0) setValidTriggers(next);
              }}
              postAs={postAs}
              onPostAs={setPostAs}
              locked={workflow !== null}
              onReset={() => {
                setWorkflow(null);
                headingRef.current?.focus();
              }}
            />
          )}
          {step === "install" && repo && preview && !result && (
            <InstallStep
              repo={repo}
              preview={preview}
              action={action}
              onAction={(next) => {
                exportCi.reset();
                setAction(next);
              }}
              pending={pending}
              error={exportCi.error}
              onRetry={install}
              onNewPreview={openNewPreview}
              onEditWorkflow={() => goTo("preview")}
            />
          )}
          {result && repo && <DoneStep repo={repo} result={result} />}

          {/* The settings stay usable while the files are generated again. */}
          {repo && supported && !preview && !previewError && step !== "configure" && (
            <p role="status" style={s.text}>
              {t("loadingPreview")}
            </p>
          )}
          {previewError && (
            <div role="alert" style={s.error}>
              {t("previewError", { message: previewError.message })}
              <div style={s.actions}>
                <Button size="sm" icon="RefreshCw" onClick={() => void previewQuery.refetch()}>
                  {t("retry")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
