/* Pure helpers of the documents panel — no React. */
import type { AttachedDocument, ContextDocument, DocumentAttachments, InheritedDocument } from "@devdigest/shared";

/** One row of the panel. `key` stays the same when a document is ticked or unticked. */
export type DocumentRowData =
  | { kind: "own"; key: string; doc: AttachedDocument }
  | { kind: "inherited"; key: string; doc: InheritedDocument }
  | { kind: "available"; key: string; doc: ContextDocument };

/**
 * Own documents in `ownPaths` order, then inherited ones, then the rest by path.
 * A document has one attached or inherited row, at its first place; one that is
 * only inherited keeps its unticked row in the rest, so it can be attached directly.
 */
export function buildRows(
  documents: readonly ContextDocument[],
  attachments: Pick<DocumentAttachments, "attached" | "inherited">,
  ownPaths: readonly string[],
): DocumentRowData[] {
  const byPath = new Map(attachments.attached.map((d) => [d.path, d]));
  const own = new Set(ownPaths);
  const placed = new Set(own);
  const rows: DocumentRowData[] = ownPaths.flatMap((path) => {
    const doc = byPath.get(path);
    return doc ? [{ kind: "own" as const, key: path, doc }] : [];
  });
  for (const doc of attachments.inherited) {
    if (placed.has(doc.path)) continue;
    placed.add(doc.path);
    rows.push({ kind: "inherited", key: `inherited:${doc.path}`, doc });
  }
  const rest = documents.filter((d) => !own.has(d.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
  for (const doc of rest) rows.push({ kind: "available", key: doc.path, doc });
  return rows;
}

/** Rows whose path contains `query`, ignoring case; a blank query keeps everything. */
export function filterRows(rows: readonly DocumentRowData[], query: string): DocumentRowData[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => r.doc.path.toLowerCase().includes(q)) : [...rows];
}

/** `docs/specs/a.md` → folder `docs/specs/`, name `a.md`. */
export function splitPath(path: string): { folder: string; name: string } {
  const cut = path.lastIndexOf("/") + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}
