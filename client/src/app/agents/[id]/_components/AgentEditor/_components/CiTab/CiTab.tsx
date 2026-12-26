/* CiTab — where this agent is installed in CI, its Fail CI on and its CI runs
   (SPEC-09). Exports go through the ExportWizard. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, SectionLabel } from "@devdigest/ui";
import type { Agent, CiInstallation } from "@devdigest/shared";
import { CiRunsState, CiRunsTable } from "@/components/ci-runs";
import { CI_RUNS_PAGE, useCiRuns } from "@/lib/hooks/ci-runs";
import { ExportWizard } from "./_components/ExportWizard";
import { FailOnField } from "./_components/FailOnField";
import { InstallationRow } from "./_components/InstallationRow";
import { s } from "./styles";

type WizardStart = Pick<React.ComponentProps<typeof ExportWizard>, "initial" | "update">;

/** "Update CI config": one installation keeps its repository; with several the user
    picks one, starting from the settings of the newest export. */
function updateStart(installations: CiInstallation[]): WizardStart {
  const newest = installations.reduce((a, b) => (Date.parse(b.installed_at) > Date.parse(a.installed_at) ? b : a));
  return {
    update: true,
    initial: {
      repo: installations.length === 1 ? newest.repo : null,
      triggers: newest.triggers,
      post_as: newest.post_as,
    },
  };
}

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const [limit, setLimit] = React.useState(CI_RUNS_PAGE);
  const [wizard, setWizard] = React.useState<WizardStart | null>(null);
  const query = useCiRuns(agent.id, limit);
  const installations = query.data?.installations ?? [];

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("tab.heading")}</h2>
        {query.data && (
          <Badge dot color="var(--ok)" bg="var(--ok-bg)">
            {t("tab.activeIn", { count: installations.filter((i) => i.active).length })}
          </Badge>
        )}
        <span style={s.spacer} />
        {installations.length > 0 && (
          <Button kind="secondary" icon="RefreshCw" onClick={() => setWizard(updateStart(installations))}>
            {t("tab.update")}
          </Button>
        )}
        <Button kind="primary" icon="Plus" onClick={() => setWizard({})}>
          {t("tab.add")}
        </Button>
      </div>

      <CiRunsState query={query}>
        {() => (
          <div style={s.list}>
            {installations.map((installation) => (
              <InstallationRow key={installation.id} installation={installation} />
            ))}
            <Button kind="ghost" icon="Plus" full style={s.addRepo} onClick={() => setWizard({})}>
              {t("tab.addRepo")}
            </Button>
          </div>
        )}
      </CiRunsState>

      <FailOnField agent={agent} />

      {query.data && (
        <section>
          <SectionLabel icon="Workflow">{t("runs.title")}</SectionLabel>
          <CiRunsTable
            runs={query.data.runs}
            hasInstallations={installations.length > 0}
            hasMore={query.data.has_more}
            loadingMore={query.isLoadingMore}
            onShowMore={() => setLimit((n) => n + CI_RUNS_PAGE)}
          />
        </section>
      )}

      {wizard && <ExportWizard agent={agent} {...wizard} onClose={() => setWizard(null)} />}
    </div>
  );
}
