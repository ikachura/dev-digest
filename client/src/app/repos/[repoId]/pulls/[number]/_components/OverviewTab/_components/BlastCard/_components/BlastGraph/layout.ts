/* Pure, deterministic layout of the blast graph: changed symbols → callers →
   endpoints/crons, in three columns. No DOM measuring — labels are monospaced,
   so a node's width follows from its character count. */
import type { BlastCaller, BlastFileFacts, DownstreamImpact } from "@devdigest/shared";
import { callerLocation } from "../../helpers";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Full text (for the tooltip). */
  label: string;
  /** Text that fits the node. */
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Caller nodes only. */
  caller?: BlastCaller;
}

export interface GraphEdge {
  id: string;
  /** SVG path from the right side of one node to the left side of the next. */
  path: string;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  /** True when some caller, endpoint or cron of the given groups is not drawn. */
  hidden: boolean;
}

export const NODE_HEIGHT = 28;
export const NODE_GAP = 14;
/** Advance of one 11.5px monospaced character. */
const CHAR_WIDTH = 7;
const NODE_PAD = 11;
const COLUMN_GAP = 52;
/** Room for the node border and the focus ring. */
const MARGIN = 4;
const MAX_CHARS = [20, 20, 26] as const;

/** Cut from the middle: endpoints of one API share their start, names their end. */
export function cutLabel(label: string, max: number): string {
  if (label.length <= max) return label;
  const tail = Math.floor((max - 1) / 2);
  return `${label.slice(0, max - 1 - tail)}…${label.slice(label.length - tail)}`;
}

interface Draft {
  id: string;
  kind: GraphNodeKind;
  label: string;
  caller?: BlastCaller;
}

const PITCH = NODE_HEIGHT + NODE_GAP;

/** Top of each node (same order as `wanted`): as near as possible to the wanted
    tops while keeping the pitch, then shifted so the column stays centred on them. */
function stack(wanted: number[]): number[] {
  const tops: number[] = [];
  for (const want of wanted) tops.push(Math.max(want, (tops.at(-1) ?? -Infinity) + PITCH));
  const shift = tops.reduce((sum, top, i) => sum + top - wanted[i]!, 0) / (tops.length || 1);
  return tops.map((top) => top - shift);
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export function layoutGraph(
  groups: readonly DownstreamImpact[],
  facts: readonly BlastFileFacts[],
  options: { maxCallers: number; labelOf: (symbol: string) => string },
): GraphLayout {
  const factsByFile = new Map(facts.map((f) => [f.file, f]));
  const symbols: Draft[] = [];
  const callers = new Map<string, Draft>();
  const targets = new Map<string, Draft>();
  const links = new Map<string, { from: string; to: string }>();
  const link = (from: string, to: string) => links.set(`${from}|${to}`, { from, to });
  let hidden = false;

  for (const group of groups) {
    const symbolId = `symbol:${group.symbol}`;
    symbols.push({ id: symbolId, kind: "symbol", label: options.labelOf(group.symbol) });
    const drawn = group.callers.slice(0, options.maxCallers);
    if (drawn.length < (group.callers_total ?? group.callers.length)) hidden = true;
    for (const caller of drawn) {
      const callerId = `caller:${callerLocation(caller)}:${caller.name}`;
      callers.set(callerId, { id: callerId, kind: "caller", label: caller.name, caller });
      link(symbolId, callerId);
      const found = factsByFile.get(caller.file);
      for (const [kind, labels] of [["endpoint", found?.endpoints], ["cron", found?.crons]] as const) {
        for (const label of labels ?? []) {
          const id = `${kind}:${label}`;
          targets.set(id, { id, kind, label });
          link(callerId, id);
        }
      }
    }
  }
  // Facts of callers beyond the limits are counted by the server but not linked here.
  hidden ||= groups.some(
    (g) =>
      g.endpoints_affected.some((e) => !targets.has(`endpoint:${e}`)) ||
      g.crons_affected.some((c) => !targets.has(`cron:${c}`)),
  );

  // Vertical placement: callers in order, the other two columns pulled towards
  // the callers they are linked to.
  const top = new Map<string, number>();
  [...callers.keys()].forEach((id, i) => top.set(id, i * PITCH));
  const edges = [...links.values()];
  const place = (drafts: Draft[], neighbours: (id: string) => string[]) => {
    const wanted = drafts
      .map((d) => ({ d, want: mean(neighbours(d.id).map((n) => top.get(n)!)) }))
      .sort((a, b) => a.want - b.want); // stable: ties keep the server's order
    const tops = stack(wanted.map((w) => w.want));
    return wanted.map(({ d }, i) => {
      top.set(d.id, tops[i]!);
      return d;
    });
  };
  const symbolColumn = place(symbols, (id) => edges.filter((e) => e.from === id).map((e) => e.to));
  const targetColumn = place([...targets.values()], (id) => edges.filter((e) => e.to === id).map((e) => e.from));
  const offset = MARGIN - Math.min(0, ...top.values());

  const nodes = new Map<string, GraphNode>();
  let x = MARGIN;
  [symbolColumn, [...callers.values()], targetColumn].forEach((column, c) => {
    if (column.length === 0) return;
    const texts = column.map((d) => cutLabel(d.label, MAX_CHARS[c]!));
    const width = Math.max(...texts.map((text) => text.length)) * CHAR_WIDTH + 2 * NODE_PAD;
    column.forEach((d, i) =>
      nodes.set(d.id, { ...d, text: texts[i]!, x, y: top.get(d.id)! + offset, width, height: NODE_HEIGHT }),
    );
    x += width + COLUMN_GAP;
  });

  const all = [...nodes.values()];
  return {
    nodes: all,
    edges: edges.map(({ from, to }) => ({ id: `${from}|${to}`, path: curve(nodes.get(from)!, nodes.get(to)!) })),
    width: all.length ? x - COLUMN_GAP + MARGIN : 0,
    height: all.length ? Math.max(...all.map((n) => n.y + n.height)) + MARGIN : 0,
    hidden,
  };
}

function curve(from: GraphNode, to: GraphNode): string {
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const y2 = to.y + to.height / 2;
  const mid = (x1 + to.x) / 2;
  return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${to.x} ${y2}`;
}
