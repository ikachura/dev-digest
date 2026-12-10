import { posix } from 'node:path';
import {
  DOC_EXTENSIONS,
  EXTERNAL_DOC_HOSTS,
  EXTERNAL_DOC_PATH_HINT,
  MAX_DOC_LINKS,
  MAX_ISSUE_LINKS,
} from './constants.js';

/**
 * Intent domain: detect linked issues and plan/spec docs in a PR body (D5).
 * Pure string parsing — no I/O. Everything here is untrusted author text.
 */

export interface RepoName {
  owner: string;
  name: string;
}

/** A same-repo issue reference. `ref` is the normalized `#N`. */
export interface IssueLink {
  number: number;
  ref: string;
}

export type DocLink =
  | { kind: 'repo_doc'; path: string; ref: string | null; raw: string }
  | { kind: 'external_doc'; url: string; raw: string };

const ISSUE_URL = String.raw`https?://(?:www\.)?github\.com/([\w.-]+)/([\w.-]+)/issues/(\d+)`;
const OWNER_REPO_REF = String.raw`([\w.-]+)/([\w.-]+)#(\d+)`;
const KEYWORDS = String.raw`close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|part\s+of|see|related\s+to`;

/** A keyword followed by `#N`, `owner/repo#N` or an issue URL. */
const KEYWORD_RE = new RegExp(
  String.raw`(?<![\w-])(?:${KEYWORDS})\b:?\s+(?:#(\d+)\b|${OWNER_REPO_REF}\b|${ISSUE_URL})`,
  'gi',
);
/** A standalone `owner/repo#N` (not part of a path or URL). */
const OWNER_REPO_RE = new RegExp(String.raw`(?<![\w./-])${OWNER_REPO_REF}\b`, 'g');
/** A standalone issue URL. */
const ISSUE_URL_RE = new RegExp(String.raw`(?<![\w/])${ISSUE_URL}\b`, 'gi');

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const isSameRepo = (owner: string, name: string, repo: RepoName): boolean =>
  same(owner, repo.owner) && same(name, repo.name);

/**
 * Remove fenced code blocks and inline code spans (replaced by spaces so match
 * offsets keep their order) — references inside code are not links.
 */
function stripCode(body: string): string {
  return body
    .replace(/```[\s\S]*?(?:```|$)/g, (m) => ' '.repeat(m.length))
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, (m) => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}

/**
 * Same-repo issues referenced by the body: closing keywords, `refs` / `part of`
 * / `see` / `related to` + `#N`, `owner/repo#N` and GitHub issue URLs. Other
 * repos are ignored. Deduped by number, in order of appearance, at most
 * MAX_ISSUE_LINKS.
 */
export function parseIssueLinks(body: string, repo: RepoName): IssueLink[] {
  const text = stripCode(body ?? '');
  const hits: { index: number; number: number }[] = [];

  for (const m of text.matchAll(KEYWORD_RE)) {
    const [, hash, o1, r1, n1, o2, r2, n2] = m;
    if (hash) hits.push({ index: m.index, number: Number(hash) });
    else if (o1 && r1 && n1 && isSameRepo(o1, r1, repo)) {
      hits.push({ index: m.index, number: Number(n1) });
    } else if (o2 && r2 && n2 && isSameRepo(o2, r2, repo)) {
      hits.push({ index: m.index, number: Number(n2) });
    }
  }
  for (const m of text.matchAll(OWNER_REPO_RE)) {
    const [, o, r, n] = m;
    if (o && r && n && isSameRepo(o, r, repo)) hits.push({ index: m.index, number: Number(n) });
  }
  for (const m of text.matchAll(ISSUE_URL_RE)) {
    const [, o, r, n] = m;
    if (o && r && n && isSameRepo(o, r, repo)) hits.push({ index: m.index, number: Number(n) });
  }

  hits.sort((a, b) => a.index - b.index);
  const seen = new Set<number>();
  const out: IssueLink[] = [];
  for (const h of hits) {
    if (!Number.isSafeInteger(h.number) || h.number <= 0 || seen.has(h.number)) continue;
    seen.add(h.number);
    out.push({ number: h.number, ref: `#${h.number}` });
    if (out.length >= MAX_ISSUE_LINKS) break;
  }
  return out;
}

const hasDocExtension = (path: string): boolean => {
  const lower = path.toLowerCase();
  return DOC_EXTENSIONS.some((ext) => lower.endsWith(ext));
};

/**
 * Normalize a repo-relative doc path: posix, no leading './', no empty or '.'
 * segments. Returns null for absolute paths, '..' traversal, NUL / control
 * characters, backslashes, or a non-doc extension.
 */
export function normalizeDocPath(raw: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(raw.trim());
  } catch {
    return null;
  }
  // eslint-disable-next-line no-control-regex
  if (!p || /[\x00-\x1f\\]/.test(p)) return null;
  if (p.startsWith('/') || p.startsWith('~')) return null;
  const segments = p.split('/');
  if (segments.some((s) => s === '..')) return null;
  const normalized = posix.normalize(segments.filter((s) => s !== '' && s !== '.').join('/'));
  if (!normalized || normalized === '.' || normalized.startsWith('..')) return null;
  return hasDocExtension(normalized) ? normalized : null;
}

/**
 * Query string and fragment removed, credentials dropped: only origin + path
 * may be stored or logged (D7 — query strings may carry tokens).
 */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url.split(/[?#]/, 1)[0] ?? '';
  }
}

const stripTrailingPunctuation = (s: string): string => s.replace(/[)\].,;:!?'"*_>]+$/, '');

const isExternalDocHost = (host: string): boolean =>
  EXTERNAL_DOC_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

/** Classify one absolute URL; null when it is not a doc link. */
function classifyUrl(raw: string, repo: RepoName, linkText: string): DocLink | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();

  if (host === 'github.com' || host === 'www.github.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    // /<owner>/<repo>/blob/<ref>/<path...>
    if (parts.length < 5 || parts[2] !== 'blob') return null;
    const [owner, name, , ref, ...rest] = parts as [string, string, string, string, ...string[]];
    const path = normalizeDocPath(rest.join('/'));
    if (!path) return null;
    if (isSameRepo(owner, name, repo)) return { kind: 'repo_doc', path, ref, raw };
    // other repo → read through raw.githubusercontent.com (D5 assumption)
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${name}/${ref}/${path
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    return { kind: 'external_doc', url: rawUrl, raw };
  }

  const isDoc =
    hasDocExtension(u.pathname) ||
    isExternalDocHost(host) ||
    EXTERNAL_DOC_PATH_HINT.test(u.pathname) ||
    EXTERNAL_DOC_PATH_HINT.test(linkText);
  return isDoc ? { kind: 'external_doc', url: u.toString(), raw } : null;
}

/** Bare relative paths worth reading: under specs/ or docs/, or any markdown file. */
const looksLikeBareDoc = (p: string): boolean => {
  const lower = p.toLowerCase().replace(/^\.\//, '');
  return (
    lower.startsWith('specs/') ||
    lower.startsWith('docs/') ||
    lower.endsWith('.md') ||
    lower.endsWith('.markdown')
  );
};

const MD_LINK_RE = /(!?)\[([^\]\n]{0,300})\]\(\s*<?([^\s()<>]+)>?(?:\s+"[^"\n]*")?\s*\)/g;
const BARE_URL_RE = /\bhttps?:\/\/[^\s<>()"'`]+/gi;
const BARE_PATH_RE = /(?<![\w/.:@#-])((?:\.\/)?(?:[\w.-]+\/)*[\w.-]+\.(?:md|markdown|txt))(?![\w/-])/gi;

/**
 * Plan/spec docs linked from the body (D5): markdown `[text](target)`, bare
 * URLs, and bare relative paths (`specs/…`, `docs/…`, `*.md`).
 * - relative path / same-repo `github.com/<o>/<r>/blob/<ref>/<path>` → `repo_doc`
 *   (only `.md|.markdown|.txt`; traversal, absolute, NUL rejected);
 * - other-repo blob → `external_doc` on raw.githubusercontent.com;
 * - other http(s) URLs → `external_doc` when they look like a doc (doc extension,
 *   known docs host, or a plan/spec word in the path or link text).
 * Images, issue/PR links and code are skipped. Deduped, at most MAX_DOC_LINKS.
 */
export function parseDocLinks(body: string, repo: RepoName): DocLink[] {
  let text = stripCode(body ?? '');
  const hits: { index: number; link: DocLink }[] = [];

  const consider = (index: number, target: string, linkText: string): void => {
    const t = stripTrailingPunctuation(target.trim());
    if (!t) return;
    let link: DocLink | null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
      link = classifyUrl(t, repo, linkText);
    } else {
      const path = normalizeDocPath(t.split(/[?#]/, 1)[0] ?? '');
      link = path ? { kind: 'repo_doc', path, ref: null, raw: t } : null;
    }
    if (link) hits.push({ index, link });
  };

  // 1) markdown links (images skipped); blank them out so steps 2–3 don't re-see them
  text = text.replace(MD_LINK_RE, (m: string, bang: string, label: string, target: string, offset: number) => {
    if (!bang) consider(offset, target, label);
    return ' '.repeat(m.length);
  });
  // 2) bare URLs
  text = text.replace(BARE_URL_RE, (m: string, offset: number) => {
    consider(offset, m, '');
    return ' '.repeat(m.length);
  });
  // 3) bare relative paths
  for (const m of text.matchAll(BARE_PATH_RE)) {
    const p = m[1];
    if (p && looksLikeBareDoc(p)) consider(m.index, p, '');
  }

  hits.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const out: DocLink[] = [];
  for (const { link } of hits) {
    const key = link.kind === 'repo_doc' ? `repo:${link.path}` : `ext:${redactUrl(link.url)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(link);
    if (out.length >= MAX_DOC_LINKS) break;
  }
  return out;
}

/** The stable, token-free ref of a doc link (used in Sources and in the hash). */
export function docLinkRef(link: DocLink): string {
  if (link.kind === 'repo_doc') return link.ref ? `${link.path}@${link.ref}` : link.path;
  return redactUrl(link.url);
}

/** Sorted link refs for the cache key (D2). */
export function linkRefs(issues: IssueLink[], docs: DocLink[]): string[] {
  return [
    ...issues.map((i) => `issue:${i.ref}`),
    ...docs.map((d) => `${d.kind}:${docLinkRef(d)}`),
  ].sort();
}
