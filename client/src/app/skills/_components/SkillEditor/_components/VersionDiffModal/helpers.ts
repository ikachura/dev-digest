/** One line of a line-level diff between two texts. */
export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
}

/**
 * Line diff of `before` → `after` via longest common subsequence. Skill bodies
 * are short (tens to a few hundred lines), so the O(n·m) table is fine.
 */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push({ kind: "del", text: a[i++]! });
    } else {
      out.push({ kind: "add", text: b[j++]! });
    }
  }
  while (i < n) out.push({ kind: "del", text: a[i++]! });
  while (j < m) out.push({ kind: "add", text: b[j++]! });
  return out;
}

/** Added / removed line counts of a diff. */
export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
  }
  return { added, removed };
}

export type MetaField = "name" | "description" | "type";
const META_FIELDS: MetaField[] = ["name", "description", "type"];

/** One metadata field that differs between two versions. */
export interface MetaChange {
  field: MetaField;
  before: string;
  after: string;
}

/**
 * Name / description / type that changed between two snapshots. A field missing
 * on either side (snapshot older than metadata tracking) is skipped.
 */
export function metaChanges(
  before: Partial<Record<MetaField, string | null>>,
  after: Partial<Record<MetaField, string | null>>,
): MetaChange[] {
  const out: MetaChange[] = [];
  for (const field of META_FIELDS) {
    const a = before[field];
    const b = after[field];
    if (a != null && b != null && a !== b) out.push({ field, before: a, after: b });
  }
  return out;
}
