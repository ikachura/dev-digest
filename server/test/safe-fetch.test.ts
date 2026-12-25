import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dns from 'node:dns/promises';
import { fetchPublicText, SafeFetchError, type SafeFetchOptions } from '../src/platform/safe-fetch.js';
import { SingleFlight } from '../src/platform/single-flight.js';

/** SSRF-fenced fetcher (platform/safe-fetch.ts) + the single-flight helper. */

const UNTRUSTED: SafeFetchOptions = { maxBytes: 1024, timeoutMs: 1000, allowLoopbackUrls: false };
const USER_OWN: SafeFetchOptions = { ...UNTRUSTED, allowLoopbackUrls: true };

/** Hostname → addresses answered by the stubbed DNS lookup. */
const DNS: Record<string, string[]> = {
  'docs.example.com': ['93.184.216.34'],
  'internal.example.com': ['10.0.0.5'],
  'mixed.example.com': ['93.184.216.34', '192.168.1.10'],
  'localhost': ['127.0.0.1'],
};

const textResponse = (body: string | Uint8Array, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/plain' }, ...init });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.spyOn(dns, 'lookup').mockImplementation((async (host: string) => {
    const list = DNS[host];
    if (!list) throw new Error('ENOTFOUND');
    return list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  }) as unknown as typeof dns.lookup);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function expectCode(p: Promise<unknown>, code: SafeFetchError['code']): Promise<SafeFetchError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SafeFetchError);
  expect((err as SafeFetchError).code).toBe(code);
  return err as SafeFetchError;
}

describe('fetchPublicText', () => {
  it('fetches an https URL on a public host', async () => {
    fetchMock.mockResolvedValue(textResponse('# Spec\nhello'));
    const out = await fetchPublicText('https://docs.example.com/spec.md?token=x', UNTRUSTED);
    expect(out).toEqual({
      text: '# Spec\nhello',
      finalUrl: 'https://docs.example.com/spec.md?token=x',
      contentType: 'text/plain',
    });
    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(init.redirect).toBe('manual');
  });

  it('refuses plain http to a public host', async () => {
    await expectCode(fetchPublicText('http://docs.example.com/spec.md', UNTRUSTED), 'not_allowed');
    await expectCode(fetchPublicText('http://docs.example.com/spec.md', USER_OWN), 'not_allowed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses invalid URLs and URLs with credentials', async () => {
    await expectCode(fetchPublicText('not a url', UNTRUSTED), 'invalid_url');
    await expectCode(fetchPublicText('https://u:p@docs.example.com/a.md', UNTRUSTED), 'not_allowed');
  });

  it('refuses loopback when allowLoopbackUrls is false (names, IPv4, IPv6, mapped, DNS)', async () => {
    for (const url of [
      'https://localhost/a.md',
      'http://localhost:3001/a.md',
      'https://api.localhost/a.md',
      'https://127.0.0.1/a.md',
      'https://[::1]/a.md',
      'https://[::ffff:127.0.0.1]/a.md',
    ]) {
      await expectCode(fetchPublicText(url, UNTRUSTED), 'not_allowed');
    }
    DNS['sneaky.example.com'] = ['127.0.0.1'];
    await expectCode(fetchPublicText('https://sneaky.example.com/a.md', UNTRUSTED), 'not_allowed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows http on localhost only for the user\'s own URL (allowLoopbackUrls: true)', async () => {
    fetchMock.mockResolvedValue(textResponse('local'));
    const out = await fetchPublicText('http://localhost:8080/skill.md', USER_OWN);
    expect(out.text).toBe('local');
  });

  it('refuses hosts resolving to private, metadata or mixed addresses', async () => {
    await expectCode(fetchPublicText('https://internal.example.com/a.md', UNTRUSTED), 'not_allowed');
    await expectCode(fetchPublicText('https://mixed.example.com/a.md', UNTRUSTED), 'not_allowed');
    await expectCode(fetchPublicText('https://169.254.169.254/latest/meta-data', USER_OWN), 'not_allowed');
    await expectCode(fetchPublicText('https://[fd00::1]/a.md', USER_OWN), 'not_allowed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives fetch_failed when the host does not resolve or the request throws', async () => {
    await expectCode(fetchPublicText('https://nowhere.example.com/a.md', UNTRUSTED), 'fetch_failed');
    fetchMock.mockRejectedValue(new Error('ECONNRESET'));
    await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'fetch_failed');
  });

  it('re-checks every redirect hop: redirect to a private address is refused', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://internal.example.com/x' } }),
    );
    await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'not_allowed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a public page cannot redirect onto localhost, even for the user\'s own URL', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 301, headers: { location: 'http://localhost:3001/api' } }),
    );
    await expectCode(fetchPublicText('https://docs.example.com/a.md', USER_OWN), 'not_allowed');
  });

  it('follows a public redirect and reports the final URL; stops after maxRedirects', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/moved.md' } }))
      .mockResolvedValueOnce(textResponse('moved'));
    const out = await fetchPublicText('https://docs.example.com/a.md', UNTRUSTED);
    expect(out.finalUrl).toBe('https://docs.example.com/moved.md');

    fetchMock.mockReset();
    fetchMock.mockImplementation(
      async () => new Response(null, { status: 302, headers: { location: '/again.md' } }),
    );
    const err = await expectCode(
      fetchPublicText('https://docs.example.com/a.md', { ...UNTRUSTED, maxRedirects: 2 }),
      'fetch_failed',
    );
    expect(err.message).toBe('Too many redirects');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('enforces the byte cap (declared length and streamed body)', async () => {
    fetchMock.mockResolvedValueOnce(
      textResponse('x', { headers: { 'content-type': 'text/plain', 'content-length': '5000' } }),
    );
    await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'too_large');
    fetchMock.mockResolvedValueOnce(textResponse('y'.repeat(2048)));
    await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'too_large');
  });

  it('refuses a body with NUL bytes and binary content types as not_text', async () => {
    fetchMock.mockResolvedValueOnce(textResponse(new Uint8Array([0x61, 0x00, 0x62])));
    const nul = await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'not_text');
    expect(nul.reason).toBe('binary_body');
    fetchMock.mockResolvedValueOnce(textResponse('PK', { headers: { 'content-type': 'application/zip' } }));
    const type = await expectCode(fetchPublicText('https://docs.example.com/a.zip', UNTRUSTED), 'not_text');
    expect(type.reason).toBe('content_type');
  });

  it('maps a non-2xx answer to http_status with the status', async () => {
    fetchMock.mockResolvedValueOnce(textResponse('nope', { status: 403 }));
    const err = await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'http_status');
    expect(err.status).toBe(403);
    expect(err.message).toBe('The URL answered HTTP 403');
  });

  it('cancels the unread body of a redirect and of a non-2xx answer', async () => {
    const redirect = new Response('moved here', { status: 302, headers: { location: '/b.md' } });
    const denied = textResponse('nope', { status: 404 });
    const cancelRedirect = vi.spyOn(redirect.body!, 'cancel');
    const cancelDenied = vi.spyOn(denied.body!, 'cancel');
    fetchMock.mockResolvedValueOnce(redirect).mockResolvedValueOnce(denied);
    await expectCode(fetchPublicText('https://docs.example.com/a.md', UNTRUSTED), 'http_status');
    expect(cancelRedirect).toHaveBeenCalledTimes(1);
    expect(cancelDenied).toHaveBeenCalledTimes(1);
  });

  it('one deadline for every hop: an already-aborted caller signal stops before the first request', async () => {
    const err = await expectCode(
      fetchPublicText('https://docs.example.com/a.md', { ...UNTRUSTED, signal: AbortSignal.abort() }),
      'fetch_failed',
    );
    expect(err.message).toBe('Timed out fetching docs.example.com');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes the same signal to every redirect hop and stops when it aborts between hops', async () => {
    const ctrl = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      ctrl.abort();
      return new Response(null, { status: 302, headers: { location: '/b.md' } });
    });
    await expectCode(
      fetchPublicText('https://docs.example.com/a.md', { ...UNTRUSTED, signal: ctrl.signal }),
      'fetch_failed',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(init.signal?.aborted).toBe(true);
  });

  it('a hanging DNS lookup is cut by the deadline', async () => {
    vi.mocked(dns.lookup).mockImplementation((() => new Promise(() => {})) as unknown as typeof dns.lookup);
    const err = await expectCode(
      fetchPublicText('https://docs.example.com/a.md', { ...UNTRUSTED, timeoutMs: 20 }),
      'fetch_failed',
    );
    expect(err.message).toBe('Timed out fetching docs.example.com');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('SingleFlight', () => {
  it('shares one in-flight call per key and runs again after it settles', async () => {
    const flight = new SingleFlight<string, number>();
    let release!: (v: number) => void;
    const fn = vi.fn(() => new Promise<number>((r) => (release = r)));

    const a = flight.run('pr-1', fn);
    const b = flight.run('pr-1', fn);
    expect(fn).toHaveBeenCalledTimes(1);
    expect([flight.has('pr-1'), flight.has('pr-2')]).toEqual([true, false]);
    release(42);
    await expect(Promise.all([a, b])).resolves.toEqual([42, 42]);
    expect(flight.has('pr-1')).toBe(false);

    const fn2 = vi.fn(async () => 7);
    await expect(flight.run('pr-1', fn2)).resolves.toBe(7);
    expect(fn2).toHaveBeenCalledTimes(1);
  });

  it('keeps keys independent and clears the key after a rejection', async () => {
    const flight = new SingleFlight<string, number>();
    const fail = vi.fn(async () => {
      throw new Error('boom');
    });
    const other = vi.fn(async () => 1);
    const p1 = flight.run('a', fail);
    const p2 = flight.run('b', other);
    await expect(p1).rejects.toThrow('boom');
    await expect(p2).resolves.toBe(1);
    const retry = vi.fn(async () => 2);
    await expect(flight.run('a', retry)).resolves.toBe(2);
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
