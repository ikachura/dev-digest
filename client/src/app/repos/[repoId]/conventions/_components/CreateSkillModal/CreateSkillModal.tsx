/* CreateSkillModal — build a skill from accepted conventions. The user picks
   which accepted conventions go in (all checked by default), edits the name,
   description and the generated Markdown body, then "Create skill" saves it as
   type `convention`, source `extracted`. Cancel saves nothing. Saving again with
   another name / subset gives another skill. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, FormField, Modal, TextInput } from "@devdigest/ui";
import type { ConventionCandidate, Skill } from "@devdigest/shared";
// Runtime value: import the contract file directly (the barrel uses `.js` specifiers).
import { CreateConventionSkillBody, SkillName } from "@devdigest/shared/contracts/knowledge";
import { ApiError } from "@/lib/api";
import { useCreateConventionSkill } from "@/lib/hooks/conventions";
import { DEFAULT_SKILL_NAME } from "../../constants";
import { buildSkillBody } from "./helpers";
import { s } from "./styles";

export function CreateSkillModal({
  repoId,
  repoFullName,
  accepted,
  onClose,
  onCreated,
}: {
  repoId: string;
  repoFullName: string;
  /** The repo's accepted conventions (rejected / pending never reach the modal). */
  accepted: ConventionCandidate[];
  onClose: () => void;
  onCreated: (skill: Skill) => void;
}) {
  const t = useTranslations("conventions.modal");
  const tSkills = useTranslations("skills");
  const create = useCreateConventionSkill(repoId);
  const [name, setName] = React.useState(DEFAULT_SKILL_NAME);
  const [description, setDescription] = React.useState(() => t("defaultDescription", { repo: repoFullName }));
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(accepted.map((c) => c.id)));
  // null = follow the selection; a string = edited by hand.
  const [manualBody, setManualBody] = React.useState<string | null>(null);

  const chosen = accepted.filter((c) => selected.has(c.id));
  const generated = buildSkillBody(chosen, {
    title: t("bodyTitle", { repo: repoFullName }),
    intro: t("bodyIntro", { repo: repoFullName }),
    rules: t("bodyRules"),
    evidence: t("bodyEvidence"),
  });
  const body = manualBody ?? generated;

  const payload = { name, description, body, convention_ids: chosen.map((c) => c.id) };
  const valid = CreateConventionSkillBody.safeParse(payload).success;
  const nameInvalid = name !== "" && !SkillName.safeParse(name).success;
  const apiError = create.error instanceof ApiError ? create.error : null;
  const nameTaken = apiError?.code === "skill_name_taken";
  const nameError = nameInvalid ? t("nameInvalid") : nameTaken ? apiError.message : null;
  const saveError = create.error && !nameTaken ? create.error.message : null;

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const save = () => {
    if (!valid) return;
    create.mutate(payload, { onSuccess: onCreated });
  };

  return (
    <Modal
      width={780}
      title={t("title")}
      subtitle={t("subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button kind="primary" icon="Sparkles" onClick={save} disabled={!valid || create.isPending}>
            {create.isPending ? t("creating") : t("create")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div>
          <FormField
            label={t("name")}
            required
            hint={nameError ? <span role="alert" style={s.error}>{nameError}</span> : t("nameHint")}
          >
            <TextInput
              mono
              value={name}
              onChange={(v) => {
                create.reset();
                setName(v);
              }}
              aria-label={t("name")}
              aria-invalid={nameError ? true : undefined}
            />
          </FormField>
          <FormField label={t("description")} hint={t("descriptionHint")}>
            <TextInput value={description} onChange={setDescription} aria-label={t("description")} />
          </FormField>
          <div style={s.typeRow}>
            <span>{t("type")}</span>
            <Badge mono>{tSkills("types.convention")}</Badge>
            <Badge>{tSkills("sources.extracted")}</Badge>
          </div>
        </div>

        <div>
          <div style={s.sectionTitle}>{t("conventions")}</div>
          <div style={s.list} role="group" aria-label={t("conventions")}>
            {accepted.map((c) => (
              <Checkbox key={c.id} checked={selected.has(c.id)} onChange={(on) => toggle(c.id, on)} label={c.rule} />
            ))}
          </div>
          {chosen.length === 0 && <div style={s.muted}>{t("noneSelected")}</div>}
        </div>

        <div>
          <div style={s.bodyHead}>
            <div style={s.sectionTitle}>{t("body")}</div>
            {manualBody !== null && (
              <button type="button" style={s.link} onClick={() => setManualBody(null)}>
                {t("regenerate")}
              </button>
            )}
          </div>
          <textarea
            className="mono"
            aria-label={t("body")}
            value={body}
            onChange={(e) => setManualBody(e.target.value)}
            style={s.textarea}
          />
          {manualBody !== null && <div style={s.muted}>{t("bodyEdited")}</div>}
        </div>

        {saveError && (
          <div role="alert" style={s.error}>
            {saveError}
          </div>
        )}
      </div>
    </Modal>
  );
}
