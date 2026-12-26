import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml, YAMLParseError } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { RunnerError, errorKind } from './errors.js';
import { isSlug } from './skills.js';

export type { AgentManifest } from '@devdigest/shared';

/**
 * Loads and VALIDATES `.devdigest/agents/<agentSlug>.yaml`, the agent the workflow
 * names. Other manifests may lie next to it. The studio's export writes the file
 * (`server/src/modules/ci/manifest.domain.ts`); by the time it reaches CI it is
 * untrusted content, so nothing of it is used before the shared schema accepts it.
 * Errors name the file and the place, never its text.
 */
export function loadManifest(
  devdigestDir: string,
  agentSlug: string | undefined,
  readFile: typeof readFileSync = readFileSync,
): AgentManifest {
  if (!agentSlug || !isSlug(agentSlug)) {
    throw new RunnerError('DEVDIGEST_AGENT must name a manifest in .devdigest/agents, without ".yaml"');
  }
  const file = `agents/${agentSlug}.yaml`;

  let raw: string;
  try {
    raw = readFile(path.join(devdigestDir, 'agents', `${agentSlug}.yaml`), 'utf8') as unknown as string;
  } catch (err) {
    throw new RunnerError(`Cannot read the agent manifest ${file} (${errorKind(err)})`);
  }

  let parsed: unknown;
  try {
    // Without this level the parser prints its warnings, with text of the file.
    parsed = parseYaml(raw, { logLevel: 'error' });
  } catch (err) {
    const pos = err instanceof YAMLParseError ? err.linePos?.[0] : undefined;
    throw new RunnerError(
      `The agent manifest ${file} is not valid YAML${pos ? ` (line ${pos.line}, column ${pos.col})` : ''}`,
    );
  }

  // Strict: a misspelled key must fail, not silently fall back to a default gate.
  const result = AgentManifest.strict().safeParse(parsed);
  if (!result.success) {
    const places = result.error.issues.map((i) => {
      const keys = i.code === 'unrecognized_keys' ? i.keys.filter((k) => /^\w{1,40}$/.test(k)) : [];
      return `${i.path.join('.') || '(root)'}: ${[i.code, ...keys].join(' ')}`;
    });
    throw new RunnerError(`The agent manifest ${file} failed validation: ${places.join('; ')}`);
  }
  if (result.data.provider !== 'openrouter') {
    throw new RunnerError(
      `The agent manifest ${file} uses the provider ${result.data.provider}; the runner supports only openrouter`,
    );
  }
  return result.data;
}
