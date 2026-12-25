/* PR page helpers — the target of the Files changed tab lives in the page
   address (`?tab=diff&file=<path>&line=<n>`), so a reload and Back keep it.
   Anyone can write such an address: the values are only compared with the diff
   and shown as plain text. */
import type { DiffTarget } from "@/components/diff-viewer/helpers";

export type { DiffTarget };

/** Address of the Files changed tab opened at a file, or at one of its lines.
    `prPath` is the PR page itself, `/repos/<id>/pulls/<number>`. */
export function diffTargetHref(prPath: string, file: string, line?: number): string {
  const params = new URLSearchParams({ tab: "diff", file });
  if (line !== undefined) params.set("line", String(line));
  return `${prPath}?${params.toString()}`;
}

/** The target in the address, or null without a file. A line that is not a
    positive whole number counts as no line. */
export function readDiffTarget(params: { get(name: string): string | null }): DiffTarget | null {
  const file = params.get("file");
  if (!file) return null;
  const raw = params.get("line") ?? "";
  const line = /^\d+$/.test(raw) ? Number(raw) : 0;
  return { file, line: line > 0 && Number.isSafeInteger(line) ? line : null };
}
