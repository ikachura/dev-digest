import type { CiInstallation, CiPostAs, CiTarget, CiTrigger } from '@devdigest/shared';

/**
 * Rules of the installations (SPEC-09 AC-39..AC-41). Installations are compared by
 * GitHub's numeric repository id, never by the name: a repository created again
 * under the same name is another one.
 */

export interface Installation {
  id: string;
  agentId: string;
  agentName: string;
  repo: string;
  githubRepoId: number;
  targetType: CiTarget;
  /** Time of the last export. */
  installedAt: Date;
  agentVersion: number;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  fingerprint: string;
  prUrl: string | null;
  lastAcceptedVersion: number | null;
  lastAcceptedRunAt: Date | null;
}

export type LastRun = NonNullable<CiInstallation['last_run']>;

/**
 * Name of the agent that replaced this one: the repository's last accepted result
 * is of that agent, and it was exported later.
 */
export function replacedBy(installation: Installation, all: readonly Installation[]): string | null {
  let last: (Installation & { lastAcceptedRunAt: Date }) | null = null;
  for (const other of all) {
    const at = other.lastAcceptedRunAt;
    if (other.githubRepoId !== installation.githubRepoId || !at) continue;
    if (!last || at > last.lastAcceptedRunAt) last = { ...other, lastAcceptedRunAt: at };
  }
  if (!last || last.id === installation.id) return null;
  return last.installedAt > installation.installedAt ? last.agentName : null;
}

/** `all` = every installation of the workspace. `fingerprint` = of the files generated now. */
export function toInstallationDto(
  installation: Installation,
  all: readonly Installation[],
  fingerprint: string,
  lastRun: LastRun | null,
): CiInstallation {
  const replaced = replacedBy(installation, all);
  return {
    id: installation.id,
    agent_id: installation.agentId,
    repo: installation.repo,
    target_type: installation.targetType,
    installed_at: installation.installedAt.toISOString(),
    agent_version: installation.agentVersion,
    last_accepted_version: installation.lastAcceptedVersion,
    triggers: installation.triggers,
    post_as: installation.postAs,
    pr_url: installation.prUrl,
    update_available: installation.fingerprint !== fingerprint,
    replaced_by: replaced,
    active: installation.lastAcceptedVersion !== null && replaced === null,
    last_run: lastRun,
  };
}
