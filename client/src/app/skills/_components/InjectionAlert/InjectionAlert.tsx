/* InjectionAlert — red error block for a skill body that trips the
   prompt-injection check: what it means (the skill can be saved and edited, but
   not linked to an agent or sent to a review) and each suspicious line with the
   rules it trips, numbered when there are several. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { InjectionFlag } from "@devdigest/shared";
import { byLine, countHits } from "./helpers";
import { s } from "./styles";

export function InjectionAlert({ flags, context }: { flags: InjectionFlag[]; context: "import" | "editor" }) {
  const t = useTranslations("skills.injection");
  if (flags.length === 0) return null;
  const groups = byLine(flags);
  // One numbered entry per rule hit, so the title's count matches the numbers;
  // numbers only when there is more than one.
  const total = countHits(flags);
  let n = 0;
  return (
    <div role="alert" style={s.box} data-testid="injection-alert">
      <div style={s.head}>
        <Icon.AlertOctagon size={16} style={s.icon} aria-hidden />
        <span style={s.title}>{t("title", { count: total })}</span>
      </div>
      <p style={s.body}>{t(`body.${context}`)}</p>
      <ul style={s.list}>
        {groups.map(({ line, rules, excerpt }) => (
          <li key={line} style={s.item}>
            {rules.map((r) => {
              n += 1;
              return (
                <span key={r} style={s.rule}>
                  {total > 1 ? `${n}. ` : ""}
                  {t(`rules.${r}`)} · {t("line", { line })}
                </span>
              );
            })}
            {excerpt && (
              <code className="mono" style={s.excerpt}>
                {excerpt}
              </code>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
