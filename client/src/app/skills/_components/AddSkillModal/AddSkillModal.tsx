/* AddSkillModal — the one way to add a skill: three tabs, Manual (typed by
   hand, source "manual"), From file (.md, or .zip with a SKILL.md) and Import
   from URL (one .md fetched by the server); both imports save as "imported_url". Each tab keeps its own input while you
   switch. Nothing is saved until "Create skill"; Cancel / × / Esc save nothing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Tabs } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { errorCode, validateSkillInput } from "../../helpers";
import { useSkillErrorMessage } from "../../useSkillErrorMessage";
import { FilePanel } from "./_components/FilePanel";
import { UrlPanel } from "./_components/UrlPanel";
import { WritePanel } from "./_components/WritePanel";
import { ADD_SKILL_MODAL_WIDTH, ADD_SKILL_TABS, type AddSkillTab } from "./constants";
import { useFileDraft } from "./hooks/useFileDraft";
import { useUrlDraft } from "./hooks/useUrlDraft";
import type { SkillInputDraft } from "./types";
import { s } from "./styles";

const EMPTY: SkillInputDraft = { name: "", description: "", type: "custom", body: "" };

export function AddSkillModal({ onClose, onCreated }: { onClose: () => void; onCreated: (skill: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const errorMessage = useSkillErrorMessage();
  const create = useCreateSkill();
  const [tab, setTab] = React.useState<AddSkillTab>("write");
  const [written, setWritten] = React.useState<SkillInputDraft>(EMPTY);
  const file = useFileDraft();
  const url = useUrlDraft();
  const imported = tab === "file" ? file : tab === "url" ? url : null;

  // Visible height of the modal body on the Manual tab (capped by the modal's max
  // height, so the import tabs never scroll into empty space).
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [manualHeight, setManualHeight] = React.useState<number>();
  React.useLayoutEffect(() => {
    if (tab !== "write") return;
    // Rounded down: clientHeight rounds a fractional height (92% of the window)
    // up, and half a pixel too much shows a pointless scrollbar on the import tabs.
    const measure = () => {
      const box = rootRef.current?.parentElement;
      if (box) setManualHeight(Math.floor(box.getBoundingClientRect().height));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // What "Create skill" would save on the active tab (null: no file parsed yet).
  const input = imported ? imported.input : written;
  const { valid, nameProblem, missing } = input
    ? validateSkillInput(input)
    : { valid: false, nameProblem: null, missing: [] };
  const nameTaken = errorCode(create.error) === "skill_name_taken";
  const nameError = nameProblem ? t(`config.nameProblems.${nameProblem}`) : nameTaken ? errorMessage(create.error) : null;
  const saveError = create.error && !nameTaken ? errorMessage(create.error) : null;
  // Only explain a disabled button once something was entered on the Write tab.
  const showMissing = !imported && missing.length > 0 && JSON.stringify(written) !== JSON.stringify(EMPTY);

  const switchTab = (k: string) => {
    create.reset();
    setTab(k as AddSkillTab);
  };

  const save = () => {
    if (!input || !valid) return;
    create.mutate(
      { ...input, source: imported ? "imported_url" : "manual" },
      {
        onSuccess: (skill) => {
          toast.success(t(imported ? "import.savedToast" : "config.createdToast", { name: skill.name }));
          onCreated(skill);
        },
      },
    );
  };

  const tabs = ADD_SKILL_TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));

  return (
    <Modal
      width={ADD_SKILL_MODAL_WIDTH}
      title={t("add.title")}
      subtitle={t("add.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {showMissing && (
            <span role="status" style={s.missing}>
              {t("config.missing", { fields: missing.map((f) => t(`config.${f}`)).join(", ") })}
            </span>
          )}
          <Button kind="secondary" onClick={onClose}>
            {t("add.cancel")}
          </Button>
          <Button kind="primary" icon="Check" onClick={save} disabled={!valid || create.isPending}>
            {create.isPending ? t("add.creating") : t("add.create")}
          </Button>
        </div>
      }
    >
      {/* The Manual tab is the tallest; the import tabs keep its height so the
          modal does not shrink and grow while switching tabs. */}
      <div ref={rootRef} style={s.root(tab === "write" ? undefined : manualHeight)}>
        <div style={s.tabs}>
          <Tabs tabs={tabs} value={tab} onChange={switchTab} pad="0 24px" />
        </div>
        <div style={s.body}>
          {/* All tabs stay mounted so switching keeps what was typed / picked. */}
          <div hidden={tab !== "write"}>
            <WritePanel
              value={written}
              onChange={(p) => {
                create.reset();
                setWritten((w) => ({ ...w, ...p }));
              }}
              nameError={tab === "write" ? nameError : null}
            />
          </div>
          <div hidden={tab !== "file"}>
            <FilePanel
              draft={file}
              nameError={tab === "file" ? nameError : null}
              onMeta={(p) => {
                create.reset();
                if (file.meta) file.setMeta({ ...file.meta, ...p });
              }}
            />
          </div>
          <div hidden={tab !== "url"}>
            <UrlPanel
              draft={url}
              nameError={tab === "url" ? nameError : null}
              onMeta={(p) => {
                create.reset();
                if (url.meta) url.setMeta({ ...url.meta, ...p });
              }}
            />
          </div>
          {saveError && (
            <div role="alert" style={s.error}>
              {saveError}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
