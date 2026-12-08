import type { SkillVersion } from "@devdigest/shared";

/** ISO timestamp → short local date + time ("8 Dec 2026, 14:05"); the raw value if unparseable. */
export function formatVersionDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The snapshot right before `version` (highest lower number), or undefined for the first one. */
export function previousVersion(versions: SkillVersion[], version: number): SkillVersion | undefined {
  let best: SkillVersion | undefined;
  for (const v of versions) {
    if (v.version < version && (!best || v.version > best.version)) best = v;
  }
  return best;
}
