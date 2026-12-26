import { describe, it, expect } from 'vitest';
import type { CiPostAs, CiTrigger } from '@devdigest/shared';
import {
  buildAgentFiles,
  fingerprintOf,
  slugs,
  type ManifestAgent,
} from '../src/modules/ci/manifest.domain.js';
import { buildWorkflow } from '../src/modules/ci/workflow.domain.js';
import { CHECK_NAME, RUNNER_PATH, SECRET_NAME } from '../src/modules/ci/constants.js';

/** Files of an export (SPEC-09). That the runner reads them back is tested in agent-runner. */

const agent: ManifestAgent = {
  id: '3f0c1c0e-1111-4222-8333-444455556666',
  name: 'Security Reviewer',
  version: 7,
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
  system_prompt: 'You review.\n\n  Indented # not a comment: yes',
  strategy: 'auto',
  ci_fail_on: 'critical',
};

describe('slugs', () => {
  it('gives valid and different file names in the same order (U1.2)', () => {
    const names = ['foo', 'foo', 'foo-2', '_foo', '-foo', 'Безпека', '../../etc/passwd'];
    const res = slugs(names);
    expect(res).toEqual(['foo', 'foo-2', 'foo-2-2', 'foo-3', 'foo-4', 'skill', 'etc-passwd']);
    for (const s of res) expect(s).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
  });

  it('keeps generated names away from later real ones and limits the length', () => {
    expect(slugs(['a-2', 'a', 'a'])).toEqual(['a-2', 'a', 'a-3']);
    expect(slugs(['x'.repeat(500)])[0]).toHaveLength(80);
  });
});

describe('buildAgentFiles', () => {
  it('writes the manifest, each skill as sent and an empty memory, none editable', () => {
    const { agentSlug, files } = buildAgentFiles(agent, [
      { name: 'Rules', text: '### Rules\nbody without a line feed' },
      { name: 'rules', text: '### rules\nother\n' },
    ]);
    expect(agentSlug).toBe('security-reviewer');
    expect(files.map((f) => f.path)).toEqual([
      '.devdigest/agents/security-reviewer.yaml',
      '.devdigest/skills/rules.md',
      '.devdigest/skills/rules-2.md',
      '.devdigest/memory.jsonl',
    ]);
    expect(files.slice(1).map((f) => f.contents)).toEqual([
      '### Rules\nbody without a line feed',
      '### rules\nother\n',
      '',
    ]);
    expect(files.some((f) => f.editable)).toBe(false);
    expect(files[0]!.contents).toBe(`id: "3f0c1c0e-1111-4222-8333-444455556666"
version: 7
name: "Security Reviewer"
provider: "openrouter"
model: "deepseek/deepseek-v4-flash"
strategy: "auto"
ci_fail_on: "critical"
skills:
  - "rules"
  - "rules-2"
system_prompt: |2-
  You review.

    Indented # not a comment: yes
`);
  });

  it('names an agent without Latin letters and writes an empty skill list', () => {
    const { agentSlug, files } = buildAgentFiles({ ...agent, name: 'Рев’юер' }, []);
    expect(agentSlug).toBe('agent');
    expect(files[0]!.contents).toContain('\nskills: []\n');
  });

  it('quotes what a block would change, and no value can add a key', () => {
    const manifest = (patch: Partial<ManifestAgent>) =>
      buildAgentFiles({ ...agent, ...patch }, []).files[0]!.contents;
    expect(manifest({ system_prompt: 'ends\n' })).toContain('system_prompt: "ends\\n"\n');
    expect(manifest({ system_prompt: 'ends\n  ' })).toContain('system_prompt: "ends\\n  "\n');
    expect(manifest({ system_prompt: ' ' })).toContain('system_prompt: " "\n');
    expect(manifest({ system_prompt: 'a\r\nb' })).toContain('system_prompt: "a\\r\\nb"\n');
    expect(manifest({ system_prompt: 'a\u0085b\u2028' })).toContain('"a\\u0085b\\u2028"');
    expect(manifest({ name: 'x"\nci_fail_on: never' })).toContain(
      'name: "x\\"\\nci_fail_on: never"\n',
    );
  });
});

describe('fingerprintOf', () => {
  it('changes with a path, a text and a moved border between them', () => {
    const of = (path: string, contents: string) => fingerprintOf([{ path, contents }]);
    const all = [of('a', 'b'), of('ab', ''), of('', 'ab'), of('a', 'c')];
    expect(new Set(all).size).toBe(4);
    expect(of('a', 'b')).toBe(all[0]);
  });
});

describe('buildWorkflow (U1.3)', () => {
  const triggerSets: CiTrigger[][] = [['opened'], ['opened', 'synchronize', 'reopened']];
  const ways: CiPostAs[] = ['github_review', 'pr_comment', 'none'];
  const all = triggerSets.flatMap((triggers) =>
    ways.map((postAs) => ({
      triggers,
      postAs,
      text: buildWorkflow({ agentSlug: 'security-reviewer', triggers, postAs }),
    })),
  );
  /** Text of each step; the comment between two steps belongs to the first. */
  const stepsOf = (text: string) => text.split(/^ {6}- /m).slice(1);
  /** Scripts of `run:`, one-line and block ones. */
  const scriptsOf = (text: string) =>
    [...text.matchAll(/^ {8}run: (?:\|\n((?: {10}.*\n)+)|(.*)\n)/gm)].map((m) => m[1] ?? m[2]!);

  it.each(all)('$triggers $postAs: triggers and `edited`, rights, pins, key and name', (w) => {
    const { text } = w;
    expect(text).toContain(
      `    types: [${[...w.triggers, 'edited'].join(', ')}]\n\npermissions:\n` +
        `  contents: read\n  pull-requests: write\n\n`,
    );
    expect(text).toMatch(/\non:\n {2}pull_request:\n(?: {4}#.*\n)+ {4}types:/);
    expect(text).not.toContain('pull_request_target');
    expect(text.match(/permissions:/g)).toHaveLength(1);

    const uses = [...text.matchAll(/uses: (.*)/g)].map((m) => m[1]!);
    expect(uses).toHaveLength(3);
    for (const u of uses) expect(u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);

    const withKey = stepsOf(text).filter((s) => s.includes(SECRET_NAME));
    expect(withKey).toHaveLength(1);
    expect(withKey[0]).toContain(`run: node ${RUNNER_PATH}\n`);
    expect(withKey[0]).toContain(`DEVDIGEST_POST_AS: "${w.postAs}"`);
    expect(text).toContain(`\n  review:\n    name: ${CHECK_NAME}\n`);
    expect(text).toContain('cancel-in-progress: true');
    expect(text).toContain('    timeout-minutes: 15\n');
  });

  it('puts no expression into a script', () => {
    const scripts = scriptsOf(all[0]!.text);
    expect(scripts).toHaveLength(3);
    for (const s of scripts) expect(s).not.toContain('${{');
  });

  it('checks out only the reviewer from the base commit', () => {
    const [checkout] = stepsOf(all[0]!.text);
    expect(checkout).toContain('ref: ${{ github.event.pull_request.base.sha }}');
    expect(checkout).toContain('sparse-checkout: /.devdigest/\n');
    expect(checkout).toContain('persist-credentials: false');
  });

  it('runs every step after `installed` only when the reviewer is there', () => {
    const conditions = stepsOf(all[0]!.text).map((s) => /^ {8}if: (.*)$/m.exec(s)?.[1]);
    const ready = `steps.installed.outputs.ready == 'true'`;
    expect(conditions).toEqual([
      undefined,
      undefined,
      `\${{ ${ready} }}`,
      `\${{ ${ready} }}`,
      `\${{ !cancelled() && ${ready} }}`,
      `\${{ !cancelled() && ${ready} }}`,
    ]);
  });
});
