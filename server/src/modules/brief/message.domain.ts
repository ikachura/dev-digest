import type { BlastRadius, BriefMissing, BriefPart, ChatMessage, PrIntentRecord } from '@devdigest/shared';
import { renderIntentBlock, wrapUntrusted } from '@devdigest/reviewer-core';
import { TRUNCATED_MARK } from '../project-context/constants.js';
import { cutToBudget } from '../project-context/selection.domain.js';
import type { TokenCounter } from '../project-context/types.js';
import { classifyFile } from '../smart-diff/classify.domain.js';
import { ROLE_ORDER } from '../smart-diff/constants.js';
import { BRIEF_TOKEN_LIMIT } from './constants.js';
import { knownLines, uniqueFiles, type BriefFile } from './known-lines.domain.js';

/** The model's input: which facts it gets and how much of them (AC-11, AC-13). Pure. */

export interface BriefFacts {
  title: string;
  body: string;
  intent: PrIntentRecord | null;
  blast: BlastRadius;
  files: BriefFile[];
  issues: { ref: string; text: string }[];
  documents: { path: string; text: string }[];
}

/** A text that may be cut to fit; issues and documents are one item each. */
interface Item {
  part: BriefPart;
  /** Issue or path; null for the parts that are one item. */
  ref: string | null;
  label: string;
  content: string;
  /** Cut at a line break. */
  isList: boolean;
}

const HEADING = 'Facts about the pull request:';

/**
 * System and user message, together at most BRIEF_TOKEN_LIMIT tokens. An item is taken
 * whole only while the next one can still be shown, at least as its `[truncated]` mark,
 * so the first item that does not fit always carries the mark.
 */
export function buildBriefMessages(
  facts: BriefFacts,
  system: string,
  counter: TokenCounter,
): { messages: ChatMessage[]; inputTokens: number; missing: BriefMissing[] } {
  const intent = facts.intent ? renderIntentBlock(facts.intent) : '';
  const head = [
    HEADING,
    wrapUntrusted('pr-title', facts.title),
    ...(intent ? [wrapUntrusted('pr-intent', intent)] : []),
  ];
  const items = itemsOf(facts);
  const room = BRIEF_TOKEN_LIMIT - counter.count(system);
  /** Tokens of the user message, or null when it does not fit. */
  const measure = (blocks: string[]): number | null => {
    const user = [...head, ...blocks].join('\n\n');
    if (isFarOver(user, room, counter)) return null;
    const tokens = counter.count(user);
    return tokens <= room ? tokens : null;
  };
  const result = (blocks: string[], tokens: number, missing: BriefMissing[]) => ({
    messages: [
      { role: 'system' as const, content: system },
      { role: 'user' as const, content: [...head, ...blocks].join('\n\n') },
    ],
    inputTokens: BRIEF_TOKEN_LIMIT - room + tokens,
    missing,
  });

  const all = items.map((item) => blockOf(item, item.content));
  const allTokens = measure(all);
  if (allTokens !== null) return result(all, allTokens, []);

  // The input only grows with each whole item, so the first one that does not fit is
  // found by halves: hundreds of documents would take seconds to measure one by one.
  let first = 0;
  let last = items.length - 1;
  while (first < last) {
    const middle = (first + last) >> 1;
    const next = blockOf(items[middle + 1]!, TRUNCATED_MARK);
    if (measure([...all.slice(0, middle + 1), next]) === null) last = middle;
    else first = middle + 1;
  }
  const item = items[first];
  if (!item) throw noRoom();
  const send = (content: string) => {
    const blocks = [...all.slice(0, first), blockOf(item, content)];
    return { blocks, tokens: counter.count([...head, ...blocks].join('\n\n')) };
  };
  const smallest = send(TRUNCATED_MARK).tokens;
  if (smallest > room) throw noRoom();
  // Tokens can merge where texts meet, so the finished message is counted again.
  for (let budget = room - smallest + counter.count(TRUNCATED_MARK); ; ) {
    const content = cutItem(item, budget, counter);
    const { blocks, tokens } = send(content);
    if (tokens <= room) return result(blocks, tokens, missingFrom(items, first));
    budget -= tokens - room;
  }
}

function noRoom(): Error {
  return new Error('PR brief: system text, title and intent leave no room for the facts');
}

function itemsOf(facts: BriefFacts): Item[] {
  const single = (part: BriefPart, label: string, content: string, isList: boolean): Item => ({
    part,
    ref: null,
    label,
    content,
    isList,
  });
  return [
    single('files', 'pr-files', describeFiles(facts.files), true),
    single('callers', 'blast-callers', describeCallers(facts.blast, facts.files), true),
    single('description', 'pr-description', facts.body, false),
    ...facts.issues
      .filter(({ text }) => text.trim())
      .map(({ ref, text }) => ({
        ...single('issues', 'linked-issue', `Issue: ${oneLine(ref)}\n${text}`, false),
        ref,
      })),
    ...facts.documents
      .filter(({ text }) => text.trim())
      .map(({ path, text }) => ({
        ...single('documents', 'project-document', `Document: ${oneLine(path)}\n${text}`, false),
        ref: path,
      })),
  ]
    .filter((item) => item.content.trim())
    // Escaped before any cut: afterwards it would make the text longer again.
    .map((item) => ({
      ...item,
      content: item.content.trim().replaceAll('</untrusted>', '<\\/untrusted>'),
    }));
}

/** `path (+a -d) lines 3-9, 14`, source code first, lock files last. */
function describeFiles(files: BriefFile[]): string {
  const unique = uniqueFiles(files).map((file) => ({ file, role: classifyFile(file.path) }));
  return ROLE_ORDER.flatMap((role) => unique.filter((f) => f.role === role))
    .map(({ file }) => {
      const lines = asRanges(knownLines(file.patch));
      return `${oneLine(file.path)} (+${file.additions} -${file.deletions})${lines && ` lines ${lines}`}`;
    })
    .join('\n');
}

function asRanges(lines: number[]): string {
  const ranges: [number, number][] = [];
  for (const line of lines) {
    const last = ranges.at(-1);
    if (last && last[1] === line - 1) last[1] = line;
    else ranges.push([line, line]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ');
}

/** Callers per changed symbol. Lines in a PR file are of the default branch, so they are not given. */
function describeCallers(blast: BlastRadius, files: BriefFile[]): string {
  const changed = new Set(files.map((file) => file.path));
  return blast.downstream
    .flatMap((impact) => {
      const total = impact.callers_total ?? impact.callers.length;
      const lines = [
        [
          `${impact.symbol}: ${total} caller${total === 1 ? '' : 's'}`,
          ...(impact.endpoints_affected.length > 0
            ? [`endpoints: ${impact.endpoints_affected.join(', ')}`]
            : []),
          ...(impact.crons_affected.length > 0
            ? [`cron jobs: ${impact.crons_affected.join(', ')}`]
            : []),
        ].join('; '),
        ...impact.callers.map(({ file, line, name }) => {
          if (changed.has(file)) return `- ${file} in ${name} (changed by this pull request)`;
          return `- ${file}${line > 0 ? `:${line}` : ''} in ${name}`;
        }),
      ];
      return [...new Set(lines.map(oneLine))];
    })
    .join('\n');
}

/** Names may hold line breaks; one file or caller is one line. */
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '_');
}

function blockOf(item: Item, content: string): string {
  return wrapUntrusted(item.label, content);
}

/** The start of an item with the mark; always shorter than the item itself. */
function cutItem(item: Item, budget: number, counter: TokenCounter): string {
  const { content, isList } = item;
  const { text } = cutToBudget(content.replace(/.$/su, ''), budget, counter);
  const kept = text.slice(0, -TRUNCATED_MARK.length);
  if (isList && content[kept.length] !== '\n') {
    const lineEnd = kept.lastIndexOf('\n');
    if (lineEnd > 0) return kept.slice(0, lineEnd) + TRUNCATED_MARK;
  }
  return text;
}

/** The item at `first` was cut, everything after it was left out. */
function missingFrom(items: Item[], first: number): BriefMissing[] {
  const { part, ref } = items[first]!;
  const after = new Map<BriefPart, string[]>();
  for (const item of items.slice(first + 1)) {
    after.set(item.part, [...(after.get(item.part) ?? []), ...(item.ref === null ? [] : [item.ref])]);
  }
  return [
    { kind: 'cut', part, refs: ref === null ? [] : [ref] },
    ...[...after].map(([part, refs]) => ({ kind: 'left_out' as const, part, refs })),
  ];
}

const COUNT_BLOCK_CHARS = 2000;
/** More than one border between blocks can add to the count. */
const BORDER_TOKENS = 50;

/** A quick no for texts far above the limit: counting a whole document of 256 KB is slow. */
function isFarOver(text: string, limit: number, counter: TokenCounter): boolean {
  let left = limit;
  for (let at = 0; at < text.length; at += COUNT_BLOCK_CHARS) {
    left -= counter.count(text.slice(at, at + COUNT_BLOCK_CHARS)) - BORDER_TOKENS;
    if (left < 0) return true;
  }
  return false;
}
