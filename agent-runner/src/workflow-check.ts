import { parseAllDocuments } from 'yaml';

/**
 * Checks a workflow edited by hand, for the studio (`check-workflow`, SPEC-09 AC-6).
 * Returns why it is refused, or null. The reason goes back to the author of the text,
 * so it may quote it.
 */
export function refuseWorkflow(text: string): string | null {
  const docs = parseAllDocuments(text, { merge: true, logLevel: 'error' });
  if (docs.length !== 1) {
    return docs.length === 0 ? 'The workflow is empty.' : 'The workflow has more than one YAML document.';
  }
  const doc = docs[0]!;
  const error = doc.errors[0];
  if (error) {
    // The first line names the problem and its place; the rest is a drawing of it.
    return `The workflow is not valid YAML: ${error.message.split('\n')[0]!.replace(/:$/, '')}`;
  }

  let root: unknown;
  try {
    // Maps keep keys that are not strings; aliases are resolved here and may fail.
    root = doc.toJS({ mapAsMap: true });
  } catch {
    return 'The workflow is not valid YAML: an alias cannot be resolved.';
  }
  if (!(root instanceof Map)) return 'The workflow is not a YAML mapping.';

  for (const [key, value] of root) {
    // `on` is `true` for a YAML 1.1 reader.
    if (!['on', 'true'].includes(String(key).trim().toLowerCase())) continue;
    const events: unknown[] =
      value instanceof Map ? [...value.keys()] : Array.isArray(value) ? value : [value];
    if (events.some((e) => String(e).trim().toLowerCase() === 'pull_request_target')) {
      return 'The workflow must not run on pull_request_target: it would give secrets to code from forks.';
    }
  }
  return null;
}
