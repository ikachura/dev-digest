/* SkillEditor — right side of the Skills page: header (icon, mono name, type
   badge, vN) + Config · Preview · Versions. Owns the draft so Preview renders
   unsaved edits too. `skill = null` is create mode (Config + Preview only).
   Keyed by skill id in the parent, so switching skills resets the draft —
   the parent asks first through `handleRef` (dirty? save? discard?). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Tabs } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill, useDeleteSkill, useUpdateSkill } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { SkillTypeBadge, TYPE_COLORS } from "../../../../components/skills/SkillTypeBadge";
import { SKILL_TABS, type SkillTab } from "../../constants";
import { errorCode, validateSkillInput } from "../../helpers";
import { useSkillErrorMessage } from "../../useSkillErrorMessage";
import { ConfigTab } from "./_components/ConfigTab";
import { PreviewTab } from "./_components/PreviewTab";
import { VersionsTab } from "./_components/VersionsTab";
import { draftPatch, isDirty, toDraft, type SkillDraft } from "./helpers";
import { s } from "./styles";

/** What the page needs to guard navigation away from unsaved edits. */
export interface SkillEditorHandle {
  isDirty: () => boolean;
  canSave: () => boolean;
  /** Saves (or creates) the draft; resolves false if invalid or the request failed. */
  save: () => Promise<boolean>;
  /** Drops the draft back to the saved skill (stays on the page). */
  discard: () => void;
}

export function SkillEditor({
  skill,
  tab,
  onTab,
  onCreated,
  onDeleted,
  onCancelNew,
  handleRef,
}: {
  skill: Skill | null;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  onCreated: (skill: Skill) => void;
  onDeleted: () => void;
  onCancelNew: () => void;
  handleRef?: React.Ref<SkillEditorHandle>;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const errorMessage = useSkillErrorMessage();
  const isNew = skill === null;

  const base = React.useMemo(() => toDraft(skill), [skill]);
  const [draft, setDraft] = React.useState<SkillDraft>(base);
  const [newEnabled, setNewEnabled] = React.useState(true);

  const create = useCreateSkill();
  const update = useUpdateSkill({ inlineErrors: true });
  const toggle = useUpdateSkill();
  const del = useDeleteSkill();
  const saveMutation = isNew ? create : update;

  const dirty = isDirty(draft, base);
  const { valid, nameInvalid } = validateSkillInput(draft);
  const canSave = valid && (isNew || dirty);

  const saveError = saveMutation.error;
  const nameTaken = errorCode(saveError) === "skill_name_taken";
  const nameError = nameInvalid ? t("config.nameInvalid") : nameTaken ? errorMessage(saveError) : null;
  const otherError = saveError && !nameTaken ? errorMessage(saveError) : del.error ? errorMessage(del.error) : null;

  const onDraft = (patch: Partial<SkillDraft>) => {
    if (saveMutation.error) saveMutation.reset();
    setDraft((d) => ({ ...d, ...patch }));
  };

  const save = async (): Promise<boolean> => {
    if (!canSave) return false;
    try {
      if (isNew) {
        const created = await create.mutateAsync({ ...draft, enabled: newEnabled, source: "manual" });
        toast.success(t("config.createdToast", { name: created.name }));
        onCreated(created);
      } else {
        const saved = await update.mutateAsync({ id: skill.id, patch: draftPatch(draft, base) });
        setDraft(toDraft(saved));
        toast.success(t("config.savedToast", { name: saved.name, version: saved.version }));
      }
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

  const onDiscard = () => {
    if (isNew) return onCancelNew();
    saveMutation.reset();
    setDraft(base);
  };

  const onDelete = () => {
    if (!skill) return;
    const msg = t("config.deleteConfirm", { name: skill.name, count: skill.agent_count ?? 0 });
    if (!window.confirm(msg)) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("config.deletedToast", { name: skill.name }));
        onDeleted();
      },
    });
  };

  const headerType = skill?.type ?? draft.type;
  const tabs = SKILL_TABS.filter((tb) => !isNew || tb.key !== "versions").map((tb) => ({
    key: tb.key,
    label: t(tb.labelKey),
    icon: tb.icon,
  }));

  let body: React.ReactNode;
  if (tab === "preview") body = <PreviewTab body={draft.body} />;
  else if (tab === "versions" && skill) body = <VersionsTab skillId={skill.id} currentVersion={skill.version} />;
  else
    body = (
      <ConfigTab
        isNew={isNew}
        version={skill?.version}
        draft={draft}
        onDraft={onDraft}
        dirty={dirty}
        canSave={canSave}
        saving={saveMutation.isPending}
        nameError={nameError}
        error={otherError}
        enabled={skill ? skill.enabled : newEnabled}
        onEnabled={(enabled) => (skill ? toggle.mutate({ id: skill.id, patch: { enabled } }) : setNewEnabled(enabled))}
        onSave={onSave}
        onDiscard={onDiscard}
        onDelete={skill ? onDelete : undefined}
        deleting={del.isPending}
      />
    );

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <Icon.Sparkles size={18} style={{ color: TYPE_COLORS[headerType].color }} aria-hidden />
        <h1 className="mono" style={s.h1}>
          {skill ? skill.name : t("editor.newTitle")}
        </h1>
        <SkillTypeBadge type={headerType}>{t(`types.${headerType}`)}</SkillTypeBadge>
        {skill && (
          <Badge mono color="var(--text-secondary)">
            {t("editor.version", { version: skill.version })}
          </Badge>
        )}
      </div>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(k) => onTab(k as SkillTab)} pad="0 24px" />
      </div>
      <div style={s.body}>{body}</div>
    </div>
  );
}
