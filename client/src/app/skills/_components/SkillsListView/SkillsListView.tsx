/* SkillsListView — left column of the Skills page: title, "Add Skill" menu
   (Create / Import file), search, and the skill cards. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, ErrorState, Icon, Skeleton, TextInput } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillCard } from "../SkillCard";
import { filterSkills } from "./helpers";
import { s } from "./styles";

export function SkillsListView({
  skills,
  isLoading,
  error,
  onRetry,
  selectedId,
  onSelect,
  onToggle,
  onCreate,
  onImport,
}: {
  skills: readonly Skill[] | undefined;
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onCreate: () => void;
  onImport: () => void;
}) {
  const t = useTranslations("skills");
  const [query, setQuery] = React.useState("");
  const shown = filterSkills(skills ?? [], query);

  let body: React.ReactNode;
  if (error && !skills) {
    body = <ErrorState title={t("page.loadErrorTitle")} body={error.message} onRetry={onRetry} />;
  } else if (isLoading || !skills) {
    body = (
      <div style={s.list} aria-busy="true" aria-label={t("page.loading")}>
        <Skeleton height={112} />
        <Skeleton height={112} />
        <Skeleton height={112} />
      </div>
    );
  } else if (skills.length === 0) {
    body = <p style={s.note}>{t("page.listEmpty")}</p>;
  } else if (shown.length === 0) {
    body = <p style={s.note}>{t("page.noMatches", { query: query.trim() })}</p>;
  } else {
    body = (
      <ul style={s.list} aria-label={t("page.listLabel")}>
        {shown.map((sk) => (
          <li key={sk.id}>
            <SkillCard
              skill={sk}
              active={sk.id === selectedId}
              onSelect={() => onSelect(sk.id)}
              onToggle={(enabled) => onToggle(sk.id, enabled)}
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div style={s.column}>
      <div style={s.top}>
        <div style={s.titleRow}>
          <h1 style={s.h1}>{t("page.heading")}</h1>
          <Dropdown
            width={190}
            align="right"
            trigger={
              <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.create"), icon: "Edit", onClick: onCreate },
              { label: t("page.menu.importFile"), icon: "Upload", onClick: onImport },
            ]}
          />
        </div>
        <TextInput
          value={query}
          onChange={setQuery}
          placeholder={t("page.searchPlaceholder")}
          aria-label={t("page.searchPlaceholder")}
          suffix={<Icon.Search size={14} style={{ color: "var(--text-muted)" }} />}
        />
      </div>
      {body}
    </div>
  );
}
