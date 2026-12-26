export interface LLMProvider {
  complete(prompt: string): Promise<string>;
}

export interface DiffSummary {
  title: string;
  summary: string;
  files: number;
}

export async function summarizeDiff(diff: string, llm: LLMProvider): Promise<DiffSummary> {
  if (!diff.trim()) throw new Error("empty diff");
  const reply = await llm.complete(`Summarize this diff as JSON {"title","summary"}:\n${diff}`);
  const { title, summary } = JSON.parse(reply) as { title: string; summary: string };
  return { title: title.trim(), summary: summary.trim(), files: diff.split("diff --git ").length - 1 };
}
