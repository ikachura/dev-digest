/* SkillEditor — right side of the Skills page: header (icon, mono name, type
   badge, vN) + Config · Context · Preview · Versions. Owns the draft so Preview renders
   unsaved edits too. New skills are added in AddSkillModal, not here.
   Keyed by skill id in the parent, so switching skills resets the draft —
   the parent asks first through `handleRef` (dirty? save? discard?). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Tabs } from "@devdigest/ui";
import type { Skill, SkillVersion } from "@devdigest/shared";
import { useDeleteSkill, useRestoreSkillVersion, useUpdateSkill } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { ConfirmDialog } from "../../../../components/confirm-dialog";
import { SkillTypeBadge, TYPE_COLORS } from "../../../../components/skills/SkillTypeBadge";
import { SKILL_TABS, type SkillTab } from "../../constants";
import { errorCode, validateSkillInput } from "../../helpers";
import { useSkillErrorMessage } from "../../useSkillErrorMessage";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab";
import { InjectionBanner } from "../InjectionBanner";
import { PreviewTab } from "./_components/PreviewTab";
import { VersionsTab } from "./_components/VersionsTab";
import { draftPatch, isDirty, sameAsSkill, toDraft, type SkillDraft } from "./helpers";
import { s } from "./styles";

/** What the page needs to guard navigation away from unsaved edits. */
export interface SkillEditorHandle {
  isDirty: () => boolean;
  canSave: () => boolean;
  /** Saves the draft; resolves false if invalid or the request failed. */
  save: () => Promise<boolean>;
  /** Drops the draft back to the saved skill (stays on the page). */
  discard: () => void;
}

export function SkillEditor({
  skill,
  tab,
  onTab,
  onDeleted,
  handleRef,
}: {
  skill: Skill;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  onDeleted: () => void;
  handleRef?: React.Ref<SkillEditorHandle>;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const errorMessage = useSkillErrorMessage();

  const base = React.useMemo(() => toDraft(skill), [skill]);
  const [draft, setDraft] = React.useState<SkillDraft>(base);

  const update = useUpdateSkill({ inlineErrors: true });
  const toggle = useUpdateSkill();
  const del = useDeleteSkill();
  const saveMutation = update;

  const dirty = isDirty(draft, base);
  const { valid, nameProblem, missing } = validateSkillInput(draft);
  const canSave = valid && dirty;

  const saveError = saveMutation.error;
  const nameTaken = errorCode(saveError) === "skill_name_taken";
  const nameError = nameProblem ? t(`config.nameProblems.${nameProblem}`) : nameTaken ? errorMessage(saveError) : null;
  const otherError = saveError && !nameTaken ? errorMessage(saveError) : null;

  const onDraft = (patch: Partial<SkillDraft>) => {
    if (saveMutation.error) saveMutation.reset();
    setDraft((d) => ({ ...d, ...patch }));
  };

  const save = async (): Promise<boolean> => {
    if (!canSave) return false;
    try {
      const saved = await update.mutateAsync({ id: skill.id, patch: draftPatch(draft, base) });
      setDraft(toDraft(saved));
      toast.success(t("config.savedToast", { name: saved.name, version: saved.version }));
      return true;
    } catch {
      return false; // error is on the mutation → shown inline in Config
    }
  };
  const onSave = () => void save();

  React.useImperativeHandle(handleRef, () => ({
    isDirty: () => dirty,
    canSave: () => canSave,
    save,
    discard: () => {
      saveMutation.reset();
      setDraft(base);
    },
  }));

  // Restore = the server saves that snapshot's body as a new version (history stays immutable).
  const restore = useRestoreSkillVersion();
  const [restoring, setRestoring] = React.useState<number | null>(null);
  // Asked in the app's ConfirmDialog: delete, or restore over unsaved edits.
  const [confirm, setConfirm] = React.useState<{ kind: "delete" } | { kind: "restore"; v: SkillVersion } | null>(null);

  const onRestore = (v: SkillVersion) => {
    // Same as the live skill: the server would not create a version, so just say so.
    if (sameAsSkill(v, skill)) {
      toast.info(t("versions.alreadyCurrent", { from: v.version, version: skill.version }));
      return;
    }
    if (dirty) return setConfirm({ kind: "restore", v });
    void doRestore(v);
  };
  const doRestore = async (v: SkillVersion) => {
    setConfirm(null);
    setRestoring(v.version);
    try {
      const saved = await restore.mutateAsync({ id: skill.id, version: v.version });
      saveMutation.reset();
      setDraft(toDraft(saved));
      toast.success(t("versions.restoredToast", { from: v.version, version: saved.version }));
    } catch {
      // the global error toast reports it
    } finally {
      setRestoring(null);
    }
  };

  const onDiscard = () => {
    saveMutation.reset();
    setDraft(base);
  };

  const onDelete = () => {
    del.reset();
    setConfirm({ kind: "delete" });
  };
  const doDelete = () => {
    del.mutate(skill.id, {
      onSuccess: () => {
        setConfirm(null);
        toast.success(t("config.deletedToast", { name: skill.name }));
        onDeleted();
      },
    });
  };

  const headerType = skill.type;
  const tabs = SKILL_TABS.map((tb) => ({
    key: tb.key,
    label: t(tb.labelKey),
    icon: tb.icon,
  }));

  let body: React.ReactNode;
  // Context saves on its own and never touches the skill, so the Config draft stays.
  if (tab === "context") body = <ContextTab skillId={skill.id} />;
  else if (tab === "preview") body = <PreviewTab body={draft.body} />;
  else if (tab === "versions") body = (
      <VersionsTab
        skillId={skill.id}
        currentVersion={skill.version}
        restoring={restoring}
        onRestore={onRestore}
      />
    );
  else
    body = (
      <ConfigTab
        version={skill.version}
        draft={draft}
        onDraft={onDraft}
        dirty={dirty}
        canSave={canSave}
        missing={missing}
        saving={saveMutation.isPending}
        nameError={nameError}
        error={otherError}
        enabled={skill.enabled}
        onEnabled={(enabled) => toggle.mutate({ id: skill.id, patch: { enabled } })}
        onSave={onSave}
        onDiscard={onDiscard}
        onDelete={onDelete}
        deleting={del.isPending}
      />
    );

  return (
    <div style={s.wrap}>
      <InjectionBanner flags={skill.injection_flags ?? []} skillName={skill.name} />
      <div style={s.header}>
        <Icon.Sparkles size={18} style={{ color: TYPE_COLORS[headerType].color }} aria-hidden />
        <h1 className="mono" style={s.h1}>
          {skill.name}
        </h1>
        <SkillTypeBadge type={headerType}>{t(`types.${headerType}`)}</SkillTypeBadge>
        <Badge mono color="var(--text-secondary)">
          {t("editor.version", { version: skill.version })}
        </Badge>
        {(skill.injection_flags?.length ?? 0) > 0 && (
          <Badge color="var(--crit)" bg="color-mix(in srgb, var(--crit) 14%, transparent)" icon="AlertOctagon">
            {t("injection.badge")}
          </Badge>
        )}
      </div>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(k) => onTab(k as SkillTab)} pad="0 24px" />
      </div>
      <div style={s.body}>{body}</div>
      {confirm?.kind === "delete" && (
        <ConfirmDialog
          title={t("config.deleteTitle")}
          body={t("config.deleteConfirm", { name: skill.name, count: skill.agent_count ?? 0 })}
          confirmLabel={del.isPending ? t("config.deleting") : t("config.delete")}
          danger
          pending={del.isPending}
          error={del.error ? errorMessage(del.error) : null}
          onCancel={() => setConfirm(null)}
          onConfirm={doDelete}
        />
      )}
      {confirm?.kind === "restore" && (
        <ConfirmDialog
          title={t("versions.restoreDirtyTitle", { version: confirm.v.version })}
          body={t("versions.restoreDirtyConfirm", { version: confirm.v.version })}
          confirmLabel={t("versions.restoreDiscard")}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => void doRestore(confirm.v)}
        />
      )}
    </div>
  );
}
