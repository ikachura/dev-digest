import type {
  EvalComparison,
  EvalConfig,
  EvalDelta,
  EvalRunRecord,
  EvalScore,
} from '@devdigest/shared';

/** Comparison of two runs and of configurations (SPEC-11 AC-56, AC-60 to AC-65). */

type ScoredCase = EvalScore['cases'][number];
type SkillChange = EvalComparison['skill_changes'][number];
type ConfigField = EvalComparison['changed_fields'][number];

export interface ComparedRun {
  run: EvalRunRecord;
  config: EvalConfig;
  cases: readonly ScoredCase[];
}

const CONFIG_FIELDS: readonly ConfigField[] = ['provider', 'model', 'strategy', 'system_prompt'];

export function changedFields(older: EvalConfig, newer: EvalConfig): ConfigField[] {
  return CONFIG_FIELDS.filter((field) => older[field] !== newer[field]);
}

/**
 * In the order of the newer list, removed ones last. A skill has moved when its place among
 * the skills of both lists is another one; it can be moved and have another text.
 */
export function skillChanges(
  older: EvalConfig['skills'],
  newer: EvalConfig['skills'],
): SkillChange[] {
  const before = new Map(older.map((s) => [s.id, s]));
  const after = new Set(newer.map((s) => s.id));
  const oldOrder = older.filter((s) => after.has(s.id)).map((s) => s.id);
  let place = 0;
  const changes = newer.flatMap(({ id, name, text }): SkillChange[] => {
    const old = before.get(id);
    if (!old) return [{ name, change: 'added' }];
    const found: SkillChange[] = [];
    if (oldOrder[place++] !== id) found.push({ name, change: 'moved' });
    // The name is a part of what is sent.
    if (old.text !== text || old.name !== name) found.push({ name, change: 'text' });
    return found;
  });
  for (const { id, name } of older) {
    if (!after.has(id)) changes.push({ name, change: 'removed' });
  }
  return changes;
}

export function isSameConfig(a: EvalConfig, b: EvalConfig): boolean {
  return changedFields(a, b).length === 0 && skillChanges(a.skills, b.skills).length === 0;
}

/**
 * Cases with the same content, in the order of the older run; then the cases of the newer run
 * only. Of several with the same content the same saved case is paired first, the others in
 * the order of the list.
 */
export function pairCases<T extends Pick<ScoredCase, 'case_id' | 'content_key'>>(
  older: readonly T[],
  newer: readonly T[],
): { left: T | null; right: T | null }[] {
  const free = new Set(newer);
  const pairs = new Map<T, T>();
  const pair = (matches: (left: T, right: T) => boolean) => {
    for (const left of older) {
      if (pairs.has(left)) continue;
      const right = [...free].find((c) => c.content_key === left.content_key && matches(left, c));
      if (!right) continue;
      pairs.set(left, right);
      free.delete(right);
    }
  };
  pair((left, right) => left.case_id === right.case_id);
  pair(() => true);
  return [
    ...older.map((left) => ({ left, right: pairs.get(left) ?? null })),
    ...[...free].map((right) => ({ left: null, right })),
  ];
}

/** Newer minus older, not rounded; only for comparable runs. */
export function deltaOf(newer: EvalRunRecord, older: EvalRunRecord): EvalDelta {
  const minus = (a: number | null | undefined, b: number | null | undefined) =>
    a == null || b == null ? null : a - b;
  return {
    recall: minus(newer.score?.recall, older.score?.recall),
    precision: minus(newer.score?.precision, older.score?.precision),
    citation_accuracy: minus(newer.score?.citation_accuracy, older.score?.citation_accuracy),
    cost_usd: minus(newer.cost_usd, older.cost_usd),
  };
}

/** @param present configuration that the agent would send now */
export function compareRuns(a: ComparedRun, b: ComparedRun, present: EvalConfig): EvalComparison {
  const [left, right] = isBefore(b.run, a.run) ? [b, a] : [a, b];
  const reasons = reasonsAgainst(left.run, right.run);
  const skills = skillChanges(left.config.skills, right.config.skills);
  const side = ({ run, config }: ComparedRun) => ({
    run,
    config,
    differs_from_agent: changedFields(config, present).length > 0,
    skills_differ_from_agent: skillChanges(config.skills, present.skills).length > 0,
  });
  return {
    left: side(left),
    right: side(right),
    reasons,
    delta: reasons.length === 0 ? deltaOf(right.run, left.run) : null,
    changed_fields: changedFields(left.config, right.config),
    skill_changes: skills,
    only_skills_changed: left.run.agent_version === right.run.agent_version && skills.length > 0,
    cases: pairCases(left.cases, right.cases).map((pair) => ({
      name: (pair.right ?? pair.left)!.name,
      left: pair.left && outcomeOf(pair.left),
      right: pair.right && outcomeOf(pair.right),
      changed: isFlip(pair.left, pair.right),
      in_both: pair.left !== null && pair.right !== null,
    })),
  };
}

function isBefore(a: EvalRunRecord, b: EvalRunRecord): boolean {
  return a.ran_at === b.ran_at ? a.id < b.id : a.ran_at < b.ran_at;
}

function reasonsAgainst(a: EvalRunRecord, b: EvalRunRecord): EvalComparison['reasons'] {
  const reasons: EvalComparison['reasons'] = [];
  if (a.dataset_version !== b.dataset_version) reasons.push('dataset');
  if (a.scoring_version !== b.scoring_version) reasons.push('scoring');
  if (a.status !== 'done' || b.status !== 'done') reasons.push('incomplete');
  return reasons;
}

const outcomeOf = ({ state, passed_trials }: ScoredCase) => ({ state, passed_trials });

/** Passed in one run and failed in the other; "incomplete" is neither. */
function isFlip(a: ScoredCase | null, b: ScoredCase | null): boolean {
  const states = [a?.state, b?.state];
  return states.includes('passed') && states.includes('failed');
}
