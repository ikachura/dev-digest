import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
// Type-only (erased at runtime), so drizzle-kit never has to resolve the alias.
import type { CiTrigger } from '@devdigest/shared';
import { workspaces } from './core';
import { agents } from './agents';
import { agentRuns } from './runs';

/** An export of one agent to one repository; a repeated export updates the row. */
export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    /** GitHub's id: a repository created again under the same name has another one. */
    githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    /** Time of the last export. */
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
    agentVersion: integer('agent_version').notNull(),
    triggers: jsonb('triggers').$type<CiTrigger[]>().notNull(),
    postAs: text('post_as', { enum: ['github_review', 'pr_comment', 'none'] }).notNull(),
    /** Of the exported manifest and skills, to notice that an update is available. */
    fingerprint: text('fingerprint').notNull(),
    prUrl: text('pr_url'),
    /** Kept here because a failed re-run clears the values of its `ci_runs` row. */
    lastAcceptedVersion: integer('last_accepted_version'),
    lastAcceptedRunAt: timestamp('last_accepted_run_at', { withTimezone: true }),
  },
  (t) => ({
    uq: uniqueIndex('ci_installations_ws_agent_repo_uq').on(t.workspaceId, t.agentId, t.repo),
    agentIdx: index('ci_installations_agent_idx').on(t.agentId),
  }),
);

/** One row per GitHub Actions run; a new attempt updates it. */
export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
      onDelete: 'set null',
    }),
    githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull(),
    repo: text('repo').notNull(),
    githubRunId: bigint('github_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    /** Stays when the agent is deleted. */
    agentName: text('agent_name'),
    /** The `agent_runs` row of the last accepted attempt. */
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    prNumber: integer('pr_number'),
    ranAt: timestamp('ran_at', { withTimezone: true }),
    /** Null = read, but not listed (cancelled, or passed without a result). */
    status: text('status'),
    /** The failed check of a rejected run. */
    reason: text('reason'),
    verdict: text('verdict'),
    findingsCount: integer('findings_count'),
    costUsd: doublePrecision('cost_usd'),
    costEstimated: boolean('cost_estimated').notNull().default(false),
    durationMs: integer('duration_ms'),
    githubUrl: text('github_url'),
    source: text('source'),
  },
  (t) => ({
    uq: uniqueIndex('ci_runs_ws_repo_run_uq').on(t.workspaceId, t.githubRepoId, t.githubRunId),
    wsRanAtIdx: index('ci_runs_ws_ran_at_idx').on(t.workspaceId, t.ranAt),
    installationIdx: index('ci_runs_installation_idx').on(t.ciInstallationId),
  }),
);
