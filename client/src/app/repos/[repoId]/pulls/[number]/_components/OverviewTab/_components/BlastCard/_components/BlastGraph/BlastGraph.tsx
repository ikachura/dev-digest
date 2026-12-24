/* BlastGraph — the map as three columns: changed symbol → caller → endpoint/cron.
   Shows the top symbols by default; a select draws one symbol with all returned
   callers. The tree view carries the same data in text form. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import type { BlastRadius } from "@devdigest/shared";
import { GRAPH_CALLERS, GRAPH_SYMBOLS } from "../../constants";
import { callerLocation, callerUrl, groupLabel } from "../../helpers";
import { s } from "../../styles";
import { layoutGraph, type GraphNode, type GraphNodeKind } from "./layout";
import { g, NODE_TONES } from "./styles";

/** Select value of the default view; a symbol name is never empty. */
const TOP = "";
const KINDS: readonly GraphNodeKind[] = ["symbol", "caller", "endpoint", "cron"];

export function BlastGraph({ data, repoFullName }: { data: BlastRadius; repoFullName: string | null }) {
  const t = useTranslations("blast");
  const [selected, setSelected] = React.useState(TOP);
  const labelOf = (symbol: string) => groupLabel(data.changed_symbols, symbol);

  // A symbol that left the map after a refetch falls back to the default view.
  const picked = data.downstream.find((d) => d.symbol === selected);
  const groups = picked ? [picked] : data.downstream.slice(0, GRAPH_SYMBOLS);
  const graph = layoutGraph(groups, data.file_facts ?? [], {
    maxCallers: picked ? picked.callers.length : GRAPH_CALLERS,
    labelOf,
  });
  if (graph.nodes.length === 0) return <p style={s.text}>{t("graph.empty")}</p>;

  const selectable = data.downstream.length > GRAPH_SYMBOLS;
  const partial = graph.hidden || (!picked && selectable);
  const kinds = KINDS.filter((kind) => graph.nodes.some((n) => n.kind === kind));

  return (
    <div style={g.stack}>
      {selectable && (
        <label style={g.select}>
          {t("graph.select")}
          <SelectInput
            value={picked ? selected : TOP}
            onChange={setSelected}
            options={[
              { value: TOP, label: t("graph.topSymbols", { count: GRAPH_SYMBOLS }) },
              ...data.downstream.map((d) => ({ value: d.symbol, label: labelOf(d.symbol) })),
            ]}
          />
        </label>
      )}
      <div role="group" aria-label={t("graph.ariaLabel")} tabIndex={0} style={g.scroll}>
        <svg width={graph.width} height={graph.height} style={g.svg}>
          <g aria-hidden fill="none" stroke="var(--border-strong)" strokeWidth={1.25}>
            {graph.edges.map((e) => (
              <path key={e.id} d={e.path} />
            ))}
          </g>
          {graph.nodes.map((node) => (
            <Node
              key={node.id}
              node={node}
              href={node.caller && callerUrl(node.caller, repoFullName, data.indexed_sha)}
            />
          ))}
        </svg>
      </div>
      <ul style={g.legend}>
        {kinds.map((kind) => (
          <li key={kind} style={g.legendItem}>
            <span aria-hidden style={g.swatch(kind)} />
            {t(`graph.legend.${kind}`)}
          </li>
        ))}
      </ul>
      {partial && <p style={s.muted}>{t("graph.partial")}</p>}
    </div>
  );
}

/** One box; a caller with a known commit is a GitHub link. */
function Node({ node, href }: { node: GraphNode; href: string | undefined }) {
  const t = useTranslations("blast");
  const tone = NODE_TONES[node.kind];
  const where = node.caller ? `${node.label} — ${callerLocation(node.caller)}` : node.label;
  const box = (
    <>
      <title>{where}</title>
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={6}
        fill={tone.fill}
        stroke={tone.stroke}
      />
      <text
        className="mono"
        x={node.x + node.width / 2}
        y={node.y + node.height / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fill={tone.text}
        style={g.text}
      >
        {node.text}
      </text>
    </>
  );
  if (!href || !node.caller) return <g>{box}</g>;
  const action = t("openOnGitHub", { location: callerLocation(node.caller) });
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${node.label} — ${action}`}>
      {box}
    </a>
  );
}
