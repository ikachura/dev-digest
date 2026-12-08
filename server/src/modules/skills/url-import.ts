/**
 * Import a skill from a URL: fetch ONE markdown file and parse it like an
 * uploaded .md (parse only, never writes). The server makes the request, so the
 * URL is fenced against SSRF:
 *   - https to any public host; plain http only to this machine (localhost /
 *     127.0.0.1 / ::1) for a locally served file;
 *   - every hop's host must resolve to public addresses (loopback only when the
 *     original URL was a localhost one — no public → localhost redirect), private /
 *     link-local / metadata ranges are refused; redirects are followed by hand,
 *     at most URL_MAX_REDIRECTS, each re-checked;
 *   - a timeout and the import size cap; the body must be text.
 * Known gap: the DNS answer is checked before the request, not pinned to it
 * (rebinding between the two is possible). Acceptable for a local single-user tool.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { SkillImportPreview } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import {
  MAX_IMPORT_BYTES,
  SkillErrorCode,
  URL_FETCH_TIMEOUT_MS,
  URL_MAX_REDIRECTS,
} from './constants.js';
import { isValidSkillName } from './helpers.js';
import { previewFromMarkdown } from './import.js';
import { isLoopbackHost, isLoopbackIp, isPublicOrLoopbackIp, nameHintFromUrl } from './url.domain.js';

const refuse = (message: string) => new AppError(SkillErrorCode.urlNotAllowed, message, 422);

function parseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(SkillErrorCode.invalidUrl, 'Not a valid URL', 422);
  }
  if (url.username || url.password) throw refuse('URLs with credentials are not allowed');
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return url;
  throw refuse('Only https:// URLs (or http:// on localhost) are allowed');
}

/**
 * Every address the host resolves to must be public — or loopback, but only when
 * the user's own URL pointed at this machine: a public page must not be able to
 * redirect the server onto a local service (e.g. this API on :3001).
 */
async function assertHostAllowed(url: URL, allowLoopback: boolean): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (addresses.length === 0) {
    throw new AppError(SkillErrorCode.fetchFailed, `Could not resolve ${url.hostname}`, 422);
  }
  if (!addresses.every(isPublicOrLoopbackIp)) {
    throw refuse('This host points to a private network address and cannot be fetched');
  }
  if (!allowLoopback && addresses.some(isLoopbackIp)) {
    throw refuse('Only a localhost URL may point at this machine');
  }
}

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_IMPORT_BYTES) {
    throw new AppError(SkillErrorCode.fileTooLarge, 'The file is larger than 1 MB', 413);
  }
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMPORT_BYTES) {
      await reader.cancel();
      throw new AppError(SkillErrorCode.fileTooLarge, 'The file is larger than 1 MB', 413);
    }
    chunks.push(value);
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
  if (text.includes('\u0000')) {
    throw new AppError(SkillErrorCode.notText, 'The URL did not return a text file', 422);
  }
  return text;
}

/** Fetch the markdown behind `rawUrl` (fenced, see above) and build a preview. */
export async function previewFromUrl(rawUrl: string, name?: string): Promise<SkillImportPreview> {
  let url = parseUrl(rawUrl);
  const allowLoopback = isLoopbackHost(url.hostname);
  let res: Response | undefined;
  for (let hop = 0; hop <= URL_MAX_REDIRECTS; hop++) {
    await assertHostAllowed(url, allowLoopback);
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(URL_FETCH_TIMEOUT_MS),
        headers: { accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
      });
    } catch {
      throw new AppError(SkillErrorCode.fetchFailed, `Could not fetch ${url.host}`, 422);
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      url = parseUrl(new URL(location, url).toString());
      continue;
    }
    break;
  }
  if (!res || (res.status >= 300 && res.status < 400)) {
    throw new AppError(SkillErrorCode.fetchFailed, 'Too many redirects', 422);
  }
  if (!res.ok) {
    throw new AppError(SkillErrorCode.fetchFailed, `The URL answered HTTP ${res.status}`, 422);
  }
  const type = res.headers.get('content-type') ?? '';
  if (/^(image|audio|video|font)\/|application\/(zip|pdf|octet-stream)/i.test(type)) {
    throw new AppError(SkillErrorCode.notText, 'The URL did not return a markdown file', 422);
  }

  const preview = previewFromMarkdown(await readCapped(res), {
    sourceFile: url.toString(),
    nameHint: nameHintFromUrl(url),
  });
  // A name typed next to the URL wins over the file's frontmatter.
  const typed = name?.trim();
  return typed && isValidSkillName(typed) ? { ...preview, name: typed } : preview;
}
