import type { MergedPulls, RepoRef } from '@devdigest/shared';

/**
 * Merged pull requests with their file paths over GraphQL: REST needs one request
 * per pull request for the files, GraphQL returns all of them in one.
 */

export type GraphqlFn = <T>(query: string, vars: Record<string, unknown>) => Promise<T>;

/** GitHub returns at most 100 files per page. */
const FILES_PAGE = 100;
/** Extra rounds for longer file lists; each round is one request for all of them. */
export const MAX_FILE_ROUNDS = 5;

interface FilesPage {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: ({ path: string } | null)[] | null;
}
interface FirstPage {
  repository: {
    pullRequest: { closedAt: string | null; files: FilesPage | null } | null;
    pullRequests: {
      pageInfo: { hasNextPage: boolean };
      nodes:
        | ({
            number: number;
            title: string;
            mergedAt: string | null;
            author: { login: string } | null;
            files: FilesPage | null;
          } | null)[]
        | null;
    };
  };
}
type NextPages = { repository: Record<string, { files: FilesPage | null } | null> };

const FILES = 'pageInfo { hasNextPage endCursor } nodes { path }';
const FIRST_QUERY = `query ($owner: String!, $name: String!, $number: Int!, $limit: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { closedAt files(first: ${FILES_PAGE}) { ${FILES} } }
    pullRequests(states: MERGED, first: $limit, orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes { number title mergedAt author { login } files(first: ${FILES_PAGE}) { ${FILES} } }
    }
  }
}`;

const pathsOf = (page: FilesPage | null) => (page?.nodes ?? []).flatMap((n) => (n ? [n.path] : []));

export async function fetchMergedPulls(
  graphql: GraphqlFn,
  repo: RepoRef,
  opts: { relativeTo: number; limit: number },
): Promise<MergedPulls> {
  const base = { owner: repo.owner, name: repo.name };
  const { repository } = await graphql<FirstPage>(FIRST_QUERY, {
    ...base,
    number: opts.relativeTo,
    limit: opts.limit,
  });

  const files = new Map<number, string[]>();
  let pending: { number: number; cursor: string }[] = [];
  /** A list that was not fully read must never pass for a complete one. */
  let incomplete = false;
  const collect = (number: number, page: FilesPage | null) => {
    files.set(number, [...(files.get(number) ?? []), ...pathsOf(page)]);
    if (!page) incomplete = true;
    else if (page.pageInfo.hasNextPage) {
      if (page.pageInfo.endCursor) pending.push({ number, cursor: page.pageInfo.endCursor });
      else incomplete = true;
    }
  };

  const nodes = (repository.pullRequests.nodes ?? []).flatMap((n) => (n?.mergedAt ? [n] : []));
  for (const n of nodes) collect(n.number, n.files);
  // A merged one can be in the list already; collecting it twice would double its paths.
  if (!files.has(opts.relativeTo)) collect(opts.relativeTo, repository.pullRequest?.files ?? null);
  if (!repository.pullRequest?.files) {
    throw new Error(`GitHub returned no file list for pull request #${opts.relativeTo}`);
  }

  for (let round = 0; pending.length > 0 && round < MAX_FILE_ROUNDS; round++) {
    const batch = pending;
    pending = [];
    const params = batch.map((_, i) => `$c${i}: String!`).join(', ');
    const fields = batch
      .map(
        (p, i) =>
          `p${i}: pullRequest(number: ${p.number}) { files(first: ${FILES_PAGE}, after: $c${i}) { ${FILES} } }`,
      )
      .join('\n');
    let next: NextPages;
    try {
      next = await graphql<NextPages>(
        `query ($owner: String!, $name: String!, ${params}) { repository(owner: $owner, name: $name) { ${fields} } }`,
        { ...base, ...Object.fromEntries(batch.map((p, i) => [`c${i}`, p.cursor])) },
      );
    } catch {
      incomplete = true; // the first pages are still a useful answer
      break;
    }
    batch.forEach((p, i) => collect(p.number, next.repository[`p${i}`]?.files ?? null));
  }

  return {
    pulls: nodes.map((n) => ({
      number: n.number,
      title: n.title,
      author: n.author?.login ?? 'unknown',
      merged_at: n.mergedAt!,
      files: files.get(n.number) ?? [],
    })),
    truncated: repository.pullRequests.pageInfo.hasNextPage || pending.length > 0 || incomplete,
    current: {
      closed_at: repository.pullRequest?.closedAt ?? null,
      files: files.get(opts.relativeTo) ?? [],
    },
  };
}
