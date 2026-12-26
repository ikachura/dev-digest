import { describe, expect, it } from 'vitest';
import type { AgentColumn, FindingRecord } from '@devdigest/shared';
import {
  groupFindings,
  titleSimilarity,
  titleWords,
} from '../src/modules/multi-agent/grouping.domain.js';
import {
  buildMultiAgentRun,
  type SavedAgentRun,
  type SavedParent,
} from '../src/modules/multi-agent/result.domain.js';

/** SPEC-08: grouping of findings and the totals of a multi-agent run. */

function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: 'WARNING',
    category: 'bug',
    title: `Title${id}`, // one word, different for every id
    file: 'src/a.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'r',
    confidence: 0.9,
    review_id: 'rev',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function column(
  runId: string,
  findings: FindingRecord[],
  status: AgentColumn['status'] = 'done',
): AgentColumn {
  return {
    run_id: runId,
    agent_id: runId,
    agent_name: runId,
    status,
    error: null,
    score: null,
    summary: null,
    duration_ms: null,
    cost_usd: null,
    cost_estimated: false,
    findings,
  };
}

/** The groups as lists of finding ids. */
const idsOf = (columns: AgentColumn[]) =>
  groupFindings(columns).map((g) => g.takes.flatMap((take) => take.finding_ids).sort());

/** Groups of two findings from two agents. */
const pair = (a: Partial<FindingRecord>, b: Partial<FindingRecord>) =>
  idsOf([column('A', [finding('1', a)]), column('B', [finding('2', b)])]);
const LINKED = [['1', '2']];
const APART = [['1'], ['2']];

describe('titles (AC-24)', () => {
  it('ignores case, punctuation, repeated and common words', () => {
    expect([...titleWords('The SQL-injection, in `getUser()`: sql!')]).toEqual([
      'sql',
      'injection',
      'getuser',
    ]);
    expect([...titleWords("It's not é1")]).toEqual(['é1']);
  });

  it('is the share of the words of the shorter title', () => {
    expect(titleSimilarity('alpha beta', 'beta gamma delta epsilon')).toBe(0.5);
    expect(titleSimilarity('beta gamma delta epsilon', 'alpha beta')).toBe(0.5);
    expect(titleSimilarity('Missing check', 'missing CHECK!')).toBe(1);
  });

  it('is 0 for a title without words', () => {
    expect(titleSimilarity('', '')).toBe(0);
    expect(titleSimilarity('the of', 'the of')).toBe(0);
  });
});

describe('links (AC-24)', () => {
  it('links the same category on shared lines, also when they touch at one line', () => {
    expect(pair({}, {})).toEqual(LINKED);
    expect(pair({}, { start_line: 12, end_line: 20 })).toEqual(LINKED);
    expect(pair({ start_line: 12, end_line: 20 }, {})).toEqual(LINKED);
    expect(pair({}, { start_line: 11, end_line: 11 })).toEqual(LINKED);
  });

  it('does not link another file, or lines that only stand next to each other', () => {
    expect(pair({}, { file: 'src/b.ts' })).toEqual(APART);
    expect(pair({}, { start_line: 13, end_line: 20 })).toEqual(APART);
    expect(pair({ title: 'Same words' }, { title: 'Same words', start_line: 13, end_line: 20 })).toEqual(APART);
  });

  it('reads lines saved in the wrong order as the same range', () => {
    expect(pair({ start_line: 12, end_line: 10 }, { start_line: 11, end_line: 11 })).toEqual(LINKED);
    const [group] = groupFindings([column('A', [finding('1', { start_line: 12, end_line: 10 })])]);
    expect(group).toMatchObject({ start_line: 10, end_line: 12 });
  });

  it('links another category only from 30% of the title words', () => {
    const ten = 'w1 w2 w3 w4 w5 w6 w7 w8 w9 w10';
    const security = (title: string) => ({ category: 'security' as const, title });
    expect(pair({ title: ten }, security('w1 w2 w3 x4 x5 x6 x7 x8 x9 x10 x11'))).toEqual(LINKED); // 3 of 10
    expect(pair({ title: ten }, security('w1 w2 x3 x4 x5 x6 x7 x8 x9 x10 x11'))).toEqual(APART); // 2 of 10
    expect(pair({ title: 'Slow query' }, security('Token leak'))).toEqual(APART);
    expect(pair({ title: 'The value is not in a' }, security('A key is not in the'))).toEqual(APART);
  });

  it('joins findings that are linked through another one', () => {
    const a = finding('a', { start_line: 1, end_line: 5 });
    const b = finding('b', { start_line: 5, end_line: 9 });
    const c = finding('c', { start_line: 9, end_line: 12 });
    // In every order: b may come before, between or after the two it joins.
    for (const list of [[a, b, c], [b, a, c], [a, c, b]]) {
      const severities = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
      const columns = list.map((f, i) => column(f.id, [{ ...f, severity: severities[i]! }]));
      expect(idsOf(columns)).toEqual([['a', 'b', 'c']]);
      expect(groupFindings(columns)[0]).toMatchObject({ start_line: 1, end_line: 12 });
    }
  });

  it('can link two findings of one agent', () => {
    expect(idsOf([column('A', [finding('1'), finding('2')])])).toEqual(LINKED);
  });
});

describe('groups (AC-26, AC-27, AC-29)', () => {
  it('has a take of every done agent in column order, with its highest severity', () => {
    const [group] = groupFindings([
      column('A', [finding('1', { severity: 'SUGGESTION' }), finding('2', { severity: 'CRITICAL' })]),
      column('B', []),
      column('C', [finding('3')]),
      column('D', [], 'failed'),
      column('E', [], 'cancelled'),
    ]);
    expect(group).toEqual({
      file: 'src/a.ts',
      start_line: 10,
      end_line: 12,
      title: 'Title2',
      severity: 'CRITICAL',
      is_conflict: true,
      takes: [
        { run_id: 'A', severity: 'CRITICAL', finding_ids: ['2', '1'] },
        { run_id: 'B', severity: null, finding_ids: [] },
        { run_id: 'C', severity: 'WARNING', finding_ids: ['3'] },
      ],
    });
  });

  it('is a conflict when an agent is missing or the highest severities differ', () => {
    const conflict = (...columns: AgentColumn[]) => groupFindings(columns)[0]!.is_conflict;
    const warning = column('A', [finding('1')]);
    expect(conflict(warning, column('B', []))).toBe(true);
    expect(conflict(warning, column('B', [finding('2', { severity: 'CRITICAL' })]))).toBe(true);
    // A lower second finding of the same agent is no disagreement.
    const both = column('B', [finding('2'), finding('3', { severity: 'SUGGESTION' })]);
    expect(conflict(warning, both)).toBe(false);
    expect(conflict(warning, column('B', [], 'failed'))).toBe(false);
  });

  it('orders by number of agents, severity, file and line', () => {
    const groups = groupFindings([
      column('A', [
        finding('b9', { file: 'src/b.ts', start_line: 9, end_line: 9 }),
        finding('a30', { start_line: 30, end_line: 30 }),
        finding('a4', { start_line: 4, end_line: 4 }),
        finding('crit', { file: 'src/z.ts', severity: 'CRITICAL' }),
        finding('two', { file: 'src/z.ts', severity: 'SUGGESTION', start_line: 99, end_line: 99 }),
      ]),
      column('B', [finding('two-b', { file: 'src/z.ts', severity: 'SUGGESTION', start_line: 99, end_line: 99 })]),
    ]);
    expect(groups.map((g) => g.title)).toEqual(['Titletwo', 'Titlecrit', 'Titlea4', 'Titlea30', 'Titleb9']);
  });

  it('does not change when findings are accepted or dismissed', () => {
    const columns = [column('A', [finding('1'), finding('2')]), column('B', [finding('3')])];
    const decided = columns.map((c) => ({
      ...c,
      findings: c.findings.map((f, i) => ({
        ...f,
        [i ? 'accepted_at' : 'dismissed_at']: '2026-12-26T10:00:00.000Z',
      })),
    }));
    expect(groupFindings(decided)).toEqual(groupFindings(columns));
    expect(groupFindings(decided)[0]!.takes.map((take) => take.severity)).toEqual(['WARNING', 'WARNING']);
  });
});

describe('buildMultiAgentRun', () => {
  const PARENT: SavedParent = {
    id: 'm',
    repoId: 'repo',
    prId: 'pr',
    prNumber: 7,
    prTitle: 'PR',
    headSha: 'head',
    ranAt: new Date('2026-12-26T10:00:00.000Z'),
    finishedAt: new Date('2026-12-26T10:00:04.250Z'),
    commitSha: 'head',
  };
  function run(id: string, over: Partial<SavedAgentRun> = {}): SavedAgentRun {
    return {
      id,
      agentId: id,
      agentName: id,
      status: 'done',
      error: null,
      durationMs: 1000,
      costUsd: 0.25,
      costEstimated: false,
      review: { score: 80, summary: 'ok' },
      findings: [],
      ...over,
    };
  }
  const ENDED = { review: null, costUsd: null } as const;
  const build = (runs: SavedAgentRun[], parent: Partial<SavedParent> = {}) =>
    buildMultiAgentRun({ ...PARENT, ...parent }, runs)!;

  it('orders columns by agent name, then run id, deleted agents last (AC-20)', () => {
    const deleted = { agentId: null, agentName: null };
    const runs = [run('5', deleted), run('4', { agentName: 'Zed' }), run('3', { agentName: 'Bee' }), run('2', { agentName: 'Bee' })];
    expect(build(runs).columns.map((c) => c.run_id)).toEqual(['2', '3', '4', '5']);
  });

  it('leaves out a done run without a review; undefined when nothing is left (Q1, AC-37)', () => {
    const gone = run('gone', { review: null, costUsd: 9 });
    expect(build([gone, run('a')])).toMatchObject({ columns: [{ run_id: 'a' }], total_cost_usd: 0.25 });
    expect(buildMultiAgentRun(PARENT, [gone])).toBeUndefined();
    expect(buildMultiAgentRun(PARENT, [])).toBeUndefined();
  });

  it('has groups only when no agent is running, whatever finishedAt says (AC-25)', () => {
    const a = run('a', { findings: [finding('1')] });
    expect(build([a, run('b', { ...ENDED, status: 'running' })], { finishedAt: null }).groups).toEqual([]);
    expect(build([a, run('b', { ...ENDED, status: 'failed' })], { finishedAt: null }).groups).toHaveLength(1);
  });

  it('orders the findings of a column by severity, file, line and id', () => {
    const findings = [
      finding('4', { file: 'src/b.ts' }),
      finding('3', { start_line: 11 }),
      finding('2'),
      finding('1'),
      finding('5', { severity: 'CRITICAL', file: 'src/z.ts' }),
    ];
    expect(build([run('a', { findings })]).columns[0]!.findings.map((f) => f.id)).toEqual(['5', '1', '2', '3', '4']);
  });

  it('counts 0 as a known cost and only ended runs as unknown (AC-32)', () => {
    const result = build([
      run('a', { costUsd: 0 }),
      run('b', { ...ENDED, status: 'failed' }),
      run('c', { ...ENDED, status: 'cancelled', costEstimated: true }),
      run('d', { ...ENDED, status: 'running' }),
    ]);
    // The flag of an unknown cost says nothing about the sum.
    expect(result).toMatchObject({ total_cost_usd: 0, total_cost_estimated: false, runs_without_cost: 2 });
    expect(build([run('b', { ...ENDED, status: 'failed' })]).total_cost_usd).toBeNull();
  });

  it('marks the sum when one cost is an estimate (AC-32)', () => {
    expect(build([run('a'), run('b', { costEstimated: true })])).toMatchObject({
      total_cost_usd: 0.5,
      total_cost_estimated: true,
      runs_without_cost: 0,
    });
  });

  it('gives the total time only when the end was saved (AC-31)', () => {
    expect(build([run('a')]).total_duration_ms).toBe(4250);
    expect(build([run('a')], { finishedAt: null }).total_duration_ms).toBeNull();
  });

  it('says that the PR changed only when a saved commit is not its head (AC-33)', () => {
    expect(build([run('a')]).pr_changed).toBe(false);
    expect(build([run('a')], { headSha: 'new' }).pr_changed).toBe(true);
    expect(build([run('a')], { commitSha: null })).toMatchObject({ commit_sha: null, pr_changed: false });
  });
});
