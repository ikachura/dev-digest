/**
 * The model's side of the onboarding tour: what it is asked, the shape of its answer
 * and what is taken from it (specs/SPEC-02-onboarding-generator.md). The answer can
 * add text and a diagram; it can never add a file, a command or a link.
 */
import { z } from 'zod';
import type { Onboarding, OnboardingFact, OnboardingFile, OnboardingReason } from '@devdigest/shared';
import { wrapUntrusted } from '@devdigest/reviewer-core';
import { ConfigError } from '../../platform/errors.js';
import type { SymbolRow } from '../repo-intel/types.js';
import {
  BLOCK_MAX_CHARS,
  DIAGRAM_LABEL_MAX_CHARS,
  DIAGRAM_MAX_NODES,
  FILE_LINE_MAX_CHARS,
  MODEL_INPUT_MAX_CHARS,
} from './constants.js';
import { cleanText, type PickedFile } from './tour.domain.js';

const Diagram = z.object({
  nodes: z.array(z.object({ id: z.string(), label: z.string() })),
  edges: z.array(z.object({ from: z.string(), to: z.string() })),
});
type Diagram = z.infer<typeof Diagram>;

const Explanation = z.object({ path: z.string(), text: z.string() });

const TourAnswerShape = z.object({
  overview: z.string(),
  /** A malformed diagram costs only the diagram, not the whole answer. */
  diagram: Diagram.nullable().catch(null),
  critical_paths: z.array(Explanation),
  reading_path: z.array(Explanation),
  first_tasks: z.array(Explanation),
});
export type TourAnswer = z.infer<typeof TourAnswerShape>;
/** `.catch` accepts any input, which `ZodType<T>` of the LLM port cannot express. */
export const TourAnswer = TourAnswerShape as unknown as z.ZodType<TourAnswer>;

/** A tour gets its time when it is saved. */
export type UnsavedTour = Omit<Onboarding, 'generated_at'>;

export interface TourFacts {
  readme: string | null;
  dependencies: string[];
  folders: string[];
  criticalPaths: PickedFile[];
  readingPath: string[];
  firstTasks: PickedFile[];
  symbols: Pick<SymbolRow, 'file' | 'name'>[];
  repoMap: string;
}

/**
 * The user message. Every repository text stands inside an `<untrusted>` block with a
 * constant label. Limits are applied to the escaped content, so a cut never touches
 * the closing tag.
 */
export function buildTourMessage(facts: TourFacts, systemChars: number): string {
  const names = new Map<string, string[]>();
  for (const { file, name } of facts.symbols) {
    names.set(file, [...(names.get(file) ?? []), name]);
  }
  const line = (path: string, fact: OnboardingFact | null) => {
    const declared = names.get(path);
    const text = [
      path,
      ...(fact ? [describeFact(fact)] : []),
      ...(declared ? [`declares ${[...new Set(declared)].join(', ')}`] : []),
    ].join(' | ');
    return `- ${cut(oneLine(text), FILE_LINE_MAX_CHARS)}`;
  };
  const files = (picked: PickedFile[]) => picked.map((f) => line(f.path, f.fact)).join('\n');

  const blocks = [
    block('readme', facts.readme ?? '', BLOCK_MAX_CHARS.readme),
    block('dependencies', facts.dependencies.map(oneLine).join(', '), BLOCK_MAX_CHARS.dependencies),
    block('folders', facts.folders.map(oneLine).join(', '), BLOCK_MAX_CHARS.folders),
    block('critical-paths', files(facts.criticalPaths), BLOCK_MAX_CHARS.files),
    block('reading-path', facts.readingPath.map((p) => line(p, null)).join('\n'), BLOCK_MAX_CHARS.files),
    block('first-tasks', files(facts.firstTasks), BLOCK_MAX_CHARS.files),
  ].filter((text) => text !== '');
  const head = ['Facts about the repository:', ...blocks].join('\n\n');

  const wrapper = '\n\n'.length + wrapUntrusted('repo-map', '').length;
  const room = MODEL_INPUT_MAX_CHARS - systemChars - head.length - wrapper;
  const map = room > 0 ? block('repo-map', facts.repoMap, room) : '';
  return map ? `${head}\n\n${map}` : head;
}

function block(label: string, content: string, maxChars: number): string {
  // The raw cut keeps the limit in characters of the source; the second one counts escapes.
  const safe = cut(content, maxChars).replaceAll('</untrusted>', '<\\/untrusted>');
  return safe.trim() ? wrapUntrusted(label, cut(safe, maxChars)) : '';
}

/** A cut can split an emoji; half of one is not valid text for the model or the database. */
function cut(text: string, maxChars: number): string {
  return cleanText(text.slice(0, maxChars));
}

/** File names may hold line breaks; one file is one line. */
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '_');
}

function describeFact(fact: OnboardingFact): string {
  switch (fact.kind) {
    case 'entry':
      return [
        ...(fact.routes.length > 0 ? [`routes: ${fact.routes.join(', ')}`] : []),
        ...(fact.crons.length > 0 ? [`cron jobs: ${fact.crons.join(', ')}`] : []),
      ].join('; ');
    case 'chain':
      return `import chain: ${fact.files.join(' -> ')}`;
    case 'comment':
      return `comment on line ${fact.line}: ${fact.text}`;
    case 'no_test':
      return 'no test file imports it';
  }
}

/** The tour with the model's texts, or null when the answer has no overview. */
export function applyAnswer(tour: UnsavedTour, answer: TourAnswer): UnsavedTour | null {
  const text = cleanText(answer.overview).trim();
  if (!text) return null;
  const explain = (files: OnboardingFile[], given: { path: string; text: string }[]) =>
    files.map((file) => {
      const found = given.find((e) => e.path === file.path);
      return { ...file, text: (found && cleanText(found.text).trim()) || null };
    });
  return {
    ...tour,
    reason: null,
    overview: { ...tour.overview, text, diagram: buildDiagram(answer.diagram) },
    critical_paths: explain(tour.critical_paths, answer.critical_paths),
    reading_path: explain(tour.reading_path, answer.reading_path),
    first_tasks: explain(tour.first_tasks, answer.first_tasks),
  };
}

/**
 * Mermaid text from the model's nodes and edges. The model never writes Mermaid
 * itself: with its own node ids and plain labels a diagram cannot hold links, images,
 * styles or HTML.
 */
export function buildDiagram(diagram: Diagram | null): string | null {
  const ids = new Map<string, string>();
  const lines: string[] = [];
  for (const node of diagram?.nodes ?? []) {
    if (ids.size >= DIAGRAM_MAX_NODES) break;
    const plain = node.label
      .replace(/[^\p{L}\p{N}._/\-:()@+,*]+/gu, ' ')
      // Mermaid reads a label as Markdown and refuses to draw a list.
      .replace(/^(?:\s*(?:[-+*]|\d+[.)])(?=\s|$))+/, '')
      .trim();
    const label = cut(plain, DIAGRAM_LABEL_MAX_CHARS).trim();
    if (!label || ids.has(node.id)) continue;
    const id = `n${ids.size}`;
    ids.set(node.id, id);
    lines.push(`  ${id}["${label}"]`);
  }
  if (ids.size < 2) return null;
  const edges = new Set<string>();
  for (const { from, to } of diagram?.edges ?? []) {
    const [a, b] = [ids.get(from), ids.get(to)];
    if (a && b && a !== b) edges.add(`  ${a} --> ${b}`);
  }
  return ['flowchart LR', ...lines, ...edges].join('\n');
}

/** Our name for a failed model call; the provider's own text is neither shown nor logged. */
export function reasonOfError(
  err: unknown,
): Extract<OnboardingReason, 'no_api_key' | 'model_timeout' | 'invalid_answer' | 'model_failed'> {
  if (err instanceof ConfigError) return 'no_api_key';
  const message = err instanceof Error ? err.message : '';
  if (/timed out/i.test(message)) return 'model_timeout';
  if (/failed schema/i.test(message)) return 'invalid_answer';
  return 'model_failed';
}
