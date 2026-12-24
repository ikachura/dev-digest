/* BlastCard helpers — pure derivations of the BlastRadius payload for display.
   Symbol names come from the repo ("constructor", "__proto__"), so nothing here
   may use a plain object keyed by name. */
import type { BlastCaller, BlastRadius, ChangedSymbol } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

export type BlastView = "noFiles" | "noIndex" | "noSymbols" | "noCallers" | "map";

/** Which state of the card a loaded payload shows. The order matters: an
    unknown impact (`totals: null`) must never read as "no callers". */
export function blastView(data: BlastRadius): BlastView {
  if (data.changed_files === 0) return "noFiles";
  if (data.degraded && data.totals == null) return "noIndex";
  if (data.changed_symbols.length === 0) return "noSymbols";
  if (data.downstream.length === 0) return "noCallers";
  return "map";
}

const CALLABLE_KINDS = new Set(["function", "method"]);

/** `rateLimit()` for callables, the bare name for classes, types, etc. */
export function symbolLabel(name: string, kind: string | undefined): string {
  return kind != null && CALLABLE_KINDS.has(kind) ? `${name}()` : name;
}

/** Label of a downstream group: it has only a name, the kind is in `changed_symbols`. */
export function groupLabel(changed: readonly ChangedSymbol[], name: string): string {
  return symbolLabel(name, changed.find((c) => c.name === name)?.kind);
}

/** Changed files that declare the symbol (one group can cover several files). */
export function filesOfSymbol(changed: readonly ChangedSymbol[], name: string): string[] {
  return [...new Set(changed.filter((c) => c.name === name).map((c) => c.file))];
}

export function symbolsWithoutCallers(data: BlastRadius): ChangedSymbol[] {
  const called = new Set(data.downstream.map((d) => d.symbol));
  return data.changed_symbols.filter((c) => !called.has(c.name));
}

/** `src/a.ts:12` */
export function callerLocation(caller: BlastCaller): string {
  return `${caller.file}:${caller.line}`;
}

/** Link to the caller's line at the INDEXED commit (the lines belong to it, not
    to the PR head); undefined when the repo name or that commit is unknown. */
export function callerUrl(
  caller: BlastCaller,
  repoFullName: string | null,
  indexedSha: string | null | undefined,
): string | undefined {
  if (!repoFullName || !indexedSha) return undefined;
  return githubBlobUrl(repoFullName, indexedSha, caller.file, caller.line);
}
