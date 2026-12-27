import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
// Type-only (erased at runtime), so drizzle-kit never has to resolve the alias.
import type {
  EvalCaseMeta,
  EvalCaseSnapshot,
  EvalConfig,
  EvalExpectation,
  EvalRunReason,
  EvalScore,
  Finding,
} from '@devdigest/shared';
import { now } from './_shared';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { findings } from './reviews';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    /** The finding the case was made from; the case outlives it. */
    findingId: uuid('finding_id').references(() => findings.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    inputDiff: text('input_diff').notNull(),
    inputMeta: jsonb('input_meta').$type<EvalCaseMeta>(),
    expectedOutput: jsonb('expected_output').$type<EvalExpectation[]>(),
    notes: text('notes'),
    createdAt: now(),
  },
  (t) => ({
    agentIdx: index('eval_cases_agent_idx').on(t.agentId),
    findingUq: uniqueIndex('eval_cases_finding_uq').on(t.findingId),
  }),
);

/** One launch of an agent, with its own copy of the cases and of the configuration. */
export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['full', 'case'] }).notNull(),
    status: text('status', {
      enum: ['running', 'done', 'partial', 'failed', 'cancelled'],
    }).notNull(),
    reason: text('reason').$type<EvalRunReason>(),
    error: text('error'),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    agentVersion: integer('agent_version').notNull(),
    config: jsonb('config').$type<EvalConfig>().notNull(),
    cases: jsonb('cases').$type<EvalCaseSnapshot[]>().notNull(),
    /** Version and key of the case set; null for a case run. */
    datasetVersion: integer('dataset_version'),
    datasetKey: text('dataset_key'),
    /** Trials per case. */
    trials: integer('trials').notNull(),
    scoringVersion: integer('scoring_version').notNull(),
    /** Null unless the run is `done` or `partial`. */
    score: jsonb('score').$type<EvalScore>(),
  },
  (t) => ({
    wsRanAtIdx: index('eval_runs_ws_ran_at_idx').on(t.workspaceId, t.ranAt),
    agentRanAtIdx: index('eval_runs_agent_ran_at_idx').on(t.agentId, t.ranAt),
    /** At most one run in progress per agent. */
    runningUq: uniqueIndex('eval_runs_agent_running_uq')
      .on(t.agentId)
      .where(sql`${t.status} = 'running'`),
  }),
);

/** One row per trial, inserted at the launch as `waiting`. */
export const evalRunResults = pgTable(
  'eval_run_results',
  {
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    /** No foreign key: the run stays readable when the case is deleted. */
    caseId: uuid('case_id').notNull(),
    /** From 1. */
    trial: integer('trial').notNull(),
    status: text('status', { enum: ['waiting', 'done', 'failed'] })
      .notNull()
      .default('waiting'),
    contentKey: text('content_key').notNull(),
    /** Kept findings. */
    findings: jsonb('findings').$type<Finding[]>().notNull().default([]),
    /** Dropped citations. */
    dropped: jsonb('dropped').$type<{ finding: Finding; reason: string }[]>().notNull().default([]),
    /** Null unless the trial is `done`. */
    passed: boolean('passed'),
    error: text('error'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    costEstimated: boolean('cost_estimated').notNull().default(false),
    /** A call of the trial has no known cost. */
    costIncomplete: boolean('cost_incomplete').notNull().default(false),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.runId, t.caseId, t.trial] }),
    caseIdx: index('eval_run_results_case_idx').on(t.caseId),
  }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
