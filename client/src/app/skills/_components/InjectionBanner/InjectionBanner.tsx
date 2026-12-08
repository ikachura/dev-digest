/* InjectionBanner — the compact red strip at the top of a flagged skill: one line
   saying it can't be linked to agents, and "Details" opening a modal with the full
   InjectionAlert (every suspicious line, why it was flagged). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal } from "@devdigest/ui";
import type { InjectionFlag } from "@devdigest/shared";
import { InjectionAlert, countHits } from "../InjectionAlert";
import { INJECTION_DETAILS_WIDTH } from "./constants";
import { s } from "./styles";

export function InjectionBanner({ flags, skillName }: { flags: InjectionFlag[]; skillName: string }) {
  const t = useTranslations("skills.injection");
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (flags.length === 0) return null;
  return (
    <>
      <div role="alert" style={s.strip} data-testid="injection-banner">
        <Icon.AlertOctagon size={15} style={s.icon} aria-hidden />
        <span style={s.title}>{t("banner.title")}</span>
        <span style={s.text}>{t("banner.text", { count: countHits(flags) })}</span>
        <Button kind="ghost" size="sm" iconRight="ChevronRight" onClick={() => setOpen(true)} style={s.details}>
          {t("banner.details")}
        </Button>
      </div>
      {open && (
        <Modal
          width={INJECTION_DETAILS_WIDTH}
          title={t("modal.title", { name: skillName })}
          subtitle={t("modal.subtitle")}
          onClose={() => setOpen(false)}
          footer={
            <div style={s.footer}>
              <Button kind="secondary" onClick={() => setOpen(false)}>
                {t("modal.close")}
              </Button>
            </div>
          }
        >
          <div style={s.modalBody}>
            <InjectionAlert flags={flags} context="editor" />
          </div>
        </Modal>
      )}
    </>
  );
}
