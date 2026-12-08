/** Required create-agent fields (message keys under `create.fields`). */
export type RequiredAgentField = "name" | "model" | "systemPrompt";

/** Required fields still empty, in form order. Mirrors the server's `min(1)` rules. */
export function missingAgentFields(v: { name: string; model: string; systemPrompt: string }): RequiredAgentField[] {
  const out: RequiredAgentField[] = [];
  if (v.name.trim() === "") out.push("name");
  if (v.model.trim() === "") out.push("model");
  if (v.systemPrompt.trim() === "") out.push("systemPrompt");
  return out;
}
