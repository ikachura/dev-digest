/* SkillsTab — which workspace skills an agent uses, and in what order (M2).
   Enabled (linked) skills first in prompt order, unlinked below alphabetically.
   Every change autosaves the full ordered list (see useSkillOrder). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Skeleton, TextInput, Icon } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useSkills } from "../../../../../../../lib/hooks/skills";
import { useAgentSkills } from "../../../../../../../lib/hooks/agents";
import { SkillRow } from "./_components/SkillRow";
import { useSkillOrder } from "./useSkillOrder";
import { filterSkills, linkedIds, splitSkills } from "./helpers";
import { SKELETON_ROWS } from "./constants";
import { s } from "./styles";

const NO_SKILLS: readonly Skill[] = [];

export function SkillsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const skillsQ = useSkills();
  const linksQ = useAgentSkills(agentId);
  const [query, setQuery] = React.useState("");

  const skills = skillsQ.data ?? NO_SKILLS;
  const savedIds = React.useMemo(() => linkedIds(linksQ.data ?? []), [linksQ.data]);
  const order = useSkillOrder(agentId, savedIds, skills);

  const { enabled, unlinked } = splitSkills(skills, order.enabledIds);
  const filtering = query.trim() !== "";
  const shownEnabled = filterSkills(enabled, query);
  const shownUnlinked = filterSkills(unlinked, query);

  const loading = skillsQ.isLoading || linksQ.isLoading;
  // A failed background refetch keeps showing the cached list; only block without data.
  const error = (!skillsQ.data && skillsQ.error) || (!linksQ.data && linksQ.error) || null;

  let body: React.ReactNode;
  if (error) {
    body = (
      <ErrorState
        title={t("skills.loadErrorTitle")}
        body={error.message}
        onRetry={() => {
          if (skillsQ.isError) skillsQ.refetch();
          if (linksQ.isError) linksQ.refetch();
        }}
      />
    );
  } else if (loading) {
    body = (
      <div style={s.list} aria-busy="true" aria-label={t("skills.loading")}>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} style={s.skeletonRow}>
            <Skeleton height={16} width={i % 2 ? "55%" : "70%"} />
          </div>
        ))}
      </div>
    );
  } else if (skills.length === 0) {
    body = (
      <EmptyState
        icon="Sparkles"
        title={t("skills.emptyTitle")}
        body={
          <>
            {t("skills.emptyBody")}{" "}
            <Link href="/skills" style={s.emptyLink}>
              {t("skills.emptyLink")}
            </Link>
          </>
        }
      />
    );
  } else if (shownEnabled.length + shownUnlinked.length === 0) {
    body = <div style={s.noMatches}>{t("skills.noMatches", { query: query.trim() })}</div>;
  } else {
    body = (
      <div style={s.list} role="list" aria-label={t("skills.listLabel")}>
        {shownEnabled.map((sk) => (
          <div role="listitem" key={sk.id}>
            <SkillRow
              skill={sk}
              checked
              position={enabled.indexOf(sk) + 1}
              onToggle={(c) => order.toggle(sk.id, c)}
              reorder={{
                disabled: filtering,
                dragging: order.drag.activeId === sk.id,
                handleRef: order.registerHandle(sk.id),
                onMove: (d) => order.move(sk.id, d),
                onDragStart: () => order.drag.start(sk.id),
                onDragOver: () => order.drag.over(sk.id),
                onDragEnd: order.drag.end,
              }}
            />
          </div>
        ))}
        {shownUnlinked.map((sk) => (
          <div role="listitem" key={sk.id}>
            <SkillRow skill={sk} checked={false} onToggle={(c) => order.toggle(sk.id, c)} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        {!loading && !error && (
          <Badge color="var(--accent-text)" bg="var(--accent-bg)">
            {t("skills.enabledCount", { linked: enabled.length, total: skills.length })}
          </Badge>
        )}
        <div style={s.filter}>
          <TextInput
            value={query}
            onChange={setQuery}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterPlaceholder")}
            suffix={<Icon.Search size={14} style={{ color: "var(--text-muted)" }} />}
          />
        </div>
      </div>
      <p style={s.hint}>{filtering ? t("skills.filterHint") : t("skills.orderHint")}</p>
      {body}
      <div aria-live="polite" style={s.srOnly}>
        {order.announcement}
      </div>
    </div>
  );
}
