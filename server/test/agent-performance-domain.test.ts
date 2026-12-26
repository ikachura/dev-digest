import { describe, expect, it } from 'vitest';
import {
  buildAgentPerf,
  buildAgentStats,
  costByModel,
  intervalsOf,
  metricsOf,
  mostActiveAgentId,
  resolvePeriod,
  skillUse,
  type CountedRun,
  type Period,
} from '../src/modules/agent-performance/performance.domain.js';

/** SPEC-06 rules of counting on plain rows. */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const END = Date.parse('2026-12-26T12:00:00.000Z');
const NO_FINDINGS = { total: 0, critical: 0, warning: 0, suggestion: 0, accepted: 0, decisions: 0 };

let seq = 0;
/** A done run that started `hoursAgo` before END. */
function run(hoursAgo: number, over: Partial<CountedRun> = {}): CountedRun {
  seq += 1;
  return {
    id: `run-${seq}`,
    agentId: 'a',
    ranAt: new Date(END - hoursAgo * HOUR),
    status: 'done',
    provider: 'openrouter',
    model: 'm1',
    durationMs: 1000,
    tokensIn: 10,
    tokensOut: 5,
    costUsd: 0.1,
    costEstimated: false,
    source: 'local',
    skills: null,
    prId: 'pr',
    prNumber: 1,
    savedFindingsCount: null,
    findings: NO_FINDINGS,
    ...over,
  };
}
const decided = (accepted: number, decisions: number, total = decisions) => ({
  findings: { ...NO_FINDINGS, total, warning: total, accepted, decisions },
});
const period = (ms: number): Period => ({ start: new Date(END - ms), end: new Date(END) });
const perf = (agents: { id: string; name: string }[], runs: CountedRun[]) =>
  buildAgentPerf({ period: period(30 * DAY), agents, runs, hasFinishedRuns: true });

describe('resolvePeriod', () => {
  const now = new Date(END);
  it('is 30 × 24 h by default, 24 h for 1d, both up to now', () => {
    expect(resolvePeriod({}, now)).toEqual(period(720 * HOUR));
    expect(resolvePeriod({ period: '30d' }, now)).toEqual(period(720 * HOUR));
    expect(resolvePeriod({ period: '1d' }, now)).toEqual(period(24 * HOUR));
  });
  it('takes a custom range as it is', () => {
    const from = new Date(END - 3 * DAY);
    const to = new Date(END - DAY);
    expect(resolvePeriod({ from, to }, now)).toEqual({ start: from, end: to });
  });
});

describe('metricsOf: cost (U2.1)', () => {
  it('counts 0 as known and null as unknown; billed and estimated are separate', () => {
    const m = metricsOf([
      run(1, { costUsd: 0.5 }),
      run(2, { costUsd: 0 }),
      run(3, { costUsd: 0.25, costEstimated: true }),
      run(4, { costUsd: null, status: 'failed' }),
    ]);
    expect(m).toMatchObject({
      runs: 4,
      failed_runs: 1,
      total_cost_usd: 0.75,
      billed_cost_usd: 0.5,
      estimated_cost_usd: 0.25,
      runs_without_cost: 1,
      avg_cost_usd: 0.25,
    });
  });
  it('a free model has a total of 0, not null, and no estimated part', () => {
    expect(metricsOf([run(1, { costUsd: 0 })])).toMatchObject({
      total_cost_usd: 0,
      billed_cost_usd: 0,
      estimated_cost_usd: null,
      avg_cost_usd: 0,
    });
  });
  it('no known cost → null for every cost value', () => {
    expect(metricsOf([run(1, { costUsd: null }), run(2, { costUsd: null })])).toMatchObject({
      total_cost_usd: null,
      billed_cost_usd: null,
      estimated_cost_usd: null,
      avg_cost_usd: null,
      runs_without_cost: 2,
    });
  });
});

describe('metricsOf: duration and accept rate (U2.2)', () => {
  it('averages the saved duration of done runs only', () => {
    const m = metricsOf([
      run(1, { durationMs: 1000 }),
      run(2, { durationMs: 2000 }),
      run(3, { durationMs: null }),
      run(4, { durationMs: 90_000, status: 'failed' }),
      run(5, { durationMs: 90_000, status: 'cancelled' }),
    ]);
    expect(m.avg_duration_ms).toBe(1500);
    expect(m.failed_runs).toBe(1);
    expect(metricsOf([run(1, { status: 'failed' })]).avg_duration_ms).toBeNull();
  });
  it('is null without decisions and 0 when all were dismissed', () => {
    expect(metricsOf([run(1, decided(0, 0, 3))])).toMatchObject({ accepted: 0, decisions: 0, accept_rate: null });
    expect(metricsOf([run(1, decided(0, 2))]).accept_rate).toBe(0);
  });
  it('the total rate is made of all decisions, not of the agents’ rates', () => {
    const res = perf(
      [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      [run(1, { agentId: 'a', ...decided(1, 1) }), run(2, { agentId: 'b', ...decided(0, 9) })],
    );
    expect(res.agents.map((a) => a.accept_rate)).toEqual([1, 0]);
    expect(res.summary).toMatchObject({ accepted: 1, decisions: 10, accept_rate: 0.1 });
  });
});

describe('intervalsOf (U2.3)', () => {
  const lengths = (p: Period) =>
    intervalsOf(p, []).map((i) => (Date.parse(i.end) - Date.parse(i.start)) / HOUR);

  it.each([
    ['24 h', 24 * HOUR, 6, 4],
    ['48 h', 48 * HOUR, 12, 4],
    ['just above 48 h', 48 * HOUR + 1, 3, 24],
    ['14 × 24 h', 14 * DAY, 14, 24],
    ['just above 14 × 24 h', 14 * DAY + 1, 3, 168],
    ['30 × 24 h', 30 * DAY, 5, 168],
  ])('%s', (_name, ms, count, hours) => {
    const got = lengths(period(ms));
    expect(got).toHaveLength(count);
    expect(got.slice(1).every((h) => h === hours)).toBe(true);
  });

  it('counts back from the end: the oldest is shorter, there are no gaps', () => {
    const p = period(30 * DAY);
    const got = intervalsOf(p, []);
    expect(lengths(p)[0]).toBe(48);
    expect(got[0]!.start).toBe(p.start.toISOString());
    expect(got.at(-1)!.end).toBe(p.end.toISOString());
    for (let i = 1; i < got.length; i += 1) expect(got[i]!.start).toBe(got[i - 1]!.end);
  });

  it('start is in the first interval, an inner boundary in the later one, sums are complete', () => {
    const f = (critical: number, warning: number, suggestion: number) => ({
      findings: { ...NO_FINDINGS, critical, warning, suggestion, total: critical + warning + suggestion },
    });
    const runs = [run(0.001, f(1, 0, 0)), run(4, f(0, 2, 0)), run(4.001, f(0, 0, 3)), run(24, f(1, 1, 1))];
    const got = intervalsOf(period(DAY), runs);
    expect(got.map((i) => i.runs)).toEqual([1, 0, 0, 0, 1, 2]);
    expect(got[5]).toMatchObject({ critical: 1, warning: 2, suggestion: 0 });
    expect(got[4]).toMatchObject({ critical: 0, warning: 0, suggestion: 3 });
    expect(got[1]).toMatchObject({ runs: 0, critical: 0, warning: 0, suggestion: 0 });
    expect(got.reduce((n, i) => n + i.critical + i.warning + i.suggestion, 0)).toBe(9);
  });
});

describe('mostActiveAgentId (U2.4)', () => {
  const ids = new Set(['a', 'b']);
  it('is the agent with the most runs', () => {
    expect(mostActiveAgentId([run(1, { agentId: 'b' }), run(2), run(3)], ids)).toBe('a');
  });
  it('a tie goes to the agent whose last run started later', () => {
    const runs = [run(1, { agentId: 'b' }), run(2), run(3), run(4, { agentId: 'b' })];
    expect(mostActiveAgentId(runs, ids)).toBe('b');
  });
  it('deleted agents never win; only them → null', () => {
    const gone = [run(1, { agentId: null }), run(2, { agentId: null }), run(3, { agentId: null })];
    expect(mostActiveAgentId([...gone, run(4)], ids)).toBe('a');
    expect(mostActiveAgentId(gone, ids)).toBeNull();
    expect(mostActiveAgentId([], ids)).toBeNull();
  });
});

describe('buildAgentPerf: rows (U2.5)', () => {
  it('has a row for every agent and one group for all deleted ones', () => {
    const mine = [1, 2, 3, 4, 5, 6].map((h) => run(h, { agentId: 'a' }));
    const gone = [run(7, { agentId: null }), run(8, { agentId: null })];
    const res = perf([{ id: 'a', name: 'A' }, { id: 'idle', name: 'Idle' }], [...mine, ...gone]);

    expect(res.agents.map((a) => [a.agent_id, a.agent_name, a.runs])).toEqual([['a', 'A', 6], ['idle', 'Idle', 0]]);
    expect(res.agents[0]!.last_run_at).toBe(mine[0]!.ranAt.toISOString());
    expect(res.agents[0]!.recent_runs.map((r) => r.run_id)).toEqual(mine.slice(0, 5).map((r) => r.id));
    expect(res.agents[1]).toMatchObject({
      last_run_at: null,
      recent_runs: [],
      total_cost_usd: null,
      avg_duration_ms: null,
      accept_rate: null,
    });
    expect(res.deleted_agents).toMatchObject({ runs: 2, last_run_at: gone[0]!.ranAt.toISOString() });
    expect(res.summary.runs).toBe(8);
  });
  it('no runs of deleted agents → null', () => {
    expect(perf([{ id: 'a', name: 'A' }], [run(1)]).deleted_agents).toBeNull();
  });
  it('a run of an agent that is not in the list is still in the rows’ total', () => {
    expect(perf([], [run(1, { agentId: 'foreign' })]).deleted_agents?.runs).toBe(1);
  });
});

describe('costByModel (U2.6)', () => {
  it('uses the model of the run; no model is one item of its own; unknown cost is last', () => {
    const got = costByModel([
      run(1, { model: 'm2', costUsd: 0.1 }),
      run(2, { model: 'm1', costUsd: 0.2, costEstimated: true }),
      run(3, { model: 'm1', costUsd: 0.3 }),
      run(4, { model: 'm1', provider: 'openai', costUsd: 0.05 }),
      run(5, { model: null, provider: null, costUsd: null }),
      run(6, { model: null, costUsd: null }),
    ]);
    expect(got).toEqual([
      { provider: 'openrouter', model: 'm1', runs: 2, total_cost_usd: 0.5, estimated_cost_usd: 0.2 },
      { provider: 'openrouter', model: 'm2', runs: 1, total_cost_usd: 0.1, estimated_cost_usd: null },
      { provider: 'openai', model: 'm1', runs: 1, total_cost_usd: 0.05, estimated_cost_usd: null },
      { provider: null, model: null, runs: 2, total_cost_usd: null, estimated_cost_usd: null },
    ]);
  });
  it('sums by agent and by model equal the total', () => {
    const runs = Array.from({ length: 500 }, (_, i) =>
      run(i / 10, {
        agentId: [null, 'a', 'b'][i % 3]!,
        model: [null, 'm1', 'm2', 'm3'][i % 4]!,
        costUsd: i % 7 === 0 ? null : 0.1 + i / 977,
        costEstimated: i % 5 === 0,
      }),
    );
    const res = perf([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], runs);
    const sum = (xs: (number | null)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0);
    const total = res.summary.total_cost_usd!;
    const near = (x: number) => expect(Math.abs(x - total)).toBeLessThan(1e-9);
    near(sum([...res.agents.map((a) => a.total_cost_usd), res.deleted_agents!.total_cost_usd]));
    near(sum(res.cost_by_model.map((m) => m.total_cost_usd)));
    near(sum([res.summary.billed_cost_usd, res.summary.estimated_cost_usd]));
    expect(res.cost_by_model.reduce((n, m) => n + m.runs, 0)).toBe(500);
  });
});

describe('skillUse (U2.7)', () => {
  it('share of the runs with a record; renamed skill is one item with its newest name', () => {
    const got = skillUse([
      run(1, { skills: [{ id: 's1', name: 'new name' }, { id: 's2', name: 'zeta' }] }),
      run(2, { skills: [{ id: 's1', name: 'old name' }, { id: 's3', name: 'alpha' }] }),
      run(3, { skills: [] }),
      run(4, { skills: [{ id: 's1', name: 'old name' }] }),
      run(5, { skills: null }),
    ]);
    expect(got).toEqual({
      runs_with_data: 4,
      items: [
        { id: 's1', name: 'new name', runs: 3, share: 0.75 },
        { id: 's3', name: 'alpha', runs: 1, share: 0.25 },
        { id: 's2', name: 'zeta', runs: 1, share: 0.25 },
      ],
    });
  });
  it('nothing recorded → 0 runs with data', () => {
    expect(skillUse([run(1)])).toEqual({ runs_with_data: 0, items: [] });
  });
});

describe('buildAgentStats: history', () => {
  it('has every run; tokens are null for failed and cancelled runs (AC-33)', () => {
    const runs = [
      run(1, decided(1, 2, 4)),
      run(2, { status: 'failed', costUsd: null, costEstimated: true }),
      run(3, { status: 'cancelled', prId: null, prNumber: null, source: 'ci' }),
      ...Array.from({ length: 30 }, (_, i) => run(4 + i)),
    ];
    const res = buildAgentStats({
      period: period(30 * DAY),
      agent: { id: 'a', name: 'A' },
      runs,
      categories: [{ category: 'bug', count: 4 }],
    });
    expect(res.history).toHaveLength(33);
    expect(res.history[0]).toEqual({
      run_id: runs[0]!.id,
      started_at: runs[0]!.ranAt.toISOString(),
      status: 'done',
      duration_ms: 1000,
      cost_usd: 0.1,
      cost_estimated: false,
      pr_id: 'pr',
      pr_number: 1,
      tokens_in: 10,
      tokens_out: 5,
      findings_count: 4,
      source: 'local',
    });
    expect(res.history[1]).toMatchObject({ tokens_in: null, tokens_out: null, cost_usd: null, cost_estimated: false });
    expect(res.history[2]).toMatchObject({ tokens_in: null, tokens_out: null, pr_id: null, pr_number: null, source: 'ci' });
    expect(res.findings_by_category).toEqual([{ category: 'bug', count: 4 }]);
  });

  it('findings of a CI run are the saved number; a local run is still counted (SPEC-09 AC-43)', () => {
    const res = buildAgentStats({
      period: period(30 * DAY),
      agent: { id: 'a', name: 'A' },
      runs: [
        run(1, { source: 'ci', savedFindingsCount: 7 }),
        run(2, { source: 'ci', savedFindingsCount: null }),
        run(3, { savedFindingsCount: 9, ...decided(0, 0, 4) }),
      ],
      categories: [],
    });
    expect(res.history.map((r) => r.findings_count)).toEqual([7, 0, 4]);
  });
});
