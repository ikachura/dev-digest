import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadManifest } from './manifest.js';
import { RunnerError } from './errors.js';

const VALID_MANIFEST_YAML = `
id: "3f0c1c0e-1111-4222-8333-444455556666"
version: 3
name: "Security Reviewer"
provider: "openrouter"
model: "deepseek/deepseek-v4-flash"
system_prompt: "Review this PR for security issues."
skills: ["security-basics"]
strategy: "auto"
ci_fail_on: "critical"
`;

describe('manifest loading + validation', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'devdigest-runner-manifest-'));
    mkdirSync(path.join(dir, 'agents'), { recursive: true });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads and validates a well-formed manifest against the AgentManifest schema', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML);

    const manifest = loadManifest(dir, 'a');

    expect(manifest.name).toBe('Security Reviewer');
    expect(manifest.model).toBe('deepseek/deepseek-v4-flash');
    expect(manifest.skills).toEqual(['security-basics']);
    expect(manifest.ci_fail_on).toBe('critical');
  });

  it('fails clearly when the manifest fails schema validation (bad ci_fail_on)', () => {
    writeFileSync(
      path.join(dir, 'agents', 'a.yaml'),
      `
name: "Bad Agent"
model: "gpt-4.1"
system_prompt: "review"
ci_fail_on: "sometimes"
`,
    );

    expect(() => loadManifest(dir, 'a')).toThrow(RunnerError);
    expect(() => loadManifest(dir, 'a')).toThrow(/failed validation/i);
  });

  it('fails clearly when the manifest is missing required fields', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), 'name: "No model or prompt"\n');
    expect(() => loadManifest(dir, 'a')).toThrow(RunnerError);
  });

  it('reads only the named file (AC-23)', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML);
    writeFileSync(path.join(dir, 'agents', 'b.yaml'), VALID_MANIFEST_YAML.replace('Security', 'Other'));
    expect(loadManifest(dir, 'b').name).toBe('Other Reviewer');
    expect(() => loadManifest(dir, 'c')).toThrow(/agents\/c\.yaml \(ENOENT\)/);
  });

  it.each([undefined, '', '../agents/a', 'a.yaml', '-a', 'a\n'])('refuses the agent name %j', (slug) => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML);
    expect(() => loadManifest(dir, slug)).toThrow(/DEVDIGEST_AGENT/);
  });

  it('names the place of malformed YAML without its text', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), 'name: ok\nmodel: "unterminated\n  bad: [1, 2\n');
    expect(() => loadManifest(dir, 'a')).toThrow(
      /^The agent manifest agents\/a\.yaml is not valid YAML \(line \d+, column \d+\)$/,
    );
  });

  it('fails on a misspelled key instead of using the default gate', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), `${VALID_MANIFEST_YAML}\nci_fail_om: any\n`);
    expect(() => loadManifest(dir, 'a')).toThrow(/ci_fail_om/);
  });

  it('fails on a provider the runner cannot call', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML.replace('openrouter', 'anthropic'));
    expect(() => loadManifest(dir, 'a')).toThrow(/only openrouter/);
  });
});
