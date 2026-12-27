export type { DiffLine } from "@/lib/line-diff";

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
