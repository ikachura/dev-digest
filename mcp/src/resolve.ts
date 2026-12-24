import { ApiError, RunNotOnPrError, ToolError, type AgentInfo, type ApiClient, type RepoInfo } from './api-client.js';
import { clean, cleanName } from './format.js';

/** Turns what an agent knows (owner/name, PR number, agent name) into API ids. */

export interface ResolvedPr {
  id: string;
  /** `owner/name#number`, safe to return. */
  label: string;
}

export interface Resolver {
  resolveRepo(repo: string, signal?: AbortSignal): Promise<RepoInfo>;
  /** Always syncs with GitHub: the sync refreshes the head commit a run reviews. */
  resolvePrFresh(repo: RepoInfo, pr: number, signal?: AbortSignal): Promise<ResolvedPr>;
  /**
   * Run a read with a possibly cached PR id. A 404 from the read drops the
   * cached id, so the next call resolves it again. A run missing on a cached id
   * is looked up once more on a fresh one: the API lists no runs for a PR that
   * is gone, instead of a 404.
   */
  withPr<T>(
    repo: string,
    pr: number,
    signal: AbortSignal | undefined,
    read: (pr: ResolvedPr) => Promise<T>,
  ): Promise<T>;
  /** By id or case-insensitive name. `requireEnabled` refuses disabled agents. */
  resolveAgent(
    ref: string,
    opts: { requireEnabled: boolean },
    signal?: AbortSignal,
  ): Promise<AgentInfo>;
}

const MAX_LISTED = 10;

function listed(items: readonly string[]): string {
  if (items.length === 0) return 'none';
  const more = items.length - MAX_LISTED;
  return items.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

export function createResolver(api: ApiClient): Resolver {
  const prCache = new Map<string, ResolvedPr>();
  const cacheKey = (repo: string, pr: number): string => `${repo.toLowerCase()}#${pr}`;

  async function resolveRepo(repo: string, signal?: AbortSignal): Promise<RepoInfo> {
    const repos = await api.listRepos(signal);
    const found = repos.find((r) => r.full_name.toLowerCase() === repo.toLowerCase());
    if (found) return found;
    throw new ToolError(
      `Repository ${repo} is not connected to DevDigest. ` +
        `Connected: ${listed(repos.map((r) => clean(r.full_name, 140)))}. ` +
        'The user must add it in the DevDigest web app.',
    );
  }

  async function resolvePrFresh(repo: RepoInfo, pr: number, signal?: AbortSignal): Promise<ResolvedPr> {
    const label = `${clean(repo.full_name, 140)}#${pr}`;
    const pulls = await api.listPulls(repo.id, signal);
    const found = pulls.find((p) => p.number === pr);
    if (!found) {
      throw new ToolError(
        `Pull request ${label} was not found. Find the right number with: gh pr list --repo ` +
          `${clean(repo.full_name, 140)} --state all. If the number is right, DevDigest has not synced it ` +
          '(only recently updated PRs are): ask the user to check the GitHub token in DevDigest Settings.',
      );
    }
    const resolved = { id: found.id, label };
    prCache.set(cacheKey(repo.full_name, pr), resolved);
    return resolved;
  }

  return {
    resolveRepo,
    resolvePrFresh,

    async withPr(repo, pr, signal, read) {
      const key = cacheKey(repo, pr);
      const fresh = async (): Promise<ResolvedPr> =>
        resolvePrFresh(await resolveRepo(repo, signal), pr, signal);
      const cached = prCache.get(key);
      try {
        return await read(cached ?? (await fresh()));
      } catch (err) {
        if (err instanceof ApiError && err.httpStatus === 404) prCache.delete(key);
        if (!cached || !(err instanceof RunNotOnPrError)) throw err;
        const current = await fresh();
        if (current.id === cached.id) throw err;
        return read(current);
      }
    },

    async resolveAgent(ref, { requireEnabled }, signal) {
      const wanted = ref.trim().toLowerCase();
      const agents = await api.listAgents(signal);
      const byId = agents.find((a) => a.id.toLowerCase() === wanted);
      const matches = byId ? [byId] : agents.filter((a) => a.name.trim().toLowerCase() === wanted);
      const [agent] = matches;

      if (!agent) {
        const usable = requireEnabled ? agents.filter((a) => a.enabled) : agents;
        throw new ToolError(
          `No DevDigest agent is called "${clean(ref, 120)}". ` +
            `Available${requireEnabled ? ' (enabled)' : ''}: ${listed(usable.map((a) => cleanName(a.name)))}. ` +
            'Details: list_agents.',
        );
      }
      if (matches.length > 1) {
        throw new ToolError(
          `Several agents are called "${clean(ref, 120)}". Pass an id instead: ` +
            `${listed(matches.map((a) => `${a.id} (${a.enabled ? 'enabled' : 'disabled'})`))}.`,
        );
      }
      if (requireEnabled && !agent.enabled) {
        throw new ToolError(
          `Agent "${cleanName(agent.name)}" is disabled. The user must enable it in DevDigest, or choose another: ` +
            `${listed(agents.filter((a) => a.enabled).map((a) => cleanName(a.name)))}.`,
        );
      }
      return agent;
    },
  };
}
