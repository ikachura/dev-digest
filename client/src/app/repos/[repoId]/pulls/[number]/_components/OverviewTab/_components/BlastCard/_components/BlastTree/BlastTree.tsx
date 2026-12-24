/* BlastTree — changed symbols with callers (server order: most important first),
   each expandable to its callers, endpoints and crons; then a collapsed list of
   the symbols nobody calls. Big maps open in steps (D17). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BlastRadius } from "@devdigest/shared";
import { EXPANDED_SYMBOLS, INITIAL_SYMBOLS, MORE_SYMBOLS } from "../../constants";
import { filesOfSymbol, groupLabel, symbolsWithoutCallers } from "../../helpers";
import { s } from "../../styles";
import { SymbolList } from "../SymbolList";
import { SymbolNode } from "./SymbolNode";

export function BlastTree({ data, repoFullName }: { data: BlastRadius; repoFullName: string | null }) {
  const t = useTranslations("blast");
  const [shown, setShown] = React.useState(INITIAL_SYMBOLS);
  const [uncalledOpen, setUncalledOpen] = React.useState(false);

  const more = Math.min(MORE_SYMBOLS, data.downstream.length - shown);
  const uncalled = symbolsWithoutCallers(data);
  const uncalledLabel = t("withoutCallers", { count: uncalled.length });
  const Chevron = uncalledOpen ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <div style={s.card}>
      <ul style={{ ...s.plainList, ...s.symbols }}>
        {data.downstream.slice(0, shown).map((group, i) => (
          <SymbolNode
            key={group.symbol}
            group={group}
            label={groupLabel(data.changed_symbols, group.symbol)}
            files={filesOfSymbol(data.changed_symbols, group.symbol)}
            repoFullName={repoFullName}
            indexedSha={data.indexed_sha}
            defaultOpen={i < EXPANDED_SYMBOLS}
          />
        ))}
      </ul>
      {more > 0 && (
        <button type="button" style={s.textButton} onClick={() => setShown((n) => n + MORE_SYMBOLS)}>
          {t("showMoreSymbols", { count: more })}
        </button>
      )}
      {uncalled.length > 0 && (
        <div style={s.skeletonStack}>
          <button
            type="button"
            aria-expanded={uncalledOpen}
            style={{ ...s.textButton, color: "var(--text-secondary)" }}
            onClick={() => setUncalledOpen((v) => !v)}
          >
            <Chevron size={13} aria-hidden style={s.chevron} />
            {uncalledLabel}
          </button>
          {uncalledOpen && <SymbolList symbols={uncalled} label={uncalledLabel} />}
        </div>
      )}
    </div>
  );
}
