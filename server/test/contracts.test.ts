import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  PrBrief,
  PrBriefState,
  SmartDiff,
  SmartDiffRole,
  Conformance,
  Onboarding,
  OnboardingState,
  EvalRun,
  EvalCaseInput,
  EvalExpectation,
  EvalRunRecord,
  EvalLaunchRefusal,
  EvalRunRefusedDetails,
  EvalRunsStarted,
  PullEvalCases,
  EVAL_ERROR_CODES,
  ApiErrorBody,
  FindingCategory,
  Severity,
  MemoryItem,
  RunTrace,
  RunStats,
  RunSummary,
  PrMeta,
  Settings,
  Repo,
  PrDetail,
  ContextDocumentContent,
  DocumentAttachments,
  ProjectContextList,
  SetDocumentsBody,
  AgentPerf,
  AgentPerfRow,
  AgentRunMetrics,
  AgentStats,
  AgentManifest,
  CiExportInput,
  CiResultArtifact,
} from '@devdigest/shared';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: ['a.ts'] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('BlastRadius M4 fields: optional for legacy payloads, checked when present', () => {
    const legacy = {
      changed_symbols: [],
      downstream: [{ symbol: 'a', callers: [], endpoints_affected: [], crons_affected: [] }],
      summary: 's',
    };
    expect(BlastRadius.parse(legacy)).toEqual(legacy);

    const full = {
      ...legacy,
      downstream: [{ ...legacy.downstream[0], callers_total: 25 }],
      changed_files: 2,
      totals: { symbols: 1, callers: 25, endpoints: 1, crons: 0 },
      file_facts: [{ file: 'b.ts', endpoints: ['GET /x'], crons: [] }],
      degraded: true,
      reason: 'index_partial',
      indexed_sha: 'sha',
    };
    expect(BlastRadius.parse(full)).toEqual(full);
    expect(BlastRadius.safeParse({ ...full, totals: null, reason: null, indexed_sha: null }).success).toBe(true);
    expect(BlastRadius.safeParse({ ...full, reason: 'other' }).success).toBe(false);
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('SmartDiffRole has the 5 roles in display order (HW03)', () => {
    expect(SmartDiffRole.options).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const d = SmartDiff.parse({
      groups: [
        { role: 'tests', files: [{ path: 'a.test.ts', additions: 1, deletions: 0, finding_lines: [] }] },
      ],
      split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('tests');
  });

  it('AC-2, AC-7 (SPEC-02): Onboarding, a full tour, a skeleton and a state; an unknown reason is rejected', () => {
    const skeleton = {
      reason: 'index_off',
      commit: null,
      generated_at: '2026-12-25T10:00:00.000Z',
      index: null,
      overview: { text: null, diagram: null, dependencies: ['fastify'], folders: ['src'], routes: null },
      critical_paths: [],
      commands: ['npm install'],
      reading_path: [],
      first_tasks: [],
      missing: ['critical_paths', 'reading_path', 'first_tasks'],
    };
    const full = {
      ...skeleton,
      reason: null,
      commit: 'abc',
      index: { files: 3, source_files: 4, warning: ['too_large'] },
      overview: { ...skeleton.overview, text: 'An API.', diagram: 'flowchart LR', routes: 2 },
      critical_paths: [
        { path: 'a.ts', text: 'Entry.', fact: { kind: 'entry', routes: ['GET /a'], crons: [] } },
        { path: 'b.ts', text: null, fact: { kind: 'chain', files: ['a.ts', 'b.ts'] } },
      ],
      reading_path: [{ path: 'a.ts', text: null, fact: null }],
      first_tasks: [
        { path: 'a.ts', text: null, fact: { kind: 'comment', line: 3, text: 'TODO x' } },
        { path: 'b.ts', text: null, fact: { kind: 'no_test' } },
      ],
      missing: [],
    };
    expect(Onboarding.parse(skeleton)).toEqual(skeleton);
    expect(Onboarding.parse(full)).toEqual(full);
    const state = { tour: full, unavailable: null, generating: false, outdated: true, failure: 'model_timeout' };
    expect(OnboardingState.parse(state)).toEqual(state);
    expect(Onboarding.safeParse({ ...skeleton, reason: 'because' }).success).toBe(false);
  });

  it('AC-27 (SPEC-03): PrBrief with every missing kind, and its state', () => {
    const risk = {
      kind: 'data',
      title: 'Lost writes',
      explanation: 'Two writers.',
      severity: 'high',
      file_refs: ['a.ts', 'b.ts', 'c.ts'],
    };
    const brief = {
      commit: 'abc',
      indexed_sha: 'def',
      summary: 'Adds a cache.',
      risks: [risk],
      review_focus: [
        { file: 'a.ts', line: 3, reason: 'The lock.', source: 'pr' },
        { file: 'z.ts', line: 9, reason: 'The caller.', source: 'map' },
      ],
      left_out: { risks: false, review_focus: false },
      missing: [
        { kind: 'no_intent' },
        { kind: 'old_intent' },
        { kind: 'no_index', reason: 'no_data' },
        { kind: 'partial_index' },
        { kind: 'issue', ref: '#1', reason: 'no_token' },
        { kind: 'document', path: 'docs/a.md', reason: 'no_clone' },
        { kind: 'files', stored: 100, total: 329 },
        { kind: 'cut', part: 'description', refs: [] },
        { kind: 'left_out', part: 'issues', refs: ['#2'] },
      ],
    };
    expect(PrBrief.parse(brief)).toEqual(brief);
    const state = { brief, outdated: true, failure: 'model_timeout' };
    expect(PrBriefState.parse(state)).toEqual(state);
    const none = { brief: null, outdated: false, failure: null };
    expect(PrBriefState.parse(none)).toEqual(none);

    const accepts = (change: object) => PrBrief.safeParse({ ...brief, ...change }).success;
    expect(accepts({ indexed_sha: null, risks: [], review_focus: [], missing: [] })).toBe(true);
    expect(accepts({ risks: Array.from({ length: 5 }, () => risk) })).toBe(true);
    expect(accepts({ risks: Array.from({ length: 6 }, () => risk) })).toBe(false);
    expect(accepts({ review_focus: Array.from({ length: 6 }, () => brief.review_focus[0]) })).toBe(false);
    expect(accepts({ risks: [{ ...risk, file_refs: [] }] })).toBe(false);
    expect(accepts({ risks: [{ ...risk, file_refs: ['a', 'b', 'c', 'd'] }] })).toBe(false);
    expect(accepts({ risks: [{ ...risk, kind: 'bugs' }] })).toBe(false);
    expect(accepts({ review_focus: [{ ...brief.review_focus[0], line: 0 }] })).toBe(false);
    expect(accepts({ summary: '' })).toBe(false);
    expect(accepts({ missing: [{ kind: 'other' }] })).toBe(false);
  });

  it('Conformance / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        traces_passed: 17,
        traces_total: 20,
        spread: null,
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
    // Traces stored before M1 have no stats.cost_usd — they must still parse.
    expect(trace.stats.cost_usd).toBeUndefined();
  });

  it('RunTrace.context_documents: absent on older traces, checked when present', () => {
    const old = {
      config: { agent: 'Security Reviewer', model: 'gpt-4.1' },
      stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [],
      raw_output: '{}',
      memory_pulled: [],
      specs_read: ['specs/api.md'],
      log: [],
    };
    expect(RunTrace.parse(old).context_documents).toBeUndefined();
    expect(RunTrace.parse({ ...old, context_documents: null }).context_documents).toBeNull();

    const context_documents = {
      read: [{ ref: 'specs/api.md', tokens: 317, cut: false }],
      skipped: [{ path: 'docs/gone.md', reason: 'not_found' }],
    };
    expect(RunTrace.parse({ ...old, context_documents }).context_documents).toEqual(context_documents);
    expect(
      RunTrace.safeParse({
        ...old,
        context_documents: { read: [], skipped: [{ path: 'a.md', reason: 'other' }] },
      }).success,
    ).toBe(false);
  });

  it('project context responses', () => {
    const list = {
      repo_id: 'r', has_clone: false, version: null, folders: ['specs'], documents: [], total: 0, hidden: 0,
    };
    expect(ProjectContextList.parse(list)).toEqual(list);

    const tooLarge = {
      path: 'docs/big.md', type: 'docs', size: 262_145, status: 'too_large',
      content: null, injection_flags: [], used_by_agents: 0,
    };
    expect(ContextDocumentContent.parse(tooLarge)).toEqual(tooLarge);

    const missing = {
      path: 'docs/gone.md', type: null, size: null, status: 'not_found', tokens: null, suspicious: false,
    };
    const attachments = {
      repo_id: 'r',
      attached: [missing],
      inherited: [{ ...missing, via_skill: { id: 's', name: 'api-rules' } }],
      total_tokens: 0,
      token_limit: 20_000,
      over_limit: [{ path: 'docs/b.md', outcome: 'cut' }],
    };
    expect(DocumentAttachments.parse(attachments)).toEqual(attachments);
    expect(DocumentAttachments.safeParse({ ...attachments, inherited: [missing] }).success).toBe(false);
  });

  it('SetDocumentsBody limits the paths of a request', () => {
    const repo_id = '7b0f1a52-6c0e-4b39-9d57-0f6d3f1c2a11';
    const ok = (paths: string[]) => SetDocumentsBody.safeParse({ repo_id, paths }).success;
    expect(ok([])).toBe(true);
    expect(ok(['specs/b.md', 'specs/a.md'])).toBe(true);
    expect(ok(['specs/a.md', 'specs/a.md'])).toBe(false);
    expect(ok([''])).toBe(false);
    expect(ok(['a'.repeat(1024)])).toBe(true);
    expect(ok(['a'.repeat(1025)])).toBe(false);
    expect(ok(Array.from({ length: 500 }, (_, i) => `docs/${i}.md`))).toBe(true);
    expect(ok(Array.from({ length: 501 }, (_, i) => `docs/${i}.md`))).toBe(false);
    expect(SetDocumentsBody.safeParse({ repo_id: 'r', paths: [] }).success).toBe(false);
  });

  it('M1 cost fields: RunStats / RunSummary / PrMeta', () => {
    const base = { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' };
    expect(RunStats.parse({ ...base, cost_usd: 0.0013 }).cost_usd).toBe(0.0013);
    expect(RunStats.parse({ ...base, cost_usd: null }).cost_usd).toBeNull();

    const summary = {
      run_id: 'r', agent_id: null, agent_name: null, provider: null, model: null,
      status: 'done', error: null, duration_ms: 1, tokens_in: 1, tokens_out: 1,
      findings_count: 0, grounding: null, ran_at: null, score: null, blockers: null,
    };
    expect(RunSummary.parse({ ...summary, cost_usd: 0.01, cost_estimated: false }).cost_usd).toBe(0.01);
    // cost_usd / cost_estimated are required on RunSummary: the API always sends them.
    expect(RunSummary.safeParse(summary).success).toBe(false);
    expect(RunSummary.safeParse({ ...summary, cost_usd: 0.01 }).success).toBe(false);
    expect(RunStats.parse({ ...base, cost_usd: 0.0003, cost_estimated: true }).cost_estimated).toBe(true);

    const pr = {
      number: 1, title: 't', author: 'a', branch: 'b', base: 'main', head_sha: 's',
      additions: 0, deletions: 0, files_count: 0, status: 'open',
    };
    // GitHub-built PrMeta has no cost; the list endpoint adds it.
    expect(PrMeta.parse(pr).cost_usd).toBeUndefined();
    expect(PrMeta.parse({ ...pr, cost_usd: 0.014 }).cost_usd).toBe(0.014);
    expect(PrMeta.parse({ ...pr, cost_usd: 0.014, cost_estimated: true }).cost_estimated).toBe(true);
    // HW1: findings_summary is optional (GitHub-built PrMeta) and integer counts when present.
    expect(PrMeta.parse(pr).findings_summary).toBeUndefined();
    expect(PrMeta.parse({ ...pr, findings_summary: { CRITICAL: 1, WARNING: 0, SUGGESTION: 2 } }).findings_summary)
      .toEqual({ CRITICAL: 1, WARNING: 0, SUGGESTION: 2 });
    expect(PrMeta.safeParse({ ...pr, findings_summary: { CRITICAL: 1 } }).success).toBe(false);
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});

describe('Agent metrics contracts (SPEC-06)', () => {
  const START = '2026-11-26T09:00:00.000Z';
  const END = '2026-12-26T09:00:00.000Z';
  const period = { start: START, end: END };
  const metrics = {
    runs: 3,
    failed_runs: 1,
    total_cost_usd: 0.012,
    billed_cost_usd: 0.01,
    estimated_cost_usd: 0.002,
    runs_without_cost: 1,
    avg_cost_usd: 0.006,
    avg_duration_ms: 1500.5,
    accepted: 7,
    decisions: 9,
    accept_rate: 7 / 9,
  };
  const unknown = {
    runs: 1,
    failed_runs: 1,
    total_cost_usd: null,
    billed_cost_usd: null,
    estimated_cost_usd: null,
    runs_without_cost: 1,
    avg_cost_usd: null,
    avg_duration_ms: null,
    accepted: 0,
    decisions: 0,
    accept_rate: null,
  };
  const doneRun = {
    run_id: 'run-1',
    started_at: START,
    status: 'done',
    duration_ms: 1500,
    cost_usd: 0,
    cost_estimated: false,
  };
  const failedRun = {
    run_id: 'run-2',
    started_at: START,
    status: 'failed',
    duration_ms: null,
    cost_usd: null,
    cost_estimated: false,
  };
  const intervals = [
    { start: START, end: END, runs: 3, critical: 1, warning: 0, suggestion: 2 },
  ];

  const stats = {
    ...metrics,
    agent_id: 'a1',
    agent_name: 'Security Reviewer',
    period,
    intervals,
    findings_by_category: [{ category: 'security', count: 3 }],
    skills: { runs_with_data: 2, items: [{ id: 's1', name: 'no-secrets', runs: 1, share: 0.5 }] },
    history: [
      {
        ...doneRun,
        pr_id: 'pr-1',
        pr_number: 482,
        tokens_in: 100,
        tokens_out: 50,
        findings_count: 3,
        source: 'local',
      },
      {
        ...failedRun,
        pr_id: null,
        pr_number: null,
        tokens_in: null,
        tokens_out: null,
        findings_count: 0,
        source: 'ci',
      },
    ],
  };
  const row = {
    ...metrics,
    agent_id: 'a1',
    agent_name: 'Security Reviewer',
    last_run_at: START,
    recent_runs: [doneRun, failedRun],
  };
  const perf = {
    period,
    has_finished_runs: true,
    summary: metrics,
    most_active_agent_id: 'a1',
    intervals,
    agents: [row],
    deleted_agents: { ...unknown, last_run_at: START, recent_runs: [failedRun] },
    cost_by_model: [
      {
        provider: 'openrouter',
        model: 'deepseek/deepseek-v4-flash',
        runs: 2,
        total_cost_usd: 0.012,
        estimated_cost_usd: 0.002,
      },
      { provider: null, model: null, runs: 2, total_cost_usd: null, estimated_cost_usd: null },
    ],
  };

  // toEqual also proves that no field is dropped: z.object strips unknown keys.
  it('AgentStats round-trips, with unknown values as null', () => {
    expect(AgentStats.parse(stats)).toEqual(stats);
    expect(AgentStats.parse({ ...stats, ...unknown })).toEqual({ ...stats, ...unknown });
  });

  it('AgentPerf round-trips with deleted agents and an unknown model', () => {
    expect(AgentPerf.parse(perf)).toEqual(perf);
    const empty = {
      ...perf,
      has_finished_runs: false,
      summary: unknown,
      most_active_agent_id: null,
      agents: [{ ...row, ...unknown, last_run_at: null, recent_runs: [] }],
      deleted_agents: null,
      cost_by_model: [],
    };
    expect(AgentPerf.parse(empty)).toEqual(empty);
  });

  it('accepts at most 5 recent runs and only finished statuses', () => {
    const withRuns = (recent_runs: unknown[]) => AgentPerfRow.safeParse({ ...row, recent_runs });
    expect(withRuns(Array(5).fill(doneRun)).success).toBe(true);
    expect(withRuns(Array(6).fill(doneRun)).success).toBe(false);
    expect(withRuns([{ ...doneRun, status: 'running' }]).success).toBe(false);
  });

  it('every shared metric has the same schema in both answers (AC-6)', () => {
    const keys = Object.keys(AgentRunMetrics.shape) as (keyof typeof AgentRunMetrics.shape)[];
    expect(keys.sort()).toEqual(Object.keys(metrics).sort());
    for (const key of keys) {
      const schema = AgentRunMetrics.shape[key];
      expect(AgentStats.shape[key]).toBe(schema);
      expect(AgentPerfRow.shape[key]).toBe(schema);
      expect(AgentPerf.shape.summary.shape[key]).toBe(schema);
    }
  });
});

describe('Export to CI contracts (SPEC-09)', () => {
  const uuid = '3f0c1c0e-1111-4222-8333-444455556666';

  const result = {
    repository_id: 5_000_000_000,
    pr_number: 12,
    commit_sha: 'a'.repeat(40),
    run_id: 20_000_000_000,
    run_attempt: 1,
    agent_id: uuid,
    agent: 'Security Reviewer 🔒',
    agent_version: 3,
    provider: 'openrouter',
    model: 'deepseek/deepseek-v4-flash',
    runner_version: '0123456789ab',
    node_version: 'v22.1.0',
    verdict: 'request_changes',
    findings_count: 2,
    critical: 1,
    warning: 1,
    suggestion: 0,
    blockers: 1,
    grounding: '2/3 passed',
    tokens_in: 1000,
    tokens_out: 200,
    cost_usd: null,
    cost_estimated: false,
    duration_ms: 2 ** 31 - 1,
  };

  it('CiResultArtifact round-trips', () => {
    expect(CiResultArtifact.parse(result)).toEqual(result);
  });

  it.each([
    ['an extra key', { title: 'x' }],
    ['a control character', { agent: 'a\u0000b' }],
    ['a line feed', { grounding: 'a\n::error::b' }],
    ['a lone surrogate', { model: 'a\ud800' }],
    ['a text above 200 characters', { model: 'x'.repeat(201) }],
    ['a negative number', { findings_count: -1 }],
    ['a number above 2^31-1', { tokens_in: 2 ** 31 }],
    ['a fraction', { critical: 1.5 }],
    ['an unsafe id', { run_id: 2 ** 53 }],
    ['an infinite cost', { cost_usd: Infinity }],
    ['a short commit id', { commit_sha: 'abc1234' }],
    ['an agent id that is not a uuid', { agent_id: '1' }],
    ['a missing field', { verdict: undefined }],
  ])('CiResultArtifact refuses %s', (_name, patch) => {
    expect(CiResultArtifact.safeParse({ ...result, ...patch }).success).toBe(false);
  });

  it('AgentManifest needs the id and the version of the agent', () => {
    const manifest = { id: uuid, version: 1, name: 'A', model: 'm', system_prompt: 's' };
    expect(AgentManifest.safeParse(manifest).success).toBe(true);
    expect(AgentManifest.safeParse({ ...manifest, id: undefined }).success).toBe(false);
    expect(AgentManifest.safeParse({ ...manifest, version: 0 }).success).toBe(false);
  });

  it('CiExportInput: unique triggers, at least one, GitHub Actions only, workflow up to 64 KB', () => {
    const input = {
      repo: 'acme/api',
      action: 'open_pr',
      post_as: 'none',
      triggers: ['opened'],
      fingerprint: 'f',
      workflow: null,
    };
    const ok = (patch: object) => CiExportInput.safeParse({ ...input, ...patch }).success;
    expect(CiExportInput.parse(input)).toEqual({ ...input, target: 'gha' });
    expect(ok({ triggers: [] })).toBe(false);
    expect(ok({ triggers: ['opened', 'opened'] })).toBe(false);
    expect(ok({ triggers: ['closed'] })).toBe(false);
    expect(ok({ target: 'circle' })).toBe(false);
    expect(ok({ workflow: 'x'.repeat(64 * 1024) })).toBe(true);
    // 2 bytes each: the limit counts bytes, not characters.
    expect(ok({ workflow: 'є'.repeat(33 * 1024) })).toBe(false);
  });
});

describe('Eval contracts (SPEC-11)', () => {
  const run = {
    recall: null,
    precision: 0.5,
    citation_accuracy: 1,
    traces_passed: 1,
    traces_total: 2,
    spread: { recall: null, precision: [0.25, 1], citation_accuracy: [1, 1] },
  };
  const expectation = { type: 'must_find', file: 'src/a.ts', start_line: 1, end_line: 2 };

  it('EvalRun: a metric may have no value, but not a wrong one', () => {
    // null is kept and not turned into 0
    expect(EvalRun.parse(run)).toEqual(run);
    // a run without any value
    expect(EvalRun.safeParse({ ...run, precision: null, citation_accuracy: null, spread: null }).success).toBe(true);
    // a metric is a fraction, not a percentage
    expect(EvalRun.safeParse({ ...run, precision: 50 }).success).toBe(false);
    // a missing metric is an error, not "no value"
    expect(EvalRun.safeParse({ ...run, recall: undefined }).success).toBe(false);
  });

  it('EvalExpectation: labels are optional, an unknown key is refused', () => {
    const accepts = (patch: object) => EvalExpectation.safeParse({ ...expectation, ...patch }).success;
    // without labels
    expect(accepts({})).toBe(true);
    // with all labels
    expect(accepts({ severity: 'WARNING', category: 'perf', title: 'Slow' })).toBe(true);
    // a typo in a key would otherwise be lost without a word
    expect(accepts({ startLine: 1 })).toBe(false);
    // only the two types exist
    expect(accepts({ type: 'may_find' })).toBe(false);
    // half a line does not exist
    expect(accepts({ end_line: 2.5 })).toBe(false);
  });

  it('the labels of an expectation are those of a finding', () => {
    // knowledge.ts may not import findings.ts, so the values are written twice
    expect(EvalExpectation.shape.severity.unwrap().options).toEqual(Severity.options);
    // the same for the category
    expect(EvalExpectation.shape.category.unwrap().options).toEqual(FindingCategory.options);
  });

  it('EvalCaseInput leaves the limits of a case to checkEvalCase', () => {
    const input = {
      name: '',
      input_diff: '',
      input_meta: { title: null, description: null },
      expected_output: Array.from({ length: 21 }, () => expectation),
    };
    // refused later, with a code for each problem
    expect(EvalCaseInput.safeParse(input).success).toBe(true);
    // an id that Postgres could not read as a uuid is refused here
    expect(EvalCaseInput.safeParse({ ...input, finding_id: 'f1' }).success).toBe(false);
  });

  it('EvalRunRecord takes only the metrics of a saved score', () => {
    const record = {
      id: 'r', agent_id: 'a', agent_name: 'A', kind: 'full', status: 'done', reason: null, error: null,
      ran_at: '2026-01-15T12:00:00.000Z', duration_ms: 1, provider: 'openrouter', model: 'm', agent_version: 1,
      dataset_version: 1, scoring_version: 1, trials: 3, trials_total: 6, trials_finished: 6, trials_failed: 0,
      dropped_citations: 0, cost_usd: null, cost_estimated: false, trials_without_cost: 6, score: run,
    };
    // the case names of the score do not reach the lists
    expect(EvalRunRecord.parse({ ...record, score: { ...run, cases: [] } })).toEqual(record);
    // a run without a score
    expect(EvalRunRecord.safeParse({ ...record, status: 'failed', score: null }).success).toBe(true);
  });

  it('EvalRunsStarted names every agent, a skipped one with a known reason', () => {
    const agent = { id: 'a1', name: 'General Reviewer' };
    const answer = {
      started: [{ agent, run_id: 'r1' }],
      skipped: EvalLaunchRefusal.options.map((reason) => ({ agent, reason })),
    };
    // the three refusals of AC-26
    expect(EvalLaunchRefusal.options).toEqual(['no_cases', 'run_in_progress', 'no_api_key']);
    // no field is dropped
    expect(EvalRunsStarted.parse(answer)).toEqual(answer);
    // the page has a text only for known reasons
    expect(EvalRunsStarted.safeParse({ ...answer, skipped: [{ agent, reason: 'other' }] }).success).toBe(false);
    // a started run can be opened
    expect(EvalRunsStarted.safeParse({ ...answer, started: [{ agent }] }).success).toBe(false);
  });

  it('PullEvalCases is a list of findings with their case', () => {
    const list = [{ finding_id: 'f1', case_id: 'c1' }];
    // both ids are kept
    expect(PullEvalCases.parse(list)).toEqual(list);
    // a PR without cases
    expect(PullEvalCases.parse([])).toEqual([]);
    // the button needs the case it opens
    expect(PullEvalCases.safeParse([{ finding_id: 'f1' }]).success).toBe(false);
  });

  it('a refused launch fits the error body of the API', () => {
    const details = { reason: 'no_cases' };
    const body = { error: { code: EVAL_ERROR_CODES.run_refused, message: 'No cases', details } };
    // the usual envelope with the code of the plan
    expect(ApiErrorBody.parse(body)).toEqual({
      error: { code: 'eval_run_refused', message: 'No cases', details },
    });
    // the reason is in the details
    expect(EvalRunRefusedDetails.parse(body.error.details)).toEqual(details);
    // an unknown reason is refused
    expect(EvalRunRefusedDetails.safeParse({ reason: 'other' }).success).toBe(false);
    // the codes that the API table of the plan names
    expect(Object.values(EVAL_ERROR_CODES)).toEqual([
      'eval_run_refused',
      'finding_undecided',
      'finding_has_case',
      'eval_case_limit',
      'invalid_eval_case',
    ]);
  });
});
