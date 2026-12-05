/* SkillsLibrary — the /skills page: SkillsListView on the left, the editor
   (or an empty / "select a skill" state) on the right, and the import modal.
   State lives in the URL: ?skill=<id|new>&tab=config|preview|versions.
   Unsaved edits: switching tabs inside a skill is free; leaving the skill
   (another skill, Create, Import, or any app navigation via the guard) asks
   Save / Discard / Keep editing first. */
"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { AppShell } from "../../../../components/app-shell";
import { ApiError } from "../../../../lib/api";
import { useSkill, useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { useGuard, useNavigationBlocker } from "../../../../lib/navigation-guard";
import { NEW_SKILL_ID, type SkillTab } from "../../constants";
import { parseSkillTab } from "../../helpers";
import { ImportSkillModal } from "../ImportSkillModal";
import { SkillEditor, type SkillEditorHandle } from "../SkillEditor";
import { SkillsListView } from "../SkillsListView";
import { UnsavedChangesDialog } from "../UnsavedChangesDialog";
import { s } from "./styles";

export function SkillsLibrary() {
  const t = useTranslations("skills");
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("skill");
  const isNew = selected === NEW_SKILL_ID;
  const tab = parseSkillTab(params.get("tab"), isNew);

  const skillsQ = useSkills();
  const toggle = useUpdateSkill();
  const [importing, setImporting] = React.useState(false);

  // ---- unsaved-changes guard ----
  const editorRef = React.useRef<SkillEditorHandle>(null);
  const [pending, setPending] = React.useState<{ proceed: () => void } | null>(null);
  const [savingForLeave, setSavingForLeave] = React.useState(false);
  useNavigationBlocker({
    isBlocked: () => !!editorRef.current?.isDirty(),
    confirm: (proceed) => setPending({ proceed }),
  });
  const guard = useGuard();

  const go = (skill: string | null, nextTab: SkillTab = tab, mode: "push" | "replace" = "push") => {
    const sp = new URLSearchParams();
    if (skill) {
      sp.set("skill", skill);
      sp.set("tab", nextTab);
    }
    const qs = sp.toString();
    const url = qs ? `/skills?${qs}` : "/skills";
    if (mode === "push") router.push(url);
    else router.replace(url);
  };
  const openCreated = (skill: Skill) => go(skill.id, "config", "replace");

  const leaveWithSave = async () => {
    if (!pending) return;
    setSavingForLeave(true);
    const ok = (await editorRef.current?.save()) ?? true;
    setSavingForLeave(false);
    setPending(null);
    if (ok) pending.proceed();
    else if (selected) go(selected, "config", "replace"); // show the inline error
  };
  const leaveWithDiscard = () => {
    if (!pending) return;
    editorRef.current?.discard();
    setPending(null);
    pending.proceed();
  };

  const selectedName =
    selected && !isNew ? skillsQ.data?.find((sk) => sk.id === selected)?.name : undefined;
  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    ...(isNew ? [{ label: t("page.crumbNew") }] : selectedName ? [{ label: selectedName, mono: true }] : []),
  ];

  let right: React.ReactNode;
  if (isNew) {
    right = (
      <SkillEditor
        key={NEW_SKILL_ID}
        skill={null}
        tab={tab}
        onTab={(k) => go(NEW_SKILL_ID, k, "replace")}
        onCreated={openCreated}
        onDeleted={() => go(null)}
        onCancelNew={() => go(null, tab, "replace")}
        handleRef={editorRef}
      />
    );
  } else if (selected) {
    right = (
      <SelectedSkill
        id={selected}
        tab={tab}
        onTab={(k) => go(selected, k, "replace")}
        onCreated={openCreated}
        onDeleted={() => go(null, tab, "replace")}
        handleRef={editorRef}
      />
    );
  } else if (skillsQ.data && skillsQ.data.length === 0) {
    right = (
      <div>
        <EmptyState
          icon="Sparkles"
          title={t("page.empty.title")}
          body={t("page.empty.body")}
          cta={t("page.empty.create")}
          onCta={() => go(NEW_SKILL_ID, "config")}
        />
        <div style={s.emptyActions}>
          <Button kind="ghost" icon="Upload" onClick={() => setImporting(true)}>
            {t("page.empty.import")}
          </Button>
        </div>
      </div>
    );
  } else if (skillsQ.data) {
    right = <EmptyState icon="Sparkles" title={t("page.selectPrompt.title")} body={t("page.selectPrompt.body")} />;
  }

  return (
    <AppShell crumb={crumb}>
      {pending && (
        <UnsavedChangesDialog
          name={isNew ? null : (selectedName ?? null)}
          canSave={editorRef.current?.canSave() ?? false}
          saving={savingForLeave}
          onSave={leaveWithSave}
          onDiscard={leaveWithDiscard}
          onStay={() => setPending(null)}
        />
      )}
      {importing && (
        <ImportSkillModal
          onClose={() => setImporting(false)}
          onSaved={(skill) => {
            setImporting(false);
            openCreated(skill);
          }}
        />
      )}
      <div style={s.page}>
        <SkillsListView
          skills={skillsQ.data}
          isLoading={skillsQ.isLoading}
          error={skillsQ.error}
          onRetry={() => skillsQ.refetch()}
          selectedId={isNew ? null : selected}
          onSelect={(id) => id !== selected && guard(() => go(id))}
          onToggle={(id, enabled) => toggle.mutate({ id, patch: { enabled } })}
          onCreate={() => !isNew && guard(() => go(NEW_SKILL_ID, "config"))}
          onImport={() => guard(() => setImporting(true))}
        />
        <div style={s.right}>{right}</div>
      </div>
    </AppShell>
  );
}

/** Loads the selected skill, then renders the editor keyed by id (fresh draft per skill). */
function SelectedSkill({
  id,
  tab,
  onTab,
  onCreated,
  onDeleted,
  handleRef,
}: {
  id: string;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  onCreated: (skill: Skill) => void;
  onDeleted: () => void;
  handleRef: React.Ref<SkillEditorHandle>;
}) {
  const t = useTranslations("skills");
  const { data: skill, error, refetch } = useSkill(id);

  if (!skill && error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return notFound ? (
      <EmptyState icon="Sparkles" title={t("page.notFound.title")} body={t("page.notFound.body")} />
    ) : (
      <ErrorState title={t("page.loadSkillError")} body={error.message} onRetry={() => refetch()} />
    );
  }
  if (!skill) {
    return (
      <div style={s.loading} aria-busy="true">
        <Skeleton height={24} width={240} />
        <Skeleton height={320} />
      </div>
    );
  }
  return (
    <SkillEditor
      key={id}
      skill={skill}
      tab={tab}
      onTab={onTab}
      onCreated={onCreated}
      onDeleted={onDeleted}
      onCancelNew={onDeleted}
      handleRef={handleRef}
    />
  );
}
