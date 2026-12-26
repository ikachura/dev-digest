// Rules of the gate before `git push` (see pre-push-gate.sh). The command of the agent is only read:
// nothing from it, from a branch or from a file name is ever executed. The tests are fixed below.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LIMIT_MS = 120_000;
/** Arguments of vitest per package. No Docker, no network, no model. */
export const PACKAGES = {
  server: ['run', '--exclude', '**/*.it.test.ts'],
  client: ['run'],
  'reviewer-core': ['run'],
  // bundle.test.ts checks the git-ignored dist/, which only CI builds first.
  'agent-runner': ['run', '--exclude', 'test/bundle.test.ts'],
  mcp: ['run'],
  evals: ['run', 'src', '--exclude', '**/*.eval.ts'],
};

// --- Is it a push? ----------------------------------------------------------------

const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')']);
const HEREDOC = /^<<-?[ \t]*(['"]?)([\w.-]+)\1/;

/** The text from here to the closing mark of a heredoc, as [all of it, only the body]. */
function heredocBody(text, mark) {
  const m = new RegExp(`^([^]*?)^[ \\t]*${mark.replace(/[.-]/g, '\\$&')}[ \\t]*$`, 'm').exec(text);
  if (!m) throw new Error('unclosed heredoc');
  return m;
}

/**
 * Split a shell command into simple commands: lists of words { text, dynamic }. `dynamic` = the shell
 * puts something in that is not known here. Commands inside $( ) and backticks are added to the list.
 * Throws when the text cannot be read.
 */
export function parseShell(source) {
  const commands = [];
  let words = [];
  let word = null;
  const heredocs = [];
  let i = 0;

  const add = (text, dynamic = false) => {
    word ??= { text: '', dynamic: false };
    word.text += text;
    word.dynamic ||= dynamic;
  };
  const endWord = () => {
    if (word) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  /** Text up to the bracket that closes an already opened "$(". Heredoc bodies and comments are only text. */
  const nested = () => {
    let depth = 1;
    let quote = '';
    const marks = [];
    const start = i;
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === '\\' && quote !== "'") i++;
      else if (quote) quote = c === quote ? '' : quote;
      else if (c === '\n' && marks.length) {
        for (const mark of marks.splice(0)) i += heredocBody(source.slice(i + 1), mark)[0].length;
      } else if (source.startsWith('<<', i) && source[i + 2] !== '<') {
        const m = HEREDOC.exec(source.slice(i));
        if (!m) throw new Error('unreadable heredoc');
        marks.push(m[2]);
        i += m[0].length - 1;
      } else if (c === '#' && /\s/.test(source[i - 1] ?? ' ')) {
        while (i + 1 < source.length && source[i + 1] !== '\n') i++;
      } else if (c === "'" || c === '"') quote = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) return source.slice(start, i++);
    }
    throw new Error('unclosed $(');
  };
  const substitution = () => {
    if (source.startsWith('$(', i)) {
      i += 2;
      commands.push(...parseShell(nested()));
    } else if (source[i] === '`') {
      const end = source.indexOf('`', i + 1);
      if (end === -1) throw new Error('unclosed backtick');
      commands.push(...parseShell(source.slice(i + 1, end)));
      i = end + 1;
    } else {
      const name = /^\$(\{[^}]*\}|\w+|[^"'\s])?/.exec(source.slice(i))[0];
      i += name.length;
      add(name, name.length > 1);
      return;
    }
    add('', true);
  };

  while (i < source.length) {
    const c = source[i];
    if (c === '\\') {
      if (source[i + 1] !== '\n') add(source[i + 1] ?? '');
      i += 2;
    } else if (c === "'") {
      const end = source.indexOf("'", i + 1);
      if (end === -1) throw new Error("unclosed '");
      add(source.slice(i + 1, end));
      i = end + 1;
    } else if (c === '"') {
      add('');
      i++;
      while (source[i] !== '"') {
        if (i >= source.length) throw new Error('unclosed "');
        if (source[i] === '\\') {
          add(source[i + 1] ?? '');
          i += 2;
        } else if (source[i] === '$' || source[i] === '`') substitution();
        else add(source[i++]);
      }
      i++;
    } else if (source.startsWith("$'", i)) {
      const m = /^\$'((?:[^'\\]|\\[^])*)'/.exec(source.slice(i));
      if (!m) throw new Error("unclosed $'");
      add(m[1]);
      i += m[0].length;
    } else if (source.startsWith('$"', i)) i++;
    else if (c === '$' || c === '`') substitution();
    else if (c === '#' && !word) {
      const end = source.indexOf('\n', i);
      i = end === -1 ? source.length : end;
    } else if (source.startsWith('<<<', i)) {
      endWord();
      i += 3;
    } else if (source.startsWith('<<', i)) {
      endWord();
      const m = HEREDOC.exec(source.slice(i));
      if (!m) throw new Error('unreadable heredoc');
      heredocs.push({ mark: m[2], owner: words });
      i += m[0].length;
    } else if (c === '\n' && heredocs.length) {
      i++;
      for (const { mark, owner } of heredocs.splice(0)) {
        const body = heredocBody(source.slice(i), mark);
        owner.push({ text: body[1], dynamic: false }); // the body is an argument of its command
        i += body[0].length;
      }
      endCommand();
    } else if (SEPARATORS.has(c)) {
      endCommand();
      i++;
    } else if (c === '<' || c === '>') {
      endWord();
      i++;
    } else if (/\s/.test(c)) {
      endWord();
      i++;
    } else {
      add(c);
      i++;
    }
  }
  if (heredocs.length) throw new Error('unclosed heredoc');
  endCommand();
  return commands;
}

const has = (text, w) => new RegExp(`(^|[^A-Za-z0-9_])${w}($|[^A-Za-z0-9_])`).test(text);
const both = (words) => {
  const text = words.map((w) => w.text).join(' ');
  return has(text, 'git') && has(text, 'push');
};

/** Words before the program itself. */
const PREFIX = new Set(['command', 'builtin', 'exec', 'env', 'time', 'nohup', 'sudo', '!', '{', '}', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', 'fi', 'done']);
/** Programs whose arguments are only text. Everything else could start a push. */
const TEXT_PROGRAMS = new Set(['echo', 'printf', 'grep', 'rg', 'cat', 'ls', 'cd', 'head', 'tail', 'wc', 'test', '[', 'jq', 'gh', 'tee', 'mkdir', 'touch', 'cp', 'mv', 'rm', 'diff', 'sort', 'uniq', 'export', 'true', 'false', 'for', 'read']);
/** Git commands that never push and do not start other commands. */
const GIT_TEXT = new Set(['add', 'am', 'apply', 'archive', 'blame', 'branch', 'cat-file', 'check-ignore', 'checkout', 'cherry-pick', 'clean', 'clone', 'commit', 'config', 'describe', 'diff', 'fetch', 'for-each-ref', 'gc', 'grep', 'help', 'init', 'log', 'ls-files', 'ls-remote', 'ls-tree', 'merge', 'merge-base', 'mv', 'notes', 'pull', 'reflog', 'remote', 'reset', 'restore', 'rev-list', 'rev-parse', 'revert', 'rm', 'shortlog', 'show', 'show-ref', 'stash', 'status', 'switch', 'symbolic-ref', 'tag', 'update-index', 'version', 'worktree']);
/** Other commands of git itself: no alias, but some start a command that is in their own words. */
const GIT_OTHER = new Set(['bisect', 'bundle', 'commit-graph', 'difftool', 'fast-export', 'fast-import', 'filter-branch', 'format-patch', 'fsck', 'hash-object', 'interpret-trailers', 'maintenance', 'mergetool', 'name-rev', 'prune', 'range-diff', 'read-tree', 'rebase', 'repack', 'rerere', 'sparse-checkout', 'submodule', 'update-ref', 'var', 'verify-commit', 'whatchanged', 'write-tree']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);

/** Index of the program among the words: after `env A=1`, `sudo -E`, `if` and the like. */
function programAt(words) {
  let i = 0;
  while (i < words.length && (PREFIX.has(words[i].text) || /^\w+=/.test(words[i].text) || (i > 0 && words[i].text.startsWith('-')))) i++;
  return i;
}

/** One simple command: "push", "text" or "unsure". */
function judge(words) {
  const i = programAt(words);
  const program = words[i];
  if (!program) return 'text';
  const rest = words.slice(i + 1);
  const name = program.text.split('/').at(-1);
  if (program.dynamic) return rest.some((w) => has(w.text, 'push')) || both(words) ? 'unsure' : 'text';
  if (name !== 'git') return !TEXT_PROGRAMS.has(name) && both(words) ? 'unsure' : 'text';

  let k = 0;
  for (; k < rest.length && rest[k].text.startsWith('-'); k++) {
    if (!GIT_OPTIONS_WITH_VALUE.has(rest[k].text)) continue;
    if (/^alias\./i.test(rest[k + 1]?.text ?? '')) return 'unsure';
    k++;
  }
  const sub = rest[k];
  if (!sub) return 'text';
  if (sub.dynamic) return 'unsure';
  if (sub.text === 'push' || sub.text === 'send-pack') return 'push';
  if (sub.text === 'subtree' || sub.text === 'lfs') return rest.some((w) => w.text === 'push') ? 'push' : 'text';
  if (GIT_TEXT.has(sub.text)) return 'text';
  return GIT_OTHER.has(sub.text) && !rest.some((w) => w.dynamic || has(w.text, 'push')) ? 'text' : 'unsure';
}

/** A shell can run text that another command prints or writes: `echo "…" | sh`. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const BUILTINS = new Set(['eval', 'source', '.']); // only as the program: `git add .` starts nothing
const startsShell = (words) =>
  words.some((w) => SHELLS.has(w.text.split('/').at(-1))) || BUILTINS.has(words[programAt(words)]?.text);

export function classify(command) {
  try {
    const commands = parseShell(command);
    const verdicts = commands.map(judge);
    if (verdicts.includes('push')) return 'push';
    const viaShell = commands.some(startsShell) && has(command, 'git') && has(command, 'push');
    return viaShell || verdicts.includes('unsure') ? 'unsure' : 'text';
  } catch {
    return 'unsure';
  }
}

// --- What has to be tested? ----------------------------------------------------------

const git = (root, ...args) =>
  execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

/** Packages that differ from origin/main in more than Markdown, uncommitted and new files included. */
export function changedPackages(root) {
  let files;
  try {
    files = [
      ...git(root, 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', 'origin/main').split('\0'),
      ...git(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'),
    ];
  } catch {
    return Object.keys(PACKAGES); // origin/main cannot be read: test everything
  }
  const touched = new Set(files.filter((f) => f && !f.endsWith('.md')).map((f) => f.split('/')[0]));
  return Object.keys(PACKAGES).filter((p) => touched.has(p));
}

function isDirty(root) {
  try {
    return git(root, 'status', '--porcelain').trim() !== '';
  } catch {
    return true;
  }
}

// --- Tests ------------------------------------------------------------------------------

export function cleanEnv(env) {
  const kept = Object.entries(env).filter(([k]) => !/(_API_KEY|_TOKEN|_SECRET|_PASSWORD|_PAT)$/i.test(k));
  return { ...Object.fromEntries(kept), NO_COLOR: '1' };
}

const lastLines = (text) => text.replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n').slice(-20).join('\n');

/** Tests of one package in its own process group. Resolves with null, or with the reason to block. */
function testPackage(root, name, env, deadline, running) {
  const vitest = join(root, name, 'node_modules', 'vitest', 'vitest.mjs');
  if (!existsSync(vitest)) return Promise.resolve(`${name}: the tests cannot run, its dependencies are not installed`);
  return new Promise((done) => {
    const child = spawn(process.execPath, [vitest, ...PACKAGES[name]], { cwd: join(root, name), env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let timedOut = false;
    const kill = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
    };
    running.add(kill);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
      // Do not wait for "close": a process that left the group could hold the pipes open.
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      running.delete(kill);
      done(`${name}: the tests did not finish in time`);
    }, Math.max(0, deadline - Date.now()));
    const collect = (d) => (out = (out + d).slice(-200_000));
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (e) => done(`${name}: the tests cannot run (${e.message})`));
    child.on('close', (code) => {
      clearTimeout(timer);
      running.delete(kill);
      if (!timedOut) done(code === 0 ? null : `${name}: tests fail\n${lastLines(out)}`);
    });
  });
}

/** The decision for one command: { allow, message }. */
export async function gate(command, { root, env = process.env, limitMs = LIMIT_MS, started = Date.now() }) {
  if (classify(command) === 'text') return { allow: true, message: '' };
  const packages = changedPackages(root);
  if (packages.length === 0) return { allow: true, message: '' };

  const running = new Set();
  const stop = () => running.forEach((kill) => kill());
  process.once('SIGTERM', stop);
  const clean = cleanEnv(env);
  const problems = (await Promise.all(packages.map((p) => testPackage(root, p, clean, started + limitMs, running)))).filter(Boolean);
  process.removeListener('SIGTERM', stop);

  const dirty = isDirty(root) ? ' The tests ran on the working tree, which has uncommitted changes: the pushed commit can differ.' : '';
  if (problems.length === 0) return { allow: true, message: `Gate before push: tests pass (${packages.join(', ')}).${dirty}` };
  return {
    allow: false,
    message: `Push blocked by .agents/hooks/pre-push-gate.sh (limit ${limitMs / 1000} s). Fix the cause, then push again.${dirty}\n\n${problems.join('\n\n')}`,
  };
}

async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const command = JSON.parse(Buffer.concat(chunks).toString('utf8')).tool_input?.command;
  if (typeof command !== 'string') throw new Error('no command in the hook input');
  const root = resolve(process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const { allow, message } = await gate(command, { root });
  if (!allow) {
    console.error(message);
    process.exit(2);
  }
  // No permissionDecision: the usual permission rules still apply to the push.
  if (message) console.log(JSON.stringify({ systemMessage: message, hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: message } }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`pre-push-gate: ${e.message}. The push is blocked.`);
    process.exit(2);
  });
}
