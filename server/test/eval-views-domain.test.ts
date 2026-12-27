import { describe, expect, it } from 'vitest';
import type {
  EvalConfig,
  EvalExpectation,
  EvalRun,
  EvalRunRecord,
  EvalScore,
  Finding,
} from '@devdigest/shared';
import { contentKeyOf } from '../src/modules/evals/content.domain.js';
import {
  caseResults,
  passedCases,
  summarizeCase,
  toEvalCase,
  type LastAttempt,
  type SavedCase,
  type SavedTrial,
} from '../src/modules/eval-views/case-state.domain.js';
import {
  compareRuns,
  deltaOf,
  isSameConfig,
  pairCases,
  skillChanges,
} from '../src/modules/eval-views/compare.domain.js';
import { toRunRecord, type SavedRun } from '../src/modules/eval-views/record.domain.js';
import { alertOf, earlierComparable, trendOf } from '../src/modules/eval-views/trend.domain.js';

/** SPEC-11: the rules of the dashboard, the case list, the trend and the comparison. */

const score = (over: Partial<EvalRun> = {}): EvalRun => ({
  recall: 0.5,
  precision: 0.5,
  citation_accuracy: 1,
  traces_passed: 1,
  traces_total: 2,
  spread: null,
  ...over,
});

/** `day` is the day of the launch in January 2026. */
const run = (id: string, day: number, over: Partial<EvalRunRecord> = {}): EvalRunRecord => ({
  id,
  agent_id: 'agent',
  agent_name: 'Agent',
  kind: 'full',
  status: 'done',
  reason: null,
  error: null,
  ran_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
  duration_ms: 1000,
  provider: 'openrouter',
  model: 'm1',
  agent_version: 1,
  dataset_version: 1,
  scoring_version: 1,
  trials: 1,
  trials_total: 2,
  trials_finished: 2,
  trials_failed: 0,
  dropped_citations: 0,
  cost_usd: 0.1,
  cost_estimated: false,
  trials_without_cost: 0,
  score: score(),
  ...over,
});

type ScoredCase = EvalScore['cases'][number];
const scored = (
  case_id: string,
  state: ScoredCase['state'],
  over: Partial<ScoredCase> = {},
): ScoredCase => ({
  case_id,
  content_key: `key-${case_id}`,
  name: `Case ${case_id}`,
  state,
  passed_trials: state === 'passed' ? 1 : 0,
  ...over,
});

const skill = (id: string, text = `text ${id}`) => ({ id, name: `Skill ${id}`, text });
const config = (over: Partial<EvalConfig> = {}): EvalConfig => ({
  provider: 'openrouter',
  model: 'm1',
  strategy: 'single-pass',
  system_prompt: 'Review it.',
  skills: [],
  ...over,
});

describe('toRunRecord', () => {
  const saved = (over: Partial<SavedRun> = {}): SavedRun => ({
    id: 'r',
    agentId: 'agent',
    agentName: 'Agent',
    kind: 'full',
    status: 'done',
    reason: null,
    error: null,
    provider: 'openrouter',
    model: 'm1',
    trials: 3,
    ranAt: new Date('2026-01-01T00:00:00Z'),
    finishedAt: new Date('2026-01-01T00:00:05Z'),
    agentVersion: 2,
    datasetVersion: 4,
    scoringVersion: 1,
    score: score(),
    ...over,
  });

  it.each([
    ['done', true],
    ['partial', true],
    ['running', false],
    ['failed', false],
    ['cancelled', false],
  ] as const)('a %s run has a score: %s', (status, hasScore) => {
    // only done and partial runs show metrics, also when a score is stored
    expect(toRunRecord(saved({ status })).score !== null).toBe(hasScore);
  });

  it('has a duration only after its end, never below 0', () => {
    // five seconds between start and end
    expect(toRunRecord(saved()).duration_ms).toBe(5000);
    // a run in progress has no duration
    expect(toRunRecord(saved({ status: 'running', finishedAt: null })).duration_ms).toBeNull();
    // clocks of the database and the process can differ
    expect(toRunRecord(saved({ finishedAt: new Date('2025-12-31T00:00:00Z') })).duration_ms).toBe(0);
  });

  it('takes progress and cost from the trials; an unknown cost stays null', () => {
    const sums = {
      total: 6,
      finished: 4,
      failed: 1,
      dropped: 2,
      costUsd: null,
      costEstimated: false,
      withoutCost: 5,
    };
    // every sum has its own field
    expect(toRunRecord(saved(), sums)).toMatchObject({
      trials_total: 6,
      trials_finished: 4,
      trials_failed: 1,
      dropped_citations: 2,
      cost_usd: null,
      trials_without_cost: 5,
    });
  });
});

describe('summarizeCase', () => {
  const mustFind = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
    type: 'must_find',
    file: 'a.ts',
    start_line: 1,
    end_line: 2,
    ...over,
  });
  const savedCase = (over: Partial<SavedCase> = {}): SavedCase => ({
    id: 'c',
    agentId: 'agent',
    findingId: null,
    name: 'Case',
    inputDiff: 'diff',
    inputMeta: { title: 'T', description: null },
    expectedOutput: [mustFind()],
    notes: null,
    ...over,
  });
  const attempt = (of: SavedCase, over: Partial<LastAttempt> = {}): LastAttempt => ({
    runId: 'run',
    ranAt: new Date('2026-01-01T00:00:00Z'),
    contentKey: contentKeyOf(toEvalCase(of)),
    complete: true,
    passed: true,
    got: [1, 2],
    ...over,
  });

  it('is passed, failed, incomplete or never run', () => {
    const own = savedCase();
    // the last complete result passed
    expect(summarizeCase(own, attempt(own))).toMatchObject({
      state: 'passed',
      got: [1, 2],
      changed: false,
      last_run_id: 'run',
    });
    // the last complete result did not pass
    expect(summarizeCase(own, attempt(own, { passed: false })).state).toBe('failed');
    // it was run, but its trials never all finished: no numbers of that run are shown
    expect(summarizeCase(own, attempt(own, { complete: false }))).toMatchObject({
      state: 'incomplete',
      got: null,
      changed: false,
    });
    // no ended run had it
    expect(summarizeCase(own)).toMatchObject({ state: 'never_run', got: null, last_run_id: null });
  });

  it('is changed when its content is another one, and not after it was edited back', () => {
    const before = savedCase();
    const last = attempt(before);
    // another diff is another content
    expect(summarizeCase(savedCase({ inputDiff: 'other' }), last).changed).toBe(true);
    // the old content again
    expect(summarizeCase(savedCase({ inputDiff: 'diff' }), last).changed).toBe(false);
    // the name and the notes are not part of the content
    expect(summarizeCase(savedCase({ name: 'New', notes: 'New' }), last).changed).toBe(false);
  });

  it('counts passed cases without the changed ones', () => {
    const own = savedCase();
    const list = [
      summarizeCase(own, attempt(own)),
      summarizeCase(savedCase({ inputDiff: 'other' }), attempt(own)),
      summarizeCase(own, attempt(own, { passed: false })),
      summarizeCase(own),
    ];
    // the second one passed with another content
    expect(passedCases(list)).toBe(1);
  });

  it('takes the labels of the first must_find, else of the first expectation', () => {
    const quiet = mustFind({ type: 'must_not_flag', severity: 'SUGGESTION', category: 'style' });
    const loud = mustFind({ severity: 'CRITICAL', category: 'bug' });
    // must_find goes before an earlier must_not_flag; only must_find is expected
    expect(summarizeCase(savedCase({ expectedOutput: [quiet, loud, mustFind()] }))).toMatchObject({
      severity: 'CRITICAL',
      category: 'bug',
      expected: 2,
      is_empty: false,
    });
    // without a must_find the first expectation gives the labels
    expect(summarizeCase(savedCase({ expectedOutput: [quiet] }))).toMatchObject({
      severity: 'SUGGESTION',
      expected: 0,
    });
  });

  it('reads missing expectations and PR texts as empty', () => {
    // both columns can be null in the database
    expect(summarizeCase(savedCase({ expectedOutput: null, inputMeta: null }))).toMatchObject({
      is_empty: true,
      expected: 0,
      severity: null,
      category: null,
    });
  });
});

describe('caseResults', () => {
  const finding = (start_line: number): Finding => ({
    id: `f${start_line}`,
    severity: 'WARNING',
    category: 'bug',
    title: 'T',
    file: 'a.ts',
    start_line,
    end_line: start_line,
    rationale: 'R',
    confidence: 1,
  });
  const trial = (n: number, over: Partial<SavedTrial> = {}): SavedTrial => ({
    caseId: 'c',
    trial: n,
    status: 'done',
    findings: [],
    dropped: [],
    error: null,
    durationMs: 10,
    costUsd: 0.1,
    costEstimated: false,
    costIncomplete: false,
    ...over,
  });
  const snapshot = {
    case_id: 'c',
    content_key: 'k',
    name: 'Case',
    input_diff: 'diff',
    input_meta: { title: null, description: null },
    expected_output: [{ type: 'must_find' as const, file: 'a.ts', start_line: 1, end_line: 3 }],
  };

  it('scores each trial from the snapshot, in the order of the trials', () => {
    const saved = [
      trial(3, { status: 'failed', error: 'timeout', costUsd: null }),
      trial(1, { findings: [finding(2), finding(9)] }),
      trial(2, { dropped: [{ finding: finding(50), reason: 'not in the diff' }] }),
    ];
    const [result] = caseResults([snapshot], 3, saved, new Set());
    // one failed trial makes the case incomplete; the case itself was deleted
    expect(result).toMatchObject({ exists: false, state: 'incomplete', passed_trials: 1 });
    // found with an unlabelled finding, missed with a dropped citation, failed with its error
    expect(result!.trials).toMatchObject([
      {
        trial: 1,
        passed: true,
        expectations: ['found'],
        findings: [{ match: 'correct' }, { match: 'unlabelled' }],
      },
      { trial: 2, passed: false, expectations: ['missed'], dropped: [{ reason: 'not in the diff' }] },
      { trial: 3, passed: null, expectations: [], findings: [], error: 'timeout', cost_usd: null },
    ]);
  });

  it('keeps the trials of each case apart', () => {
    const cases = [snapshot, { ...snapshot, case_id: 'd' }];
    const saved = [trial(1, { caseId: 'd', findings: [finding(1)] }), trial(1)];
    // the finding belongs to the second case only, and each case has its own trial
    expect(caseResults(cases, 1, saved, new Set(['d']))).toMatchObject([
      { state: 'failed', exists: false, trials: [{ findings: [] }] },
      { state: 'passed', exists: true, trials: [{ findings: [{ match: 'correct' }] }] },
    ]);
  });
});

describe('delta', () => {
  it('is made against the newest earlier comparable run', () => {
    const newest = run('d', 20);
    const all = [
      newest,
      run('partial', 19, { status: 'partial' }),
      run('case', 18, { kind: 'case' }),
      run('c', 17, { dataset_version: 2 }),
      run('b', 16, { scoring_version: 2 }),
      run('a', 2),
      run('old', 1),
    ];
    // runs in between are partial, of one case, of another set or scored by other rules
    expect(earlierComparable(newest, all)?.id).toBe('a');
    // a newer run is never "earlier"
    expect(earlierComparable(all.at(-1)!, all)).toBeNull();
  });

  it('has nothing to compare with when only the dataset or the scoring rules differ', () => {
    const newest = run('b', 2);
    // another dataset version
    expect(earlierComparable(newest, [newest, run('a', 1, { dataset_version: 2 })])).toBeNull();
    // another scoring version
    expect(earlierComparable(newest, [newest, run('a', 1, { scoring_version: 2 })])).toBeNull();
  });

  it('is newer minus older, and null where one of them has no value', () => {
    const newer = run('b', 2, { score: score({ recall: 0.75, precision: null }), cost_usd: 0.5 });
    const older = run('a', 1, { score: score({ recall: 0.5, precision: 0.5 }), cost_usd: 0.25 });
    // a missing precision is not a 0
    expect(deltaOf(newer, older)).toEqual({
      recall: 0.25,
      precision: null,
      citation_accuracy: 0,
      cost_usd: 0.25,
    });
    // an unknown cost is not a 0 either
    expect(deltaOf(newer, { ...older, cost_usd: null }).cost_usd).toBeNull();
  });
});

describe('alertOf', () => {
  const pair = (
    from: Partial<EvalRun>,
    to: Partial<EvalRun>,
    before: ScoredCase[] = [],
    now: ScoredCase[] = [],
  ) =>
    alertOf(
      { run: run('b', 2, { agent_version: 8, score: score(to) }), cases: now },
      { run: run('a', 1, { agent_version: 7, score: score(from) }), cases: before },
    );

  it('starts at 2.0 points, before rounding', () => {
    // 1.99 points would be shown as 2.0
    expect(pair({ recall: 0.5 }, { recall: 0.4801 })).toBeNull();
    // exactly 2 points; 0.3 - 0.28 is a little less than 0.02 in floating point
    expect(pair({ recall: 0.3 }, { recall: 0.28 })?.metrics).toEqual([
      { metric: 'recall', points: expect.closeTo(2, 9) },
    ]);
    // a metric that became better is no reason
    expect(pair({ recall: 0.3 }, { recall: 0.9 })).toBeNull();
    // a metric that lost its value is not compared
    expect(pair({ recall: 0.9 }, { recall: null })).toBeNull();
  });

  it('names the versions and the cases that passed before and failed now, and no cause', () => {
    const before = [scored('1', 'passed'), scored('2', 'failed'), scored('3', 'passed')];
    const now = [
      scored('1', 'failed', { name: 'Renamed' }),
      scored('2', 'passed'),
      scored('3', 'passed'),
    ];
    // the whole answer: there is no field for a cause
    expect(pair({ precision: 0.8 }, { precision: 0.5 }, before, now)).toEqual({
      metrics: [{ metric: 'precision', points: expect.closeTo(30, 9) }],
      from_version: 7,
      to_version: 8,
      cases: ['Renamed'],
    });
  });
});

describe('trendOf', () => {
  it('has the done full runs, oldest first, and keeps a missing metric null', () => {
    const points = trendOf([
      run('c', 3, { score: score({ recall: null }) }),
      run('x', 2, { status: 'partial' }),
      run('y', 2, { kind: 'case', dataset_version: null }),
      run('a', 1),
    ]);
    // the partial run and the case run are left out; null is a gap, not 0
    expect(points.map((p) => [p.run_id, p.recall])).toEqual([
      ['a', 0.5],
      ['c', null],
    ]);
  });

  it('breaks between neighbours with another dataset or other scoring rules', () => {
    const points = trendOf([
      run('e', 5, { dataset_version: 1, scoring_version: 2 }),
      run('d', 4, { dataset_version: 2, scoring_version: 2 }),
      run('c', 3, { dataset_version: 2 }),
      run('b', 2),
      run('a', 1),
    ]);
    // the first point has no neighbour; going back to an older dataset is a break too
    expect(points.map((p) => p.break_before)).toEqual([null, null, 'dataset', 'scoring', 'dataset']);
  });
});

describe('skillChanges', () => {
  it('finds added, removed, moved and changed skills', () => {
    const older = [skill('a'), skill('b'), skill('c')];
    const newer = [skill('new'), skill('c'), skill('b', 'other')];
    // b and c changed places, b has another text, a is gone
    expect(skillChanges(older, newer)).toEqual([
      { name: 'Skill new', change: 'added' },
      { name: 'Skill c', change: 'moved' },
      { name: 'Skill b', change: 'moved' },
      { name: 'Skill b', change: 'text' },
      { name: 'Skill a', change: 'removed' },
    ]);
  });

  it('does not call a skill moved because another one was added or removed', () => {
    // only the order among the common skills counts
    expect(skillChanges([skill('a'), skill('b')], [skill('b'), skill('c')])).toEqual([
      { name: 'Skill c', change: 'added' },
      { name: 'Skill a', change: 'removed' },
    ]);
  });
});

describe('isSameConfig', () => {
  it.each<[string, Partial<EvalConfig>]>([
    ['provider', { provider: 'openai' }],
    ['model', { model: 'm2' }],
    ['strategy', { strategy: 'map-reduce' }],
    ['system prompt', { system_prompt: 'Other.' }],
    ['skill text', { skills: [skill('a', 'other')] }],
    ['skills', { skills: [] }],
  ])('sees another %s', (_name, over) => {
    // one difference is enough
    expect(isSameConfig(config({ skills: [skill('a')] }), config({ skills: [skill('a')], ...over }))).toBe(
      false,
    );
  });

  it('is true for equal configurations', () => {
    // equal by content, not the same objects
    expect(isSameConfig(config({ skills: [skill('a')] }), config({ skills: [skill('a')] }))).toBe(true);
  });
});

describe('pairCases', () => {
  it('pairs the same saved case first, then equal contents in the order of the list', () => {
    const same = (id: string) => ({ case_id: id, content_key: 'k' });
    const pairs = pairCases([same('1'), same('2'), same('3')], [same('4'), same('2'), same('1')]);
    // case 3 gets case 4, the only one left with this content
    expect(pairs.map((p) => [p.left?.case_id, p.right?.case_id])).toEqual([
      ['1', '1'],
      ['2', '2'],
      ['3', '4'],
    ]);
  });

  it('does not pair one case with two contents, nor a content more often than it exists', () => {
    const older = [
      { case_id: '1', content_key: 'old' },
      { case_id: '2', content_key: 'k' },
      { case_id: '3', content_key: 'k' },
    ];
    const newer = [
      { case_id: '1', content_key: 'new' },
      { case_id: '2', content_key: 'k' },
    ];
    // an edited case is in the list twice, once for each run
    expect(pairCases(older, newer).map((p) => [p.left?.case_id, p.right?.case_id])).toEqual([
      ['1', undefined],
      ['2', '2'],
      ['3', undefined],
      [undefined, '1'],
    ]);
  });
});

describe('compareRuns', () => {
  const side = (
    ofRun: EvalRunRecord,
    over: Partial<EvalConfig> = {},
    cases: ScoredCase[] = [],
  ) => ({ run: ofRun, config: config(over), cases });
  const older = run('a', 1);
  const newer = run('b', 2, { score: score({ recall: 0.75 }) });

  it('puts the older run on the left, whatever the order of the request is', () => {
    const forward = compareRuns(side(older), side(newer), config());
    const backward = compareRuns(side(newer), side(older), config());
    // the change is newer minus older
    expect(forward).toMatchObject({
      left: { run: { id: 'a' } },
      right: { run: { id: 'b' } },
      reasons: [],
      delta: { recall: 0.25 },
    });
    // the same answer for both orders
    expect(backward).toEqual(forward);
    // equal times: the id decides
    expect(compareRuns(side(run('z', 1)), side(older), config()).left.run.id).toBe('a');
  });

  it.each<[string, Partial<EvalRunRecord>, string[]]>([
    ['another dataset', { dataset_version: 2 }, ['dataset']],
    ['other scoring rules', { scoring_version: 2 }, ['scoring']],
    ['a partial run', { status: 'partial' }, ['incomplete']],
    [
      'everything at once',
      { dataset_version: 2, scoring_version: 2, status: 'partial' },
      ['dataset', 'scoring', 'incomplete'],
    ],
  ])('gives no change for %s', (_name, over, reasons) => {
    // the reason is named, and there is no delta
    expect(compareRuns(side(older), side({ ...newer, ...over }), config())).toMatchObject({
      reasons,
      delta: null,
    });
    // the same when the older run is the one that differs
    expect(compareRuns(side({ ...older, ...over }), side(newer), config())).toMatchObject({
      reasons,
      delta: null,
    });
  });

  it('says that only skills changed when the prompt version is the same', () => {
    const skills = { skills: [skill('a')] };
    // equal versions and another list of skills
    expect(compareRuns(side(older), side(newer, skills), config())).toMatchObject({
      only_skills_changed: true,
      changed_fields: [],
      skill_changes: [{ name: 'Skill a', change: 'added' }],
    });
    // equal versions and equal skills
    expect(compareRuns(side(older), side(newer), config()).only_skills_changed).toBe(false);
    const upgraded = side({ ...newer, agent_version: 2 }, { ...skills, system_prompt: 'New.' });
    // another version: more than the skills can be new
    expect(compareRuns(side(older), upgraded, config())).toMatchObject({
      only_skills_changed: false,
      changed_fields: ['system_prompt'],
    });
  });

  it('compares each run with the present agent on its own', () => {
    const present = config({ system_prompt: 'New.', skills: [skill('a')] });
    const result = compareRuns(
      side(older, { skills: [skill('a')] }),
      side(newer, { system_prompt: 'New.' }),
      present,
    );
    // the older run has another prompt, but the same skills
    expect(result.left).toMatchObject({
      differs_from_agent: true,
      skills_differ_from_agent: false,
    });
    // the newer run has the same prompt, but other skills
    expect(result.right).toMatchObject({
      differs_from_agent: false,
      skills_differ_from_agent: true,
    });
  });

  it('lists all cases and marks a change only between passed and failed', () => {
    const before = [
      scored('1', 'passed'),
      scored('2', 'failed'),
      scored('3', 'incomplete'),
      scored('4', 'passed'),
    ];
    const now = [
      scored('1', 'failed'),
      scored('2', 'failed'),
      scored('3', 'passed'),
      scored('5', 'failed'),
    ];
    const { cases } = compareRuns(side(older, {}, before), side(newer, {}, now), config());
    // case 3 was incomplete, cases 4 and 5 are in one run only
    expect(cases.map((c) => [c.name, c.left?.state, c.right?.state, c.changed, c.in_both])).toEqual([
      ['Case 1', 'passed', 'failed', true, true],
      ['Case 2', 'failed', 'failed', false, true],
      ['Case 3', 'incomplete', 'passed', false, true],
      ['Case 4', 'passed', undefined, false, false],
      ['Case 5', undefined, 'failed', false, false],
    ]);
  });
});
