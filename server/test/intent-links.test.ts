import { describe, it, expect } from 'vitest';
import {
  linkRefs,
  normalizeDocPath,
  parseDocLinks,
  parseIssueLinks,
  redactUrl,
} from '../src/modules/intent/links.domain.js';

const REPO = { owner: 'acme', name: 'payments-api' };

describe('parseIssueLinks', () => {
  it('finds closing keywords with and without colon, any case', () => {
    const body = 'Fixes #12. closes: #13\nRESOLVED #14';
    expect(parseIssueLinks(body, REPO).map((i) => i.number)).toEqual([12, 13, 14]);
  });

  it('finds refs / part of / see / related to', () => {
    const body = 'Part of #2, refs #3';
    expect(parseIssueLinks(body, REPO)).toEqual([
      { number: 2, ref: '#2' },
      { number: 3, ref: '#3' },
    ]);
    expect(parseIssueLinks('related to #7', REPO).map((i) => i.number)).toEqual([7]);
    expect(parseIssueLinks('see #8', REPO).map((i) => i.number)).toEqual([8]);
  });

  it('keeps same-repo owner/repo#N (case-insensitive) and ignores other repos', () => {
    const body = 'Fixes ACME/Payments-API#21 and other/lib#5, also acme/payments-api#22';
    expect(parseIssueLinks(body, REPO).map((i) => i.number)).toEqual([21, 22]);
  });

  it('keeps same-repo issue URLs only', () => {
    const body =
      'Context: https://github.com/acme/payments-api/issues/40 and https://github.com/x/y/issues/41';
    expect(parseIssueLinks(body, REPO).map((i) => i.number)).toEqual([40]);
  });

  it('ignores bare #N, URL fragments and code', () => {
    const body = 'Step #1 done. See https://example.com/page#12 and `fixes #99`\n```\ncloses #98\n```';
    expect(parseIssueLinks(body, REPO)).toEqual([]);
  });

  it('dedupes and caps at 3', () => {
    const body = 'fixes #1, fixes #1, closes #2, resolves #3, refs #4';
    expect(parseIssueLinks(body, REPO).map((i) => i.number)).toEqual([1, 2, 3]);
  });
});

describe('parseDocLinks', () => {
  it('reads relative markdown links and bare spec paths as repo docs', () => {
    const body = 'Plan: [plan](./specs/m3-intent-layer.md). Also docs/agent-prompts/README.md.';
    expect(parseDocLinks(body, REPO)).toEqual([
      { kind: 'repo_doc', path: 'specs/m3-intent-layer.md', ref: null, raw: './specs/m3-intent-layer.md' },
      { kind: 'repo_doc', path: 'docs/agent-prompts/README.md', ref: null, raw: 'docs/agent-prompts/README.md' },
    ]);
  });

  it('maps same-repo blob URLs to repo_doc with the ref', () => {
    const body = 'https://github.com/Acme/payments-api/blob/main/specs/rate-limit.md';
    expect(parseDocLinks(body, REPO)).toEqual([
      {
        kind: 'repo_doc',
        path: 'specs/rate-limit.md',
        ref: 'main',
        raw: 'https://github.com/Acme/payments-api/blob/main/specs/rate-limit.md',
      },
    ]);
  });

  it('maps other-repo blob URLs to external raw.githubusercontent.com', () => {
    const [link] = parseDocLinks('see https://github.com/other/lib/blob/v2/docs/design.md', REPO);
    expect(link).toMatchObject({
      kind: 'external_doc',
      url: 'https://raw.githubusercontent.com/other/lib/v2/docs/design.md',
    });
  });

  it('rejects traversal, absolute paths and non-doc extensions', () => {
    const body = '[a](../secrets.md) [b](/etc/passwd.md) [c](specs/../../x.md) [d](src/app.ts)';
    expect(parseDocLinks(body, REPO)).toEqual([]);
    expect(normalizeDocPath('specs/a\u0000.md')).toBeNull();
    expect(normalizeDocPath('specs//./a.md')).toBe('specs/a.md');
  });

  it('keeps external plan/spec links, skips images and unrelated URLs', () => {
    const body = [
      '![shot](https://user-images.example.com/plan.png)',
      'CI: https://ci.example.com/build/1',
      'Design: https://docs.google.com/document/d/abc/edit?usp=sharing',
      'https://github.com/acme/payments-api/pull/9',
    ].join('\n');
    const links = parseDocLinks(body, REPO);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ kind: 'external_doc' });
  });

  it('dedupes and caps at 5', () => {
    const body = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `specs/${n}.md specs/${n}.md`).join(' ');
    expect(parseDocLinks(body, REPO).map((d) => (d.kind === 'repo_doc' ? d.path : ''))).toEqual([
      'specs/a.md',
      'specs/b.md',
      'specs/c.md',
      'specs/d.md',
      'specs/e.md',
    ]);
  });
});

describe('redactUrl / linkRefs', () => {
  it('drops query string, fragment and credentials', () => {
    expect(redactUrl('https://user:pw@docs.example.com/plan.md?token=abc#x')).toBe(
      'https://docs.example.com/plan.md',
    );
    expect(redactUrl('not a url?token=1')).toBe('not a url');
  });

  it('builds sorted, token-free refs', () => {
    const docs = parseDocLinks('https://docs.example.com/plan.md?token=abc specs/a.md', REPO);
    const refs = linkRefs([{ number: 5, ref: '#5' }], docs);
    expect(refs).toEqual([
      'external_doc:https://docs.example.com/plan.md',
      'issue:#5',
      'repo_doc:specs/a.md',
    ]);
    expect(refs.join(' ')).not.toContain('token');
  });
});
