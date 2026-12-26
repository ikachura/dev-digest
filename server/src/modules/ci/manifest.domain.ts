import { createHash } from 'node:crypto';
import type { Agent, CiFile } from '@devdigest/shared';
import { DEVDIGEST_DIR, MEMORY_PATH } from './constants.js';

/** The agent's files in the target repository. Pure; `agent-runner` reads them back. */

const MAX_SLUG = 80;

function slugOf(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[_-]+/, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/, '');
  return slug || fallback;
}

/**
 * A different, safe file name for each name, in the same order. The rule of the
 * runner (`agent-runner/src/skills.ts`): letters, digits, `_`, `-`; no leading `_` or `-`.
 */
export function slugs(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const base = slugOf(name, 'skill');
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    taken.add(slug);
    return slug;
  });
}

/** Characters YAML allows without an escape and never changes. No CR and no BOM. */
const PLAIN = /^[\t\n\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]*$/u;

/** A JSON string is a valid YAML string once the characters YAML forbids are escaped. */
function quoted(value: string): string {
  return JSON.stringify(value).replace(
    /[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** A readable block when it gives the exact text back, else a quoted string. */
function longText(value: string): string {
  // A blank last line belongs to the end of a block, which `-` cuts off.
  if (/(^|\n) *$/.test(value) || !PLAIN.test(value)) return quoted(value);
  const lines = value.split('\n').map((line) => (line === '' ? '' : `  ${line}`));
  return `|2-\n${lines.join('\n')}`;
}

export type ManifestAgent = Pick<
  Agent,
  'id' | 'name' | 'version' | 'provider' | 'model' | 'system_prompt' | 'strategy' | 'ci_fail_on'
>;

function manifestYaml(agent: ManifestAgent, skillSlugs: string[]): string {
  const skills = skillSlugs.length ? skillSlugs.map((s) => `\n  - ${quoted(s)}`).join('') : ' []';
  return `id: ${quoted(agent.id)}
version: ${agent.version}
name: ${quoted(agent.name)}
provider: ${quoted(agent.provider)}
model: ${quoted(agent.model)}
strategy: ${quoted(agent.strategy)}
ci_fail_on: ${quoted(agent.ci_fail_on)}
skills:${skills}
system_prompt: ${longText(agent.system_prompt)}
`;
}

/**
 * Manifest, one file per skill and an empty memory. `skills` are the ones a local
 * run sends (`toPromptSkills`); each file holds exactly its `text`.
 */
export function buildAgentFiles(
  agent: ManifestAgent,
  skills: { name: string; text: string }[],
): { agentSlug: string; files: CiFile[] } {
  const agentSlug = slugOf(agent.name, 'agent');
  const skillSlugs = slugs(skills.map((s) => s.name));
  const file = (path: string, contents: string): CiFile => ({ path, contents, editable: false });
  return {
    agentSlug,
    files: [
      file(`${DEVDIGEST_DIR}/agents/${agentSlug}.yaml`, manifestYaml(agent, skillSlugs)),
      ...skills.map((s, i) => file(`${DEVDIGEST_DIR}/skills/${skillSlugs[i]}.md`, s.text)),
      file(MEMORY_PATH, ''),
    ],
  };
}

/** SHA-256 over the path and text of each file, in order. */
export function fingerprintOf(files: Pick<CiFile, 'path' | 'contents'>[]): string {
  const input = JSON.stringify(files.map((f) => [f.path, f.contents]));
  return createHash('sha256').update(input).digest('hex');
}
