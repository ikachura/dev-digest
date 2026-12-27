/* /agents/:id — Agent Editor (A2, L03). Left agent list + Config editor
   (model + system prompt). Tab state lives in ?tab=. Ported from
   screen_agents.jsx. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Button, Dropdown, ErrorState, Skeleton, Icon, Badge } from "@devdigest/ui";
import { AppShell } from "../../../components/app-shell";
import { AgentCard } from "../_components/AgentCard";
import { CreateAgentModal } from "../_components/CreateAgentModal";
import { AgentEditor } from "./_components/AgentEditor";
import { useAgents, useAgent, useUpdateAgent } from "../../../lib/hooks/agents";
import { ApiError } from "../../../lib/api";
import { neighbourAfterDelete } from "./helpers";
import { useRevealOnLoad } from "../../../lib/use-reveal-on-load";

const VALID_TABS = ["config", "skills", "context", "evals", "stats", "ci"];

/* Opening another agent changes the dynamic segment, so Next remounts this page
   and the sidebar list would jump back to the top. Its scroll position is kept
   here, outside the component, and restored on mount. */
let sidebarScrollTop = 0;

/* The last agent opened by a click in the sidebar. Such a click remounts this
   page too, but must not scroll / flash the card the user just clicked. */
let sidebarClick: { id: string; at: number } | null = null;
const SIDEBAR_CLICK_WINDOW_MS = 3000;

export default function AgentEditorPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { id } = params;

  const { data: agents } = useAgents();
  const { data: agent, isLoading, isError, error, refetch } = useAgent(id);
  const update = useUpdateAgent();
  const [creating, setCreating] = React.useState(false);
  const listRef = React.useRef<HTMLDivElement>(null);
  const hasAgents = (agents?.length ?? 0) > 0;
  React.useLayoutEffect(() => {
    if (hasAgents && listRef.current) listRef.current.scrollTop = sidebarScrollTop;
  }, [hasAgents]);
  const [fromSidebar] = React.useState(
    () => !!sidebarClick && sidebarClick.id === id && Date.now() - sidebarClick.at < SIDEBAR_CLICK_WINDOW_MS,
  );
  // Opening the page any other way (link, reload, after a delete) scrolls to the agent and flashes it.
  useRevealOnLoad(id, agents ? agents.map((a) => a.id).join() : null, !fromSidebar);

  const tab = VALID_TABS.includes(search.get("tab") ?? "") ? search.get("tab")! : "config";
  // The other parameters stay, so a tab change or another agent keeps the chosen period.
  const agentHref = React.useCallback(
    (agentId: string, nextTab: string) => {
      const sp = new URLSearchParams(search.toString());
      sp.set("tab", nextTab);
      return `/agents/${agentId}?${sp.toString()}`;
    },
    [search],
  );
  const setTab = (t: string) => router.replace(agentHref(id, t), { scroll: false });
  // The Stats and Evals tabs show saved data; the sidebar's PR list would sync from GitHub.
  const syncPulls = tab !== "stats" && tab !== "evals";

  const ids = React.useMemo(() => (agents ?? []).map((a) => a.id), [agents]);
  const openAgent = React.useCallback(
    (next: string | null) => router.replace(next ? agentHref(next, tab) : "/agents", { scroll: false }),
    [router, agentHref, tab],
  );
  // Deleting the open agent moves to its neighbour (or the agents list when none is left).
  const onDeleted = () => openAgent(neighbourAfterDelete(ids, id));
  // A URL for an agent that no longer exists (stale tab, bookmark) opens the first agent instead.
  const gone = isError && !!agents && !ids.includes(id);
  React.useEffect(() => {
    if (gone) openAgent(ids[0] ?? null);
  }, [gone, ids, openAgent]);

  const crumb = [
    { label: "Skills Lab" },
    { label: "Agents", href: "/agents" },
    { label: agent?.name ?? "Agent" },
  ];

  // Judge by the data first: isError is also true when only a refresh of the loaded agent failed.
  if (!gone && !agent && !isLoading) {
    return (
      <AppShell crumb={crumb} syncPulls={syncPulls}>
        <ErrorState
          fullScreen
          title="Couldn’t load this agent"
          body={error instanceof ApiError ? error.message : "The agent could not be loaded."}
          onRetry={() => refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb} syncPulls={syncPulls}>
      {creating && <CreateAgentModal onClose={() => setCreating(false)} />}
      <div style={{ display: "flex", height: "calc(100vh - 52px)" }}>
        {/* left: agent list */}
        <div
          style={{
            width: 320,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            background: "var(--bg-surface)",
          }}
        >
          <div style={{ padding: "16px 16px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              <h1 style={{ fontSize: 18, fontWeight: 700, flex: 1 }}>Agents</h1>
              <Dropdown
                width={210}
                align="right"
                trigger={
                  <Button kind="primary" size="sm" icon="Plus">
                    Add
                  </Button>
                }
                items={[{ label: "Create from scratch", icon: "Edit", onClick: () => setCreating(true) }]}
              />
            </div>
          </div>
          <div
            ref={listRef}
            onScroll={(e) => {
              sidebarScrollTop = e.currentTarget.scrollTop;
            }}
            style={{ flex: 1, overflow: "auto", padding: "0 12px 12px" }}
          >
            {(agents ?? []).map((a) => (
              <AgentCard
                key={a.id}
                ag={a}
                active={a.id === id}
                skillCount={a.skill_count}
                onClick={() => {
                  sidebarClick = { id: a.id, at: Date.now() };
                  router.push(agentHref(a.id, tab), { scroll: false });
                }}
                onToggle={(enabled) => update.mutate({ id: a.id, patch: { enabled } })}
              />
            ))}
          </div>
        </div>

        {/* editor */}
        {isLoading || !agent ? (
          <div style={{ flex: 1, padding: 28, display: "flex", flexDirection: "column", gap: 16 }}>
            <Skeleton height={24} width={240} />
            <Skeleton height={200} />
          </div>
        ) : (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 28px 0", flexShrink: 0 }}>
              <Icon.Cpu size={18} style={{ color: "var(--accent)" }} />
              <h1 style={{ fontSize: 18, fontWeight: 700 }}>{agent.name}</h1>
              <Badge color="var(--text-secondary)" mono>
                {agent.provider}/{agent.model}
              </Badge>
              {!agent.enabled && <Badge color="var(--text-muted)">disabled</Badge>}
              <div style={{ marginLeft: "auto" }}>
                <Button kind="secondary" size="sm" icon="GitPullRequest" onClick={() => router.push("/")}>
                  Run on a PR…
                </Button>
              </div>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
              <AgentEditor agent={agent} tab={tab} onTab={setTab} onDeleted={onDeleted} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
