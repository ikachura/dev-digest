/**
 * Fetch ONE text resource from a URL someone else chose (a user's skill URL, a
 * link in an untrusted PR description) with an SSRF fence:
 *   - credentials in the URL are refused;
 *   - `allowLoopbackUrls: true` (the user's own URL): https to any public host,
 *     plain http only to this machine (localhost / 127.0.0.1 / ::1), and loopback
 *     addresses only when the ORIGINAL URL was a localhost one — a public page
 *     cannot redirect the server onto a local service (e.g. this API on :3001);
 *   - `allowLoopbackUrls: false` (untrusted URLs): https only, no loopback at all;
 *   - every hop's host must resolve to public addresses: private / link-local /
 *     metadata / CGNAT ranges are refused in every IPv6 spelling (url-guard.ts);
 *     redirects are followed by hand, at most `maxRedirects`, each re-checked;
 *   - ONE deadline (`timeoutMs`, optionally joined with the caller's `signal`)
 *     covers the whole fetch: every DNS lookup, every redirect hop and the body
 *     read; it is checked between hops. Unread bodies (redirects, non-2xx,
 *     binary) are cancelled so the socket is released at once;
 *   - a byte cap; binary content types and bodies with NUL bytes are refused
 *     (text only).
 * Known gap: the DNS answer is checked before the request, not pinned to it
 * (rebinding between the two is possible). Acceptable for a local single-user tool.
 *
 * Error messages carry the host at most, never the path or query (they may hold tokens).
 */
import dns from 'node:dns/promises';
import { isIP } from 'node:net';
import { isLoopbackHost, isLoopbackIp, isPublicOrLoopbackIp } from './url-guard.js';

export type SafeFetchErrorCode =
  | 'invalid_url'
  | 'not_allowed'
  | 'fetch_failed'
  | 'too_large'
  | 'not_text'
  | 'http_status';

/** Why a `not_text` refusal happened: declared binary type, or NUL bytes in the body. */
export type SafeFetchNotTextReason = 'content_type' | 'binary_body';

export class SafeFetchError extends Error {
  constructor(
    public readonly code: SafeFetchErrorCode,
    message: string,
    /** HTTP status of the final response (`http_status` only). */
    public readonly status?: number,
    /** Set on `not_text` only. */
    public readonly reason?: SafeFetchNotTextReason,
  ) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

export interface SafeFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  /** Most redirects followed (default 3). */
  maxRedirects?: number;
  /** true only for a URL the local user typed; false for anything derived from untrusted text. */
  allowLoopbackUrls: boolean;
  accept?: string;
  /** Caller's overall deadline (e.g. one for a whole batch of fetches); joined with `timeoutMs`. */
  signal?: AbortSignal;
}

export interface SafeFetchResult {
  text: string;
  finalUrl: string;
  contentType: string;
}

const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_ACCEPT = 'text/markdown, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1';
const BINARY_TYPE = /^(image|audio|video|font)\/|application\/(zip|pdf|octet-stream)/i;

const refuse = (message: string) => new SafeFetchError('not_allowed', message);

function parseUrl(raw: string, allowLoopbackUrls: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError('invalid_url', 'Not a valid URL');
  }
  if (url.username || url.password) throw refuse('URLs with credentials are not allowed');
  if (!allowLoopbackUrls) {
    if (url.protocol !== 'https:') throw refuse('Only https:// URLs are allowed');
    if (isLoopbackHost(url.hostname)) throw refuse('URLs pointing at this machine are not allowed');
    return url;
  }
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return url;
  throw refuse('Only https:// URLs (or http:// on localhost) are allowed');
}

/**
 * Every address the host resolves to must be public — or loopback, only when
 * `allowLoopback` (the user's own URL pointed at this machine).
 */
async function assertHostAllowed(url: URL, allowLoopback: boolean, signal: AbortSignal): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await underDeadline(dns.lookup(host, { all: true }), signal, url.host).catch((err: unknown) => {
        if (err instanceof SafeFetchError) throw err;
        return [];
      })).map((a) => a.address);
  if (addresses.length === 0) {
    throw new SafeFetchError('fetch_failed', `Could not resolve ${url.hostname}`);
  }
  if (!addresses.every(isPublicOrLoopbackIp)) {
    throw refuse('This host points to a private network address and cannot be fetched');
  }
  if (!allowLoopback && addresses.some(isLoopbackIp)) {
    throw refuse('Only a localhost URL may point at this machine');
  }
}

const timedOut = (host: string) => new SafeFetchError('fetch_failed', `Timed out fetching ${host}`);

/** Reject with a timeout as soon as `signal` aborts (dns.lookup takes no signal). */
function underDeadline<T>(work: Promise<T>, signal: AbortSignal, host: string): Promise<T> {
  if (signal.aborted) return Promise.reject(timedOut(host));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(timedOut(host));
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

/** Release a response whose body we will not read. */
const discard = (res: Response): Promise<void> => res.body?.cancel().catch(() => undefined) ?? Promise.resolve();

async function readCapped(res: Response, maxBytes: number, host: string): Promise<string> {
  const tooLarge = () => new SafeFetchError('too_large', `The response is larger than ${maxBytes} bytes`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw tooLarge();
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let step: Awaited<ReturnType<typeof reader.read>>;
    try {
      step = await reader.read();
    } catch {
      throw new SafeFetchError('fetch_failed', `Could not fetch ${host}`);
    }
    if (step.done) break;
    size += step.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(step.value);
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
  if (text.includes('\u0000')) {
    throw new SafeFetchError('not_text', 'The URL did not return a text file', undefined, 'binary_body');
  }
  return text;
}

/** Fetch the text behind `rawUrl`, fenced as described above. Throws `SafeFetchError` only. */
export async function fetchPublicText(rawUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  let url = parseUrl(rawUrl, opts.allowLoopbackUrls);
  const allowLoopback = opts.allowLoopbackUrls && isLoopbackHost(url.hostname);
  const deadline = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal ? AbortSignal.any([deadline, opts.signal]) : deadline;
  let res: Response | undefined;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (signal.aborted) throw timedOut(url.host);
    await assertHostAllowed(url, allowLoopback, signal);
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal,
        headers: { accept: opts.accept ?? DEFAULT_ACCEPT },
      });
    } catch {
      throw signal.aborted ? timedOut(url.host) : new SafeFetchError('fetch_failed', `Could not fetch ${url.host}`);
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await discard(res);
      let next: string;
      try {
        next = new URL(location, url).toString();
      } catch {
        throw new SafeFetchError('invalid_url', 'Not a valid URL');
      }
      url = parseUrl(next, opts.allowLoopbackUrls);
      continue;
    }
    break;
  }
  if (!res || (res.status >= 300 && res.status < 400)) {
    if (res) await discard(res);
    throw new SafeFetchError('fetch_failed', 'Too many redirects');
  }
  if (!res.ok) {
    await discard(res);
    throw new SafeFetchError('http_status', `The URL answered HTTP ${res.status}`, res.status);
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (BINARY_TYPE.test(contentType)) {
    await discard(res);
    throw new SafeFetchError('not_text', 'The URL did not return a text file', undefined, 'content_type');
  }
  const text = await readCapped(res, opts.maxBytes, url.host);
  return { text, finalUrl: url.toString(), contentType };
}
