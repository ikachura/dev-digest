import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { REPO_ROOT } from "../artifacts/paths.js";

const HOOKS = join(REPO_ROOT, ".agents", "hooks");
const SH = join(HOOKS, "pre-push-gate.sh");
// @ts-expect-error a plain .mjs without types
const { classify, cleanEnv, gate } = await import("../../../.agents/hooks/pre-push-gate.mjs");

const hookInput = (command: string, extra: object = {}) =>
  JSON.stringify({ session_id: "s", cwd: "/x", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, ...extra } });

describe("classify", () => {
  it.each([
    "git push", "git push origin HEAD", "git push --dry-run", "git push origin v1", "git -C ../other push", "git -c user.name=x push",
    "/usr/bin/git push", "GIT_SSH=x git push", "cd server && git push", "git add .\ngit commit -m x\ngit push", "git push && gh pr create --fill",
    "git commit -m 'x' ; git push", "if true; then git push; fi", "echo $(git push)", "echo `git push`", "command git push", "env A=1 git push",
    "git subtree push --prefix x origin y", "git lfs push origin main", "(git push)", "git \\\n  push", 'git "push"', 'grep "x$" f && git push # 5" wide', "git commit -m $'fix: a' && git push # don't wait", 'git commit -m $"x" && git push', "git push <<< y",
  ])("push: %j", (c) => expect(classify(c)).toBe("push"));

  it.each([
    "git stash push -m x", 'git commit -m "do not git push yet"', "git log --grep='git push'", "echo 'git push'", "grep -rn 'git push' docs",
    "git commit -F - <<'EOF'\nfix: run tests before git push\nEOF", 'gh pr create --body "blocked git push"', "git status # then git push",
    "git commit -m \"$(cat <<'EOF'\nadd a gate before git push\nEOF\n)\"", "git branch push", "git checkout push",
    'git add . && git commit -m "fix: run tests before git push"', "grep -rn 'git push' .", "git stash push -m wip -- .",
    "git commit -m \"$(cat <<'EOF'\nfix: don't run git push twice :) 1)\nEOF\n)\"",
    "git stash push -m wip && git rebase origin/main && git stash pop", "git stash push; git bisect start",
    "git commit -m $'fix: don\\'t git push'",
  ])("only text: %j", (c) => expect(classify(c)).toBe("text"));

  it.each([
    "bash -c 'git push'", 'eval "git push"', "echo origin | xargs git push", "ssh host git push", "X=push; git $X", "$GIT push",
    "git -c alias.p=push p", "git publish push", "sh <<EOF\ngit push\nEOF", "git push 'unclosed", "find . -exec git push \\;", "node -e 'run(`git push`)'",
    "eval 'git push'", ". ./push-to-git.sh git push", 'echo "git push" | sh', "cat <<'EOF' | bash\ngit push\nEOF", "cat > /tmp/p.sh <<'EOF'\ngit push\nEOF\nbash /tmp/p.sh",
    "git submodule foreach 'git push'", "git rebase --exec 'git push' main",
  ])("unsure or push: %j", (c) => expect(["unsure", "push"]).toContain(classify(c)));
});

describe("the fast filter (.sh)", () => {
  /** A fake node that leaves a mark instead of running the gate. */
  function filter(input: string) {
    const home = mkdtempSync(join(tmpdir(), "home-"));
    const bin = join(home, ".nvm/versions/node/v1/bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "node"), `#!/bin/sh\ncat > /dev/null\ntouch "${home}/started"\n`);
    chmodSync(join(bin, "node"), 0o755);
    const r = spawnSync("bash", [SH], { input, env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
    return { started: existsSync(join(home, "started")), code: r.status };
  }

  it.each([
    ["no word", hookInput("ls -la")],
    ["only git", hookInput("git status")],
    ["push without git", hookInput("npm run push")],
    ["parts of words", hookInput("digit pushed gitty pusher")],
    ["the words in the description", hookInput("ls", { description: "before git push" })],
    ["the words in the folder", hookInput("ls").replace('"/x"', '"/git push/x"')],
    ["an escaped quote before the end", hookInput('echo "a" b')],
  ])("lets %s through without Node", (_n, input) => expect(filter(input)).toEqual({ started: false, code: 0 }));

  it.each([
    ["a push", hookInput("git push")],
    ["several lines", hookInput("git add .\npush\tx")],
    ["a word after an escaped quote", hookInput('echo "x" && git push')],
    ["another order of fields", JSON.stringify({ tool_input: { description: "d", command: "git push" }, tool_name: "Bash" })],
    ["an unreadable input", "git push {"],
    ["two command fields", '{"command":"ls","tool_input":{"command":"git push"}}'],
  ])("starts the gate for %s", (_n, input) => expect(filter(input).started).toBe(true));

  it("is fast on a long command", () => {
    const long = hookInput(`cat <<X\n${'a "quoted" git word\n'.repeat(10_000)}X\npushed`);
    const started = Date.now();
    expect(filter(long)).toEqual({ started: false, code: 0 });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("blocks when the gate crashes", () => {
    const dir = mkdtempSync(join(tmpdir(), "hook-"));
    copyFileSync(SH, join(dir, "pre-push-gate.sh"));
    writeFileSync(join(dir, "pre-push-gate.mjs"), "throw new Error('boom')");
    expect(spawnSync("bash", [join(dir, "pre-push-gate.sh")], { input: hookInput("git push") }).status).toBe(2);
    expect(spawnSync("bash", [SH], { input: "git push {" }).status).toBe(2);
  });

  it("is wired with a limit above its own, and blocks a push when the file is missing", () => {
    const settings = JSON.parse(readFileSync(join(REPO_ROOT, ".claude/settings.json"), "utf8"));
    const hooks = settings.hooks.PreToolUse.flatMap((h: { hooks: { command: string; timeout?: number }[] }) => h.hooks);
    const own = hooks.find((h: { command: string }) => h.command.includes("pre-push-gate.sh"));
    expect(own.timeout).toBeGreaterThan(120);
    expect(own.onFailure).toBe("block"); // a hook that times out would otherwise let the push go
    const run = (input: string) =>
      spawnSync("bash", ["-c", own.command], { input, env: { CLAUDE_PROJECT_DIR: "/none", PATH: "/usr/bin:/bin" } }).status;
    expect([run(hookInput("git push")), run(hookInput("npm run push")), run(hookInput("ls"))]).toEqual([2, 0, 0]);
  });
});

describe("gate", () => {
  let root: string;
  const sh = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  const file = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  /** A fake vitest of a package: writes what it saw, then does what the test wants. */
  const vitest = (pkg: string, code = "") =>
    file(
      `${pkg}/node_modules/vitest/vitest.mjs`,
      `import { writeFileSync } from "node:fs";\nwriteFileSync("ran.json", JSON.stringify({ args: process.argv.slice(2), env: process.env }));\n${code}`,
    );
  const ran = (pkg: string) => existsSync(join(root, pkg, "ran.json"));
  const ask = (command = "git push", o: object = {}) => gate(command, { root, env: { PATH: process.env.PATH }, ...o });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "repo-"));
    sh("init", "-q", "-b", "main");
    file(".gitignore", "node_modules\nran.json\n");
    for (const p of ["server", "client", "reviewer-core", "agent-runner", "mcp", "evals"]) {
      file(`${p}/a.ts`, "1");
      vitest(p);
    }
    sh("add", ".");
    sh("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
    sh("update-ref", "refs/remotes/origin/main", "HEAD");
  });

  it("tests only packages that changed, uncommitted and new files included", async () => {
    file("server/a.ts", "2");
    file("mcp/new.ts", "new");
    file("client/README.md", "only docs");
    const r = await ask();
    expect(r.allow).toBe(true);
    expect(["server", "client", "reviewer-core", "agent-runner", "mcp", "evals"].filter(ran)).toEqual(["server", "mcp"]);
    expect(JSON.parse(readFileSync(join(root, "server/ran.json"), "utf8")).args).toEqual(["run", "--exclude", "**/*.it.test.ts"]);
    expect(r.message).toMatch(/uncommitted changes: the pushed commit can differ/);
  });

  it("allows a push without changed packages and any other command, and runs nothing", async () => {
    file("docs/x.ts", "x");
    expect(await ask()).toEqual({ allow: true, message: "" });
    file("server/a.ts", "2");
    vitest("server", "process.exit(1)");
    expect((await ask("git stash push")).allow).toBe(true);
    expect(ran("server")).toBe(false);
  });

  it("tests every package when origin/main cannot be read", async () => {
    sh("update-ref", "-d", "refs/remotes/origin/main");
    await ask();
    expect(["server", "client", "reviewer-core", "agent-runner", "mcp", "evals"].every(ran)).toBe(true);
  });

  it("blocks with the package and the last 20 lines when tests fail", async () => {
    file("server/a.ts", "2");
    vitest("server", 'for (let i = 1; i <= 30; i++) console.log(`line ${i}.`); process.exit(1);');
    const r = await ask();
    expect(r.allow).toBe(false);
    expect(r.message).toMatch(/server: tests fail/);
    expect(r.message).toContain("line 11.");
    expect(r.message).toContain("line 30.");
    expect(r.message).not.toContain("line 10.");
  });

  it("blocks and kills tests that take too long", async () => {
    file("server/a.ts", "2");
    vitest("server", "setInterval(() => {}, 1000);");
    const started = Date.now();
    const r = await ask("git push", { limitMs: 700 });
    expect(r).toMatchObject({ allow: false, message: expect.stringMatching(/did not finish in time/) });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("does not wait for a process that left the group", async () => {
    file("server/a.ts", "2");
    vitest("server", 'import { spawn } from "node:child_process"; spawn("sleep", ["6"], { detached: true, stdio: "inherit" }); setInterval(() => {}, 1000);');
    const started = Date.now();
    expect((await ask("git push", { limitMs: 700 })).allow).toBe(false);
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("blocks when a package has no vitest", async () => {
    file("server/a.ts", "2");
    execFileSync("rm", ["-r", join(root, "server/node_modules")]);
    expect(await ask()).toMatchObject({ allow: false, message: expect.stringMatching(/dependencies are not installed/) });
  });

  it("gives the tests no secrets and prints none", async () => {
    file("server/a.ts", "2");
    vitest("server", "console.log(process.env); process.exit(1);");
    const env = { PATH: process.env.PATH, OPENROUTER_API_KEY: "s3cret", github_token: "s3cret", X_PASSWORD: "s3cret", A_SECRET: "s3cret", MY_PAT: "s3cret", PLAIN: "kept" };
    const r = await ask("git push", { env });
    const seen = readFileSync(join(root, "server/ran.json"), "utf8");
    expect(seen).toContain("kept");
    expect(seen + r.message).not.toContain("s3cret");
    expect(cleanEnv({ PATCH: "1" })).toEqual({ PATCH: "1", NO_COLOR: "1" });
  });

  it("executes nothing from file names, branches or the command", async () => {
    sh("checkout", "-qb", "$(touch${IFS}branch-ran)");
    file("server/$(touch name-ran)", "x");
    await ask("git push origin $(touch command-ran); touch also-ran");
    expect(["branch-ran", "name-ran", "command-ran", "also-ran"].filter((f) => existsSync(join(root, f)) || existsSync(join(root, "server", f)))).toEqual([]);
    expect(ran("server")).toBe(true);
  });
});
