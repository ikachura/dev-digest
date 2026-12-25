/* AppShell.tsx — thin orchestrator: wires @devdigest/ui AppFrame to the command
   palette, shortcuts help, global keyboard shortcuts, the shell context and the
   remove-repo confirmation (the app's ConfirmDialog).
   All concerns live in ./hooks; overlay open/close is local view state. */
"use client";

import React from "react";
import { AppFrame, CommandPalette, ShortcutsHelp, type Crumb } from "@devdigest/ui";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "../confirm-dialog";
import { useGlobalShortcuts, useRemoveRepo, useShellCommands, useShellContext } from "./hooks";

interface AppShellProps {
  children: React.ReactNode;
  crumb?: Crumb[];
  /** False on views that only read saved data: loading the PR list for the sidebar
      badge syncs it from GitHub. The badge then shows the last loaded number, if any. */
  syncPulls?: boolean;
}

export function AppShell({ children, crumb, syncPulls = true }: AppShellProps) {
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const openPalette = React.useCallback(() => setPaletteOpen(true), []);
  const closePalette = React.useCallback(() => setPaletteOpen(false), []);
  const openHelp = React.useCallback(() => setHelpOpen(true), []);
  const closeHelp = React.useCallback(() => setHelpOpen(false), []);

  useGlobalShortcuts({ onOpenPalette: openPalette, onOpenHelp: openHelp });
  const commands = useShellCommands();
  const t = useTranslations("shell.removeRepo");
  const removeRepo = useRemoveRepo();
  const ctx = useShellContext({
    onOpenCommandPalette: openPalette,
    onRemoveRepo: removeRepo.request,
    syncPulls,
  });

  return (
    <>
      <AppFrame ctx={ctx} crumb={crumb}>
        {children}
      </AppFrame>
      <CommandPalette open={paletteOpen} commands={commands} onClose={closePalette} />
      <ShortcutsHelp open={helpOpen} onClose={closeHelp} />
      {removeRepo.pending && (
        <ConfirmDialog
          title={t("title")}
          body={t.rich("body", {
            name: removeRepo.targetName ?? t("fallbackName"),
            b: (c) => <b className="mono">{c}</b>,
          })}
          confirmLabel={removeRepo.isPending ? t("removing") : t("confirmButton")}
          danger
          pending={removeRepo.isPending}
          error={removeRepo.error}
          onCancel={removeRepo.cancel}
          onConfirm={removeRepo.confirm}
        />
      )}
    </>
  );
}
