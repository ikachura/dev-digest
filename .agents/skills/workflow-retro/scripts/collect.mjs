#!/usr/bin/env node
// Facts for a workflow retro, read from the local Claude Code transcripts. Read-only except --out.
//   node collect.mjs [session-id ...] [--since ISO] [--until ISO] [--out file.json] [--history dir]
// Default session: $CLAUDE_CODE_SESSION_ID, i.e. the one that runs this. Prints Markdown; --out also
// saves the numbers as JSON; --history lists the totals of the JSON files saved earlier.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const die = (m) => { console.error(`workflow-retro: ${m}`); process.exit(1); };
const opt = {}; const ids = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  if (!a[i].startsWith("--")) ids.push(a[i].replace(/\.jsonl$/, ""));
  else if (["--since", "--until", "--out", "--history"].includes(a[i])) opt[a[i].slice(2)] = a[++i] ?? die(`${a[i - 1]} needs a value`);
  else die(`unknown option ${a[i]}`);
}
if (!ids.length) ids.push(process.env.CLAUDE_CODE_SESSION_ID ?? die("no session id given and CLAUDE_CODE_SESSION_ID is not set"));
const bound = (v, d) => { const t = v ? Date.parse(v) : d; return Number.isNaN(t) ? die(`bad date ${v}`) : t; };
const since = bound(opt.since, -Infinity), until = bound(opt.until, Infinity);
const filtered = Boolean(opt.since || opt.until);

// List prices, USD per 1M tokens: input, output, cache read. Cache writes: 1.25x (5 min) and 2x (1 h)
// of input. Checked 2026-12-25; source: https://platform.claude.com/docs/en/about-claude/pricing.md
const PRICES = {
  "claude-fable-5-2": [8, 40, 0.2], "claude-fable-5-1": [10, 50, 0.25], "claude-fable-5": [10, 50, 1],
  "claude-opus-5-6": [4, 20, 0.2], "claude-opus-5-5": [4, 20, 0.2], "claude-opus-5": [5, 25, 0.5],
  "claude-sonnet-5-6": [2, 10, 0.1], "claude-sonnet-5-5": [2, 10, 0.1], "claude-sonnet-5": [2, 10, 0.2],
  "claude-haiku-5-5": [0.1, 0.5, 0.01], "claude-haiku-4-5": [1, 5, 0.1],
};
const price = (model, u) => {
  let p = PRICES[Object.keys(PRICES).find((k) => model === k || model.startsWith(`${k}-20`) || model === `${k}[1m]`)];
  if (!p) return null;
  // Haiku 5.5 costs 5x when the prompt is over 100K tokens.
  if (model.startsWith("claude-haiku-5-5") && u.in + u.w5 + u.w1 + u.read > 100_000) p = p.map((x) => x * 5);
  const fast = u.fast ? 2 : 1;
  return (fast * (u.in * p[0] + u.w5 * p[0] * 1.25 + u.w1 * p[0] * 2 + u.read * p[2] + u.out * p[1])) / 1e6;
};

// ---- reading ----
const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const findSession = (id) => {
  if (!/^[\w-]+$/.test(id)) die(`bad session id ${id}`);
  const dir = readdirSync(projects).find((d) => existsSync(join(projects, d, `${id}.jsonl`)));
  return dir ? join(projects, dir, id) : die(`no transcript for session ${id} in ${projects}`);
};
const rows = (file) => readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
const agentFiles = (dir) => !existsSync(dir) ? [] : readdirSync(dir, { recursive: true }).filter((f) => /^agent-.*\.jsonl$/.test(basename(f))).map((f) => join(dir, f));
const blocks = (o) => { const c = o.message?.content; return Array.isArray(c) ? c : typeof c === "string" ? [{ type: "text", text: c }] : []; };
const textOf = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => b.text ?? "").join("\n") : "";
const oneLine = (s, n) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
// Reports of past sessions may be shared: mask what looks like a credential.
const mask = (s) => s.replace(/\b(sk-[\w-]{8,}|gh[pousr]_\w{10,}|github_pat_\w{10,}|AKIA\w{12,}|xox\w-[\w-]{8,})/g, "[secret]").replace(/(authorization|api[_-]?key|token|password|secret)(["']?\s*[:=]\s*["']?)(bearer\s+)?[^\s"',]{8,}/gi, "$1$2[secret]");

const seenIds = new Set(); // a message is logged once per content block, and forks copy history
const unknownModels = new Set();
const IDLE = 10 * 60e3; // a longer silence is waiting, not work

function analyse(all, base) {
  const r = { ...base, models: {}, efforts: new Set(), requests: 0, in: 0, w5: 0, w1: 0, read: 0, out: 0, think: 0, cost: 0, first: null, peak: 0, apiErrors: 0,
    tools: {}, errors: [], reads: [], commands: [], spans: [], start: null, end: null, resultChars: 0, bigResults: [], final: "", handbacks: 0, compactions: 0, interrupts: 0, resumes: 0, spawns: [] };
  const calls = new Map();
  for (const o of all) {
    const t = Date.parse(o.timestamp ?? "");
    if (Number.isNaN(t) || t < since || t > until) continue;
    if (o.type === "system" && o.subtype === "compact_boundary") r.compactions++;
    if (o.type !== "assistant" && o.type !== "user") continue;
    r.start ??= t; r.end = t;
    const last = r.spans.at(-1);
    if (last && t - last[1] <= IDLE) last[1] = Math.max(last[1], t); else r.spans.push([t, t]);
    if (o.type === "assistant") {
      const m = o.message;
      if (m.model === "<synthetic>") { r.apiErrors += o.isApiErrorMessage ? 1 : 0; continue; }
      if (!seenIds.has(m.id)) {
        seenIds.add(m.id);
        const c = m.usage?.cache_creation ?? {}, w1 = c.ephemeral_1h_input_tokens ?? 0;
        const u = { in: m.usage?.input_tokens ?? 0, w1, w5: (m.usage?.cache_creation_input_tokens ?? 0) - w1, read: m.usage?.cache_read_input_tokens ?? 0,
          out: m.usage?.output_tokens ?? 0, think: m.usage?.output_tokens_details?.thinking_tokens ?? 0, fast: m.usage?.speed === "fast" };
        const usd = price(m.model, u); if (usd === null) unknownModels.add(m.model);
        const prompt = u.in + u.w5 + u.w1 + u.read;
        r.first ??= prompt; r.peak = Math.max(r.peak, prompt); r.requests++; r.cost += usd ?? 0;
        const mm = (r.models[m.model] ??= { requests: 0, in: 0, w5: 0, w1: 0, read: 0, out: 0, think: 0, cost: 0 });
        mm.requests++; mm.cost += usd ?? 0;
        for (const k of ["in", "w5", "w1", "read", "out", "think"]) { r[k] += u[k]; mm[k] += u[k]; }
        if (o.effort) r.efforts.add(String(o.effort));
      }
      for (const b of blocks(o)) {
        if (b.type === "text" && b.text.trim()) r.final = b.text;
        if (b.type !== "tool_use" || calls.has(b.id)) continue;
        calls.set(b.id, b);
        r.tools[b.name] = (r.tools[b.name] ?? 0) + 1;
        if (b.name === "SubagentHandback") { r.final = b.input?.message ?? r.final; r.handbacks++; }
        if (b.name === "Read" && b.input?.file_path) r.reads.push({ file: b.input.file_path, id: b.id, part: `${b.input.offset ?? 0}:${b.input.limit ?? ""}` });
        if (b.name === "Bash" && b.input?.command) r.commands.push({ command: b.input.command, id: b.id });
        if (b.name === "Agent" || b.name === "SendMessage") r.spawns.push({ t, name: b.name, id: b.id, input: b.input });
      }
    } else {
      for (const b of blocks(o)) {
        if (b.type === "text" && b.text.startsWith("[Request interrupted")) r.interrupts++;
        if (b.type !== "tool_result") continue;
        const call = calls.get(b.tool_use_id), text = textOf(b.content);
        r.resultChars += text.length;
        if (call) { call.chars = text.length; r.bigResults.push({ chars: text.length, what: `${call.name} ${oneLine(call.input?.file_path ?? call.input?.command ?? call.input?.description ?? "", 70)}` }); }
        if (b.is_error) r.errors.push({ tool: call?.name ?? "?", kind: /hook error|blocked/i.test(text) ? "blocked by a hook" : /denied|doesn't want|rejected/i.test(text) ? "denied" : /^(Error: )?Exit code/.test(text) ? "exit code" : "tool error", text });
      }
    }
  }
  for (const x of [...r.reads, ...r.commands]) x.chars = calls.get(x.id)?.chars ?? 0;
  r.active = r.spans.reduce((s, [a, b]) => s + b - a, 0);
  r.status = r.role === "main" ? "" : (r.final.match(/(?:Status|Verdict)\W{1,12}(NEEDS LIVE CHECK|NEEDS CLARIFICATION|DONE|PARTIAL|BLOCKED|PASS|FAIL)\b/)?.[1] ?? "—");
  return r;
}

const runs = [], recorded = [], userMessages = [];
for (const id of [...new Set(ids)]) {
  const path = findSession(id), all = rows(`${path}.jsonl`);
  const main = analyse(all, { role: "main", session: id, id: "main", type: "main session", description: oneLine(all.findLast((o) => o.type === "custom-title")?.customTitle ?? "", 60) });
  runs.push(main);
  for (const o of all) if (o.type === "user" && o.origin?.kind === "human" && Date.parse(o.timestamp) >= since && Date.parse(o.timestamp) <= until)
    userMessages.push({ t: Date.parse(o.timestamp), text: mask(oneLine(textOf(o.message.content), 220)) });
  // Claude Code's own cost record covers calls that no transcript row shows (compaction, side requests).
  const at = all.findLastIndex((o) => o.type === "cost-state");
  if (at >= 0) recorded.push({ session: id, usd: all[at].totalCostUSD, stale: all.slice(at).some((o) => o.type === "assistant") });
  for (const f of agentFiles(join(path, "subagents"))) {
    const metaFile = f.replace(/\.jsonl$/, ".meta.json"), meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
    const agentId = basename(f).slice(6, -6), a = analyse(rows(f), { role: "agent", session: id, id: agentId, type: meta.agentType ?? "?", description: meta.description ?? "", depth: meta.spawnDepth ?? 1, launch: meta.toolUseId });
    if (a.start === null) continue;
    a.resumes = main.spawns.filter((s) => s.name === "SendMessage" && s.input?.to === agentId).length;
    a.promptChars = main.spawns.find((s) => s.id === meta.toolUseId)?.input?.prompt?.length ?? null;
    runs.push(a);
  }
}
const agents = runs.filter((r) => r.role === "agent").sort((a, b) => a.start - b.start);
const mains = runs.filter((r) => r.role === "main");
if (!runs.some((r) => r.requests)) die("no model requests in this session and period");

// Model and effort in the agent definition committed when the agent started; if there was none yet,
// in the file as it is now.
const git = (...a) => { try { return execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };
const declared = (type, t) => {
  const f = `.agents/agents/${type}.md`;
  if (!/^[\w-]+$/.test(type)) return null;
  const commit = git("rev-list", "-1", `--before=${new Date(t).toISOString()}`, "HEAD", "--", f).trim();
  const text = (commit && git("show", `${commit}:${f}`)) || (existsSync(f) ? readFileSync(f, "utf8") : "");
  if (!text) return null;
  const head = text.split(/^---$/m)[1] ?? "";
  return { from: commit ? commit.slice(0, 7) : "current file", model: head.match(/^model:\s*(\S+)/m)?.[1], effort: head.match(/^effort:\s*(\S+)/m)?.[1] };
};

// ---- numbers ----
const sum = (l, f) => l.reduce((s, x) => s + (f(x) || 0), 0);
const total = Object.fromEntries(["requests", "in", "w5", "w1", "read", "out", "think", "cost"].map((k) => [k, sum(runs, (r) => r[k])]));
const byModel = {};
for (const r of runs) for (const [m, v] of Object.entries(r.models)) { const x = (byModel[m] ??= { requests: 0, in: 0, w5: 0, w1: 0, read: 0, out: 0, think: 0, cost: 0 }); for (const k in v) x[k] += v[k]; }
const allSpans = agents.flatMap((a) => a.spans).sort((a, b) => a[0] - b[0]);
const points = allSpans.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
let now = 0, maxParallel = 0, busy = 0, prev = 0;
for (const [t, d] of points) { if (now > 0) busy += t - prev; now += d; prev = t; maxParallel = Math.max(maxParallel, now); }
const agentTime = sum(agents, (a) => a.active);

const files = new Map(), commands = new Map();
const cwd = process.cwd();
const add = (map, key, r, chars) => { const e = map.get(key) ?? { n: 0, chars: 0, who: new Set() }; e.n++; e.chars += chars; e.extra = (e.extra ?? -chars) + chars; e.who.add(r.id); map.set(key, e); };
for (const r of runs) {
  for (const x of r.reads) add(files, x.file.replace(`${cwd}/`, ""), r, x.chars);
  for (const x of r.commands) add(commands, x.command, r, x.chars);
}
const repeated = (map) => [...map].filter(([, e]) => e.n > 1).sort((a, b) => b[1].extra - a[1].extra);

// ---- output ----
const k = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n));
const usd = (n) => `$${n.toFixed(2)}`;
const dur = (ms) => { const m = Math.round(ms / 60e3); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const when = (t) => { const d = new Date(t), p = (x) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const cell = (s) => mask(String(s)).replace(/\|/g, "\\|").replace(/\s+/g, " ");
const table = (head, body) => body.length ? [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...body.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n") : "none";
const pct = (a, b) => b ? `${Math.round((100 * a) / b)}%` : "—";
const short = (m) => m.replace(/^claude-/, "");
const say = (...l) => console.log(l.join("\n"));

say(`# Workflow facts`, "", `Sessions: ${mains.map((m) => `${m.session}${m.description ? ` (${mask(m.description)})` : ""}`).join(", ")}`,
  `Period: ${when(Math.min(...runs.filter((r) => r.start).map((r) => r.start)))} – ${when(Math.max(...runs.filter((r) => r.end).map((r) => r.end)))} local time${filtered ? " (filtered)" : ""}`, "",
  "## Totals", "", table(["Metric", "Value"], [
    ["Cost at API list prices", `${usd(total.cost)}: main ${usd(sum(mains, (r) => r.cost))}, agents ${usd(sum(agents, (r) => r.cost))} (${pct(sum(agents, (r) => r.cost), total.cost)})`],
    ...recorded.map((c) => [`Claude Code's own cost record${recorded.length > 1 ? ` (${c.session.slice(0, 8)})` : ""}`, `${usd(c.usd)}${c.stale ? ", written before the session's last requests" : ""}${filtered ? ", whole session, not this period" : ""}`]),
    ["Model requests", total.requests],
    ["Input tokens", `${k(total.in + total.w5 + total.w1 + total.read)}: uncached ${k(total.in)}, cache write ${k(total.w5 + total.w1)}, cache read ${k(total.read)}`],
    ["Output tokens", `${k(total.out)}, of them thinking ${k(total.think)}`],
    ["Tool calls", `${sum(runs, (r) => sum(Object.values(r.tools), (x) => x))}: main ${sum(mains, (r) => sum(Object.values(r.tools), (x) => x))}, agents ${sum(agents, (r) => sum(Object.values(r.tools), (x) => x))}`],
    ["Agents", `${agents.length}, at most ${maxParallel} at the same time`],
    ["Agent work", `${dur(agentTime)} in ${dur(busy)} of clock time (${busy ? (agentTime / busy).toFixed(1) : "—"}x)`],
    ["Main session active time", dur(sum(mains, (r) => r.active))],
    ["Compactions / user interrupts / API errors", `${sum(runs, (r) => r.compactions)} / ${sum(runs, (r) => r.interrupts)} / ${sum(runs, (r) => r.apiErrors)}`],
  ]), unknownModels.size ? `\nNo price known, counted as $0: ${[...unknownModels].join(", ")}` : "", "",
  "## Models", "", table(["Model", "Requests", "Uncached in", "Cache write", "Cache read", "Out", "Cost", "Share"],
    Object.entries(byModel).sort((a, b) => b[1].cost - a[1].cost).map(([m, v]) => [short(m), v.requests, k(v.in), k(v.w5 + v.w1), k(v.read), k(v.out), usd(v.cost), pct(v.cost, total.cost)])), "",
  "## Runs in start order", "", "Start context = the size of the first request, paid before any work. Active time leaves out silences over 10 minutes.", "",
  table(["#", "Start", "Active", "Agent", "Task", "Model / effort", "Req", "Start ctx", "Peak ctx", "Out", "Cost", "Tools", "Errors", "Resumed", "Status"],
    [...mains, ...agents].map((r, i) => [i, when(r.start ?? 0), dur(r.active), r.type + (r.depth > 1 ? ` (depth ${r.depth})` : ""), r.description, `${Object.keys(r.models).map(short).join(", ")} / ${[...r.efforts].join(", ") || "—"}`, r.requests, k(r.first ?? 0), k(r.peak), k(r.out), usd(r.cost), sum(Object.values(r.tools), (x) => x), r.errors.length, r.resumes, r.status])), "",
  "## By agent type", "", table(["Type", "Runs", "Cost", "Share", "Avg cost", "Active"], Object.entries(Object.groupBy(agents, (a) => a.type)).map(([t, l]) => [t, l.length, sum(l, (a) => a.cost), l]).sort((a, b) => b[2] - a[2]).map(([t, n, c, l]) => [t, n, usd(c), pct(c, total.cost), usd(c / n), dur(sum(l, (a) => a.active))])), "",
  "Ran differently from the agent's definition (an override, or an uncommitted edit of the file at that time):", "",
  table(["Agent", "Task", "Definition", "Taken from", "Ran on"], agents.flatMap((a) => {
    const d = declared(a.type, a.start), ran = Object.keys(a.models), eff = [...a.efforts];
    const off = d && ((d.model && d.model !== "inherit" && ran.some((m) => !m.includes(d.model))) || (d.effort && eff.some((e) => e !== d.effort)));
    return off ? [[a.type, a.description, `${d.model ?? "—"} / ${d.effort ?? "—"}`, d.from, `${ran.map(short).join(", ")} / ${eff.join(", ") || "—"}`]] : [];
  })), "",
  "## Repeated reading", "", `Start contexts of all agents: ${k(sum(agents, (a) => a.first))} tokens. Token sizes below are estimates (characters / 4). Reads through \`cat\` or \`sed\` appear under commands.`, "",
  "Files read more than once with Read:", "", table(["File", "Reads", "By runs", "~tokens after the first read"], repeated(files).slice(0, 20).map(([f, e]) => [f, e.n, e.who.size, k(e.extra / 4)])), "",
  "Same command run more than once:", "", table(["Command", "Times", "By runs", "~tokens after the first run"], repeated(commands).slice(0, 12).map(([c, e]) => [oneLine(c, 110), e.n, e.who.size, k(e.extra / 4)])), "",
  "Largest tool results:", "", table(["Run", "Call", "~tokens"], runs.flatMap((r) => r.bigResults.map((b) => [r.role === "main" ? "main" : r.type, b.what, b.chars])).sort((a, b) => b[2] - a[2]).slice(0, 10).map(([a, b, c]) => [a, b, k(c / 4)])), "",
  "## Difficulties", "", table(["Run", "Tool", "Kind", "Times", "First message"],
    runs.flatMap((r) => Object.values(Object.groupBy(r.errors, (e) => `${e.tool}/${e.kind}`)).map((l) => [r.role === "main" ? "main" : `${r.type}: ${r.description}`, l[0].tool, l[0].kind, l.length, oneLine(l[0].text, 160)])).sort((a, b) => b[3] - a[3]).slice(0, 30)), "",
  "## User messages", "", ...(userMessages.length > 60 ? [`Last 60 of ${userMessages.length}.`, ""] : []), ...userMessages.slice(-60).map((m) => `- ${when(m.t)} — ${m.text}`), "",
  "## Final reports of agents (start of each)", "", ...agents.map((a, i) => `**${mains.length + i}. ${a.type}: ${mask(a.description)}** — ${mask(oneLine(a.final, 700))}\n`));

const record = { version: 1, date: when(Math.max(...runs.filter((r) => r.end).map((r) => r.end))).slice(0, 10), sessions: mains.map((m) => m.session), filtered, total, recorded, byModel, maxParallel, agentTimeMs: agentTime, clockMs: busy,
  runs: runs.map(({ id, type, description, models, efforts, requests, first, peak, out, cost, active, resumes, status, errors }) => ({ id, type, description: mask(description), models: Object.keys(models), efforts: [...efforts], requests, startContext: first, peakContext: peak, out, cost, activeMs: active, resumes, status, errors: errors.length })) };
if (opt.history && existsSync(opt.history)) {
  const old = readdirSync(opt.history).filter((f) => f.endsWith(".json") && join(opt.history, f) !== opt.out).sort().flatMap((f) => { try { const j = JSON.parse(readFileSync(join(opt.history, f), "utf8")); return j.version === 1 ? [[f, j]] : []; } catch { return []; } });
  say("", "## Earlier retros", "", table(["Retro", "Cost", "Agents", "Max parallel", "Output", "Errors"], old.map(([f, j]) => [f.replace(/\.json$/, ""), usd(j.total.cost), j.runs.filter((r) => r.id !== "main").length, j.maxParallel, k(j.total.out), sum(j.runs, (r) => r.errors)])));
}
if (opt.out) { mkdirSync(dirname(opt.out), { recursive: true }); writeFileSync(opt.out, `${JSON.stringify(record, null, 2)}\n`); console.error(`saved ${opt.out} (${statSync(opt.out).size} bytes)`); }
