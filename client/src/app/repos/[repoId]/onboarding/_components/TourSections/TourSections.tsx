/* TourSections — the five cards of the onboarding tour (SPEC-02). Texts of the model
   and of the repository are plain text: only `backticks` become code, so they cannot
   add an image, HTML or a link. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, IconBtn, MonoLink, type IconName } from "@devdigest/ui";
import type { Onboarding, OnboardingFact, OnboardingFile } from "@devdigest/shared";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { githubBlobUrl } from "@/lib/github-urls";
import { useToast } from "@/lib/toast";
import { s } from "./styles";

/** Order of the page and of its contents. */
export const SECTIONS = ["overview", "critical_paths", "commands", "reading_path", "first_tasks"] as const;
type SectionKey = (typeof SECTIONS)[number];

const ICONS: Record<SectionKey, IconName> = {
  overview: "Boxes",
  critical_paths: "Activity",
  commands: "Command",
  reading_path: "ListChecks",
  first_tasks: "Target",
};

export function sectionId(key: SectionKey): string {
  return `tour-${key}`;
}

export function TourSections({ tour, repoFullName }: { tour: Onboarding; repoFullName?: string }) {
  const urlOf = (path: string) =>
    tour.commit && repoFullName ? githubBlobUrl(repoFullName, tour.commit, path) : undefined;
  const hasText = (files: OnboardingFile[]) => files.some((f) => f.text);

  return (
    <>
      <Section name="overview" ai={tour.overview.text !== null}>
        <Overview overview={tour.overview} />
      </Section>
      <Section name="critical_paths" ai={hasText(tour.critical_paths)}>
        <Items name="critical_paths" tour={tour} items={tour.critical_paths}>
          {(file) => (
            <>
              <FileText file={file} />
              <OpenLink path={file.path} href={urlOf(file.path)} />
            </>
          )}
        </Items>
      </Section>
      <Section name="commands">
        <Items name="commands" tour={tour} items={tour.commands} numbered>
          {(command) => <Command command={command} />}
        </Items>
      </Section>
      <Section name="reading_path" ai={hasText(tour.reading_path)}>
        <Items name="reading_path" tour={tour} items={tour.reading_path} numbered>
          {(file) => <FileText file={file} href={urlOf(file.path)} />}
        </Items>
      </Section>
      <Section name="first_tasks" ai={hasText(tour.first_tasks)}>
        <Items name="first_tasks" tour={tour} items={tour.first_tasks}>
          {(file) => <FileText file={file} href={urlOf(file.path)} />}
        </Items>
      </Section>
    </>
  );
}

function Section({ name, ai, children }: { name: SectionKey; ai?: boolean; children: React.ReactNode }) {
  const t = useTranslations("onboarding");
  const id = sectionId(name);
  const I = Icon[ICONS[name]];
  return (
    <section id={id} aria-labelledby={`${id}-title`} style={s.card}>
      <div style={s.cardHeader}>
        <span style={s.cardIcon} aria-hidden="true">
          <I size={14} />
        </span>
        <h2 id={`${id}-title`} style={s.cardTitle}>
          {t(`sections.${name}`)}
        </h2>
        {ai && <Badge icon="Sparkles">{t("writtenByAi")}</Badge>}
      </div>
      {children}
    </section>
  );
}

function Overview({ overview }: { overview: Onboarding["overview"] }) {
  const t = useTranslations("onboarding.overview");
  if (overview.text !== null) {
    return (
      <>
        <p style={s.text}>
          <PlainText text={overview.text} />
        </p>
        {overview.diagram && <MermaidDiagram chart={overview.diagram} />}
      </>
    );
  }
  const facts: [string, string][] = [
    [t("dependencies"), overview.dependencies.join(", ") || t("none")],
    [t("folders"), overview.folders.join(", ") || t("none")],
    ...(overview.routes !== null ? [[t("routes"), String(overview.routes)] as [string, string]] : []),
  ];
  return (
    <dl style={s.facts}>
      {facts.map(([name, value]) => (
        <React.Fragment key={name}>
          <dt style={s.factName}>{name}</dt>
          <dd style={s.factValue}>{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

/** The rows of a section, or why there are none. */
function Items<T extends string | OnboardingFile>({
  name,
  tour,
  items,
  numbered,
  children,
}: {
  name: Exclude<SectionKey, "overview">;
  tour: Onboarding;
  items: T[];
  numbered?: boolean;
  children: (item: T) => React.ReactNode;
}) {
  const t = useTranslations("onboarding.empty");
  if (items.length === 0) {
    const missing = name !== "commands" && tour.missing.includes(name);
    return <p style={s.empty}>{missing ? t("missing") : t(name)}</p>;
  }
  const List = numbered ? "ol" : "ul";
  return (
    <List style={s.list}>
      {items.map((item, i) => (
        <li key={typeof item === "string" ? item : item.path} style={s.row}>
          {numbered && (
            <span style={s.number} aria-hidden="true">
              {i + 1}
            </span>
          )}
          {children(item)}
        </li>
      ))}
    </List>
  );
}

function FileText({ file, href }: { file: OnboardingFile; href?: string }) {
  const facts = useFactLines(file.fact);
  return (
    <div style={s.rowMain}>
      {href ? (
        <MonoLink href={href}>{file.path}</MonoLink>
      ) : (
        <span className="mono" style={s.path}>
          {file.path}
        </span>
      )}
      {file.text !== null ? (
        <div style={s.note}>
          <PlainText text={file.text} />
        </div>
      ) : (
        facts.map((line) => (
          <div key={line} style={s.note}>
            {line}
          </div>
        ))
      )}
    </div>
  );
}

/** What code found about a file, in words. */
function useFactLines(fact: OnboardingFact | null): string[] {
  const t = useTranslations("onboarding.fact");
  switch (fact?.kind) {
    case "entry":
      return [
        ...(fact.routes.length > 0 ? [t("routes", { list: fact.routes.join(", ") })] : []),
        ...(fact.crons.length > 0 ? [t("crons", { list: fact.crons.join(", ") })] : []),
      ];
    case "chain":
      return [t("chain", { list: fact.files.join(" → ") })];
    case "comment":
      return [t("comment", { line: fact.line, text: fact.text })];
    case "no_test":
      return [t("no_test")];
    default:
      return [];
  }
}

function OpenLink({ path, href }: { path: string; href?: string }) {
  const t = useTranslations("onboarding");
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={t("openFile", { path })} style={s.open}>
      {t("open")}
    </a>
  );
}

function Command({ command }: { command: string }) {
  const t = useTranslations("onboarding");
  const toast = useToast();
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(command);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };
  return (
    <>
      <span className="mono" style={{ ...s.rowMain, ...s.path }}>
        {command}
      </span>
      <IconBtn icon="Copy" label={t("copyCommand", { command })} onClick={copy} />
    </>
  );
}

function PlainText({ text }: { text: string }) {
  // Odd parts stand between backticks.
  return text.split(/`([^`\n]+)`/).map((part, i) =>
    i % 2 === 1 ? (
      <code key={i} className="mono" style={s.code}>
        {part}
      </code>
    ) : (
      part
    ),
  );
}
