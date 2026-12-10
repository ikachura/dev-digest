/**
 * Import a skill from a URL: fetch ONE markdown file and parse it like an
 * uploaded .md (parse only, never writes). The server makes the request, so it
 * goes through the SSRF-fenced `fetchPublicText` (platform/safe-fetch.ts) with
 * `allowLoopbackUrls: true`: the URL is the local user's own, so plain http to
 * localhost (a locally served file) is allowed; a public page still cannot
 * redirect onto this machine. Limits: URL_FETCH_TIMEOUT_MS, URL_MAX_REDIRECTS,
 * MAX_IMPORT_BYTES; the body must be text.
 */
import type { SkillImportPreview } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import { fetchPublicText, SafeFetchError } from '../../platform/safe-fetch.js';
import {
  MAX_IMPORT_BYTES,
  SkillErrorCode,
  URL_FETCH_TIMEOUT_MS,
  URL_MAX_REDIRECTS,
} from './constants.js';
import { isValidSkillName } from './helpers.js';
import { previewFromMarkdown } from './import.js';
import { nameHintFromUrl } from './url.domain.js';

/** Same codes, messages and HTTP statuses the skills URL import has always returned. */
function toAppError(err: SafeFetchError): AppError {
  switch (err.code) {
    case 'invalid_url':
      return new AppError(SkillErrorCode.invalidUrl, err.message, 422);
    case 'not_allowed':
      return new AppError(SkillErrorCode.urlNotAllowed, err.message, 422);
    case 'too_large':
      return new AppError(SkillErrorCode.fileTooLarge, 'The file is larger than 1 MB', 413);
    case 'not_text':
      return new AppError(
        SkillErrorCode.notText,
        err.reason === 'content_type'
          ? 'The URL did not return a markdown file'
          : 'The URL did not return a text file',
        422,
      );
    case 'http_status':
    case 'fetch_failed':
      return new AppError(SkillErrorCode.fetchFailed, err.message, 422);
  }
}

/** Fetch the markdown behind `rawUrl` (fenced, see above) and build a preview. */
export async function previewFromUrl(rawUrl: string, name?: string): Promise<SkillImportPreview> {
  let fetched: Awaited<ReturnType<typeof fetchPublicText>>;
  try {
    fetched = await fetchPublicText(rawUrl, {
      maxBytes: MAX_IMPORT_BYTES,
      timeoutMs: URL_FETCH_TIMEOUT_MS,
      maxRedirects: URL_MAX_REDIRECTS,
      allowLoopbackUrls: true,
      accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1',
    });
  } catch (err) {
    throw err instanceof SafeFetchError ? toAppError(err) : err;
  }

  const finalUrl = new URL(fetched.finalUrl);
  const preview = previewFromMarkdown(fetched.text, {
    sourceFile: finalUrl.toString(),
    nameHint: nameHintFromUrl(finalUrl),
  });
  // A name typed next to the URL wins over the file's frontmatter.
  const typed = name?.trim();
  return typed && isValidSkillName(typed) ? { ...preview, name: typed } : preview;
}
