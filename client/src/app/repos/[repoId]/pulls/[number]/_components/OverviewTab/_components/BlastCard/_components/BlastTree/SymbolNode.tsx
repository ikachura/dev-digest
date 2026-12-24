/* SymbolNode — one changed symbol of the tree: a one-line toggle row and, when
   open, its callers as file:line, then endpoint and cron chips. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, type IconName } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { INITIAL_CALLERS } from "../../constants";
import { callerLocation, callerUrl } from "../../helpers";
import { s } from "../../styles";
import { CallerLink } from "./CallerLink";

interface SymbolNodeProps {
  group: DownstreamImpact;
  label: string;
  files: string[];
  repoFullName: string | null;
  indexedSha: string | null | undefined;
  defaultOpen: boolean;
}

export function SymbolNode({ group, label, files, repoFullName, indexedSha, defaultOpen }: SymbolNodeProps) {
  const t = useTranslations("blast");
  const bodyId = React.useId();
  const [open, setOpen] = React.useState(defaultOpen);
  const [allCallers, setAllCallers] = React.useState(false);

  const total = group.callers_total ?? group.callers.length;
  const callers = allCallers ? group.callers : group.callers.slice(0, INITIAL_CALLERS);
  const declaredIn = t("declaredIn", { files: files.join(", ") });
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        title={declaredIn}
        style={s.symbolRow(open)}
        onClick={() => setOpen((v) => !v)}
      >
        <Chevron size={13} aria-hidden style={s.chevron} />
        <Icon.Code size={14} aria-hidden style={s.symbolIcon} />
        <span className="mono" style={s.symbolName}>
          {label}
        </span>{" "}
        <span style={s.callerCount}>{t("callerCount", { count: total })}</span>
      </button>
      {open && (
        <div id={bodyId} style={s.symbolBody}>
          {/* One group can merge the same name from several files — say which. */}
          {files.length > 1 && (
            <p style={{ ...s.muted, ...s.indented, overflowWrap: "anywhere" }}>{declaredIn}</p>
          )}
          <ul style={{ ...s.plainList, ...s.callers }}>
            {callers.map((c) => (
              <li key={`${callerLocation(c)}:${c.name}`} style={s.caller}>
                <span aria-hidden style={s.tick} />
                <Icon.CornerDownRight size={13} aria-hidden style={s.chevron} />
                <CallerLink location={callerLocation(c)} href={callerUrl(c, repoFullName, indexedSha)} />
              </li>
            ))}
          </ul>
          {group.callers.length > INITIAL_CALLERS && (
            <button
              type="button"
              style={{ ...s.textButton, marginLeft: 10 }}
              onClick={() => setAllCallers((v) => !v)}
            >
              {allCallers ? t("showFewerCallers") : t("showAllCallers", { count: group.callers.length })}
            </button>
          )}
          {total > group.callers.length && (
            <p style={{ ...s.muted, ...s.indented }}>{t("callersCapped", { shown: callers.length, total })}</p>
          )}
          <FactChips
            label={t("endpointsLabel")}
            facts={group.endpoints_affected}
            icon="Globe"
            color="var(--accent-text)"
            bg="var(--accent-bg)"
          />
          <FactChips
            label={t("cronsLabel")}
            facts={group.crons_affected}
            icon="Clock"
            color="var(--warn)"
            bg="var(--warn-bg)"
          />
        </div>
      )}
    </li>
  );
}

interface FactChipsProps {
  label: string;
  facts: string[];
  icon: IconName;
  color: string;
  bg: string;
}

function FactChips({ label, facts, icon, color, bg }: FactChipsProps) {
  if (facts.length === 0) return null;
  return (
    <ul aria-label={label} style={{ ...s.plainList, ...s.chips }}>
      {facts.map((fact) => (
        <li key={fact} style={{ maxWidth: "100%" }}>
          <Badge icon={icon} color={color} bg={bg} mono style={s.chip}>
            {fact}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
