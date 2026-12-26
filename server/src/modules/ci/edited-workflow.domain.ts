const AGENT_VALUE =
  /^[^#\n]*?\bDEVDIGEST_AGENT["']?\s*:\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s,}#]+))/gm;

/**
 * Whether a workflow edited by hand still names the exported agent, everywhere it
 * names one. The file name of an agent follows its name, so an edit made before a
 * rename would run the old manifest or none. The text is already valid YAML.
 */
export function namesAgent(workflow: string, agentSlug: string): boolean {
  const named = [...workflow.matchAll(AGENT_VALUE)].map((m) => m[1] ?? m[2] ?? m[3]);
  return named.length > 0 && named.every((name) => name === agentSlug);
}
