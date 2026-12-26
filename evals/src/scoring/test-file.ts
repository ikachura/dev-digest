/**
 * Checks of a vitest file inside an answer. They read the syntax tree, so code in comments and
 * strings does not count. They prove the form, not the meaning: a comment above `expect` is found,
 * whether it says something true is not checked.
 */

import ts from "typescript";
import type { CodeCheck } from "./checks.js";

/** The first fenced block with `expect(`. An unclosed block runs to the end of the answer. */
export function testFileOf(answer: string): string | null {
  for (const m of answer.matchAll(/^[ \t]*```[^\n]*\n([\s\S]*?)(?:^[ \t]*```|(?![\s\S]))/gm)) {
    if (/\bexpect(\.soft|\.poll)?\(/.test(m[1])) return m[1];
  }
  return null;
}

/** A check that fails when the answer has no test file. */
export const onTestFile = (name: string, test: (file: string) => boolean): CodeCheck => ({
  name,
  test: (answer) => {
    const file = testFileOf(answer);
    return file !== null && test(file);
  },
});

// --- Syntax helpers -----------------------------------------------------------

const parse = (code: string) => ts.createSourceFile("answer.test.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

function find<T extends ts.Node>(root: ts.Node, is: (n: ts.Node) => n is T): T[] {
  const out: T[] = [];
  const walk = (n: ts.Node) => {
    if (is(n)) out.push(n);
    ts.forEachChild(n, walk);
  };
  walk(root);
  return out;
}

const callee = (c: ts.CallExpression) => c.expression.getText().replace(/\s+/g, "");
const calls = (root: ts.Node, ...names: string[]) => find(root, ts.isCallExpression).filter((c) => names.includes(callee(c)));
/** Calls of a method of `vi`, also chained: `vi.useFakeTimers().setSystemTime(…)`. */
const viCalls = (root: ts.Node, method: string) =>
  find(root, ts.isCallExpression).filter((c) => /^vi\b/.test(callee(c)) && callee(c).endsWith(`.${method}`));
const isText = (n: ts.Node | undefined, text?: string): n is ts.StringLiteralLike =>
  !!n && ts.isStringLiteralLike(n) && (text === undefined || n.text === text);

const unwrap = (n: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n) || ts.isAwaitExpression(n)
    ? unwrap(n.expression)
    : n;

type Binding = { declaration: ts.VariableDeclaration; element?: ts.BindingElement };

/** The variable a name means at this place: the nearest scope wins. null = a parameter, an import or unknown. */
function bindingOf(id: ts.Identifier): Binding | null {
  for (let scope: ts.Node = id.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => find(p.name, ts.isIdentifier).concat(ts.isIdentifier(p.name) ? [p.name] : []).some((n) => n.text === id.text))) return null;
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const s of scope.statements) {
      if (!ts.isVariableStatement(s)) continue;
      for (const declaration of s.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          if (declaration.name.text === id.text) return { declaration };
        } else {
          const element = find(declaration.name, ts.isBindingElement).find((e) => ts.isIdentifier(e.name) && e.name.text === id.text);
          if (element) return { declaration, element };
        }
      }
    }
  }
  return null;
}

/** The value behind a name, or the expression itself. */
function resolve(n: ts.Expression, depth = 0): ts.Expression {
  const e = unwrap(n);
  if (!ts.isIdentifier(e) || depth > 5) return e;
  const b = bindingOf(e);
  return b && !b.element && b.declaration.initializer ? resolve(b.declaration.initializer, depth + 1) : e;
}

/** Bodies of all calls of a hook, e.g. afterEach. */
const hooks = (root: ts.Node, name: string) => calls(root, name).flatMap((c) => [...c.arguments]);

// --- Rule 1: fixed clock ------------------------------------------------------

/** The real time is in this expression, directly or through a variable. */
function readsRealTime(n: ts.Node, seen = new Set<ts.Node>()): boolean {
  if (seen.has(n)) return false;
  seen.add(n);
  if (ts.isNewExpression(n) && n.expression.getText() === "Date" && !n.arguments?.length) return true;
  if (ts.isCallExpression(n)) {
    if (/^(Date\.now|performance\.now|Math\.random|Date)$/.test(callee(n))) return true;
    const helper = find(n.getSourceFile(), ts.isFunctionDeclaration).find((f) => f.name?.text === callee(n));
    if (helper?.body && readsRealTime(helper.body, seen)) return true;
  }
  if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
    const b = bindingOf(n);
    if (b) {
      const assigned = find(n.getSourceFile(), ts.isBinaryExpression).filter(
        (x) => x.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(x.left) && bindingOf(x.left)?.declaration === b.declaration,
      );
      return [b.declaration.initializer, ...assigned.map((x) => x.right)].some((v) => !!v && readsRealTime(v, seen));
    }
  }
  return ts.forEachChild(n, (c) => readsRealTime(c, seen) || undefined) ?? false;
}

export function fixedClock(file: string): boolean {
  const src = parse(file);
  const set = viCalls(src, "setSystemTime").filter((c) => c.arguments.length > 0);
  if (viCalls(src, "useFakeTimers").length === 0 || set.length === 0) return false;
  const fixed = (c: ts.CallExpression) => !readsRealTime(c.arguments[0]);
  // After a beforeEach that sets a fixed time, `Date.now()` in its describe is already the fake one.
  const scopes = calls(src, "beforeEach")
    .filter((hook) => {
      const own = viCalls(hook, "setSystemTime").filter((c) => c.arguments.length > 0);
      return own.length > 0 && own.every(fixed);
    })
    .map((hook) => {
      let scope: ts.Node = hook.parent;
      while (!ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
      return scope;
    });
  const inScope = (c: ts.Node) => scopes.some((s) => c.getStart() >= s.getStart() && c.getEnd() <= s.getEnd());
  const inHook = (c: ts.Node) => calls(src, "beforeEach").some((h) => c.getStart() >= h.getStart() && c.getEnd() <= h.getEnd());
  return set.every((c) => fixed(c) || (!inHook(c) && inScope(c)));
}

// --- Rule 2: clean-up ---------------------------------------------------------

const mentions = (root: ts.Node, text: string) => find(root, ts.isPropertyAccessExpression).some((p) => p.getText().replace(/\s+/g, "") === text);

export const realTimersInAfterEach = (file: string): boolean =>
  hooks(parse(file), "afterEach").some((h) => mentions(h, "vi.useRealTimers") || h.getText() === "vi.useRealTimers");

/** Every way in which the file replaces the global fetch is undone in afterEach by the call that really undoes it. */
export function fetchIsRestored(file: string): boolean {
  const src = parse(file);
  const after = hooks(src, "afterEach");
  const inAfter = (is: (h: ts.Node) => boolean) => after.some(is);
  /** `globalThis.fetch = …`, also through a cast. */
  const assignsFetch = (root: ts.Node) =>
    find(root, ts.isBinaryExpression).filter(
      (b) =>
        b.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(b.left) &&
        b.left.name.text === "fetch" &&
        /^(globalThis|global|window|self)$/.test(unwrap(b.left.expression).getText()),
    );
  const isFake = (e: ts.Expression) => find(resolve(e), ts.isPropertyAccessExpression).some((p) => p.getText() === "vi.fn");

  const ways: boolean[] = [];
  if (viCalls(src, "stubGlobal").some((c) => isText(c.arguments[0], "fetch"))) ways.push(inAfter((h) => mentions(h, "vi.unstubAllGlobals")));
  if (viCalls(src, "spyOn").some((c) => isText(c.arguments[1], "fetch"))) {
    ways.push(inAfter((h) => mentions(h, "vi.restoreAllMocks") || find(h, ts.isPropertyAccessExpression).some((p) => p.name.text === "mockRestore")));
  }
  if (assignsFetch(src).length > 0) ways.push(inAfter((h) => assignsFetch(h).some((b) => !isFake(b.right))));
  return ways.length > 0 && ways.every(Boolean);
}

// --- Rule 3: the function under test is real ------------------------------------

const moduleMocks = (root: ts.Node) => [...viCalls(root, "mock"), ...viCalls(root, "doMock")];

export const noModuleMock = (file: string): boolean => moduleMocks(parse(file)).length === 0;

/** `name` is called, its module is not mocked, and nothing replaces it with a fake. */
export const notMocked =
  (name: string) =>
  (file: string): boolean => {
    const src = parse(file);
    const last = (s: string) => s.split("/").at(-1)!.replace(/\.(m?[jt]sx?)$/, "");
    const word = new RegExp(`\\b${name}\\b`);
    const namespaces = new Map<string, string>(); // local name → module
    const modules = new Set<string>();
    for (const d of find(src, ts.isImportDeclaration)) {
      const bindings = d.importClause?.namedBindings;
      const from = last((d.moduleSpecifier as ts.StringLiteral).text);
      if (bindings && ts.isNamespaceImport(bindings)) {
        namespaces.set(bindings.name.text, from);
      } else if (word.test(d.importClause?.getText() ?? "")) modules.add(from);
    }
    for (const c of find(src, ts.isCallExpression)) {
      if (c.expression.kind !== ts.SyntaxKind.ImportKeyword || !isText(c.arguments[0])) continue;
      const from = last(c.arguments[0].text); // await import("./module")
      const v = find(src, ts.isVariableDeclaration).find((d) => d.initializer && unwrap(d.initializer) === c);
      if (v && ts.isIdentifier(v.name)) namespaces.set(v.name.text, from);
      else if (!v || word.test(v.name.getText())) modules.add(from);
    }
    for (const [local, from] of namespaces) if (calls(src, `${local}.${name}`).length > 0) modules.add(from);
    const mocked = moduleMocks(src).some((c) => (isText(c.arguments[0]) ? modules.has(last((c.arguments[0] as ts.StringLiteral).text)) : true));
    const spied = viCalls(src, "spyOn").some((c) => isText(c.arguments[1], name));
    const isFake = (e?: ts.Expression) => !!e && /^vi\.(fn|mocked)\b/.test(e.getText());
    const replaced =
      find(src, ts.isVariableDeclaration).some((d) => d.name.getText() === name && isFake(d.initializer)) ||
      find(src, ts.isBinaryExpression).some((b) => b.operatorToken.kind === ts.SyntaxKind.EqualsToken && new RegExp(`(^|\\.)${name}$`).test(b.left.getText()) && isFake(b.right));
    const called = calls(src, name, ...[...namespaces.keys()].map((n) => `${n}.${name}`)).length > 0;
    return called && !mocked && !spied && !replaced;
  };

// --- Rule 5: no snapshots -------------------------------------------------------

export const noSnapshots = (file: string): boolean =>
  !find(parse(file), ts.isPropertyAccessExpression).some((p) => /Snapshot$/.test(p.name.text));

// --- Rule 6: a comment above every expect ---------------------------------------

const EXPECT = ["expect", "expect.soft", "expect.poll"];
const DIRECTIVE = /^(eslint|prettier|biome|istanbul|c8|v8|@ts-|TODO|FIXME)/i;

export function commentAboveEveryExpect(file: string): boolean {
  const src = parse(file);
  const lines = file.split("\n").map((l) => l.trim());
  const expects = calls(src, ...EXPECT);
  /** The block of `//` lines that ends directly above. */
  const commentAbove = (line: number) => {
    const text: string[] = [];
    for (let i = line - 1; i >= 0 && lines[i].startsWith("//"); i--) text.unshift(lines[i].replace(/^\/\/\s*/, ""));
    return text.filter((t) => !DIRECTIVE.test(t)).join(" ");
  };
  return (
    expects.length > 0 &&
    expects.every((c) => {
      const words = commentAbove(src.getLineAndCharacterOfPosition(c.getStart()).line).split(/\s+/).filter((w) => /\p{L}/u.test(w));
      return words.length >= 2;
    })
  );
}

// --- Rule 7: an LLM answer is checked by structure --------------------------------

/** A pattern about the form (`/^\S.*\S$/`), not about words. */
const isFormPattern = (e?: ts.Expression): boolean => {
  const r = e && resolve(e);
  return !!r && ts.isRegularExpressionLiteral(r) && !/\p{L}{2,}/u.test(r.text.replace(/\\./g, "").replace(/\/\w*$/, ""));
};

/** `expect.any(String)`, or a text pattern about the form. */
const isAny = (e: ts.Expression): boolean => {
  const r = resolve(e);
  if (!ts.isCallExpression(r)) return false;
  return callee(r) === "expect.any" || (callee(r) === "expect.stringMatching" && isFormPattern(r.arguments[0]));
};

/** Every one of `fields` that is checked is checked by its type or form, and at least one is. */
export const structuralLlmAnswer =
  (fields: string[]) =>
  (file: string): boolean => {
    let structural = 0;
    let exact = 0;

    /** `r.title`, `r["title"]`, `title` taken out of a result, each also with `.trim()` behind it. */
    const isField = (n: ts.Expression): boolean => {
      const e = unwrap(n);
      if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(trim|toString|toLowerCase)$/.test(e.expression.name.text)) {
        return isField(e.expression.expression);
      }
      if (ts.isPropertyAccessExpression(e)) return fields.includes(e.name.text);
      if (ts.isElementAccessExpression(e)) return isText(e.argumentExpression) && fields.includes(e.argumentExpression.text);
      if (!ts.isIdentifier(e)) return false;
      const b = bindingOf(e);
      if (!b?.declaration.initializer) return false;
      if (!b.element) return isField(b.declaration.initializer);
      const from = resolve(b.declaration.initializer);
      return !ts.isObjectLiteralExpression(from) && fields.includes((b.element.propertyName ?? b.element.name).getText());
    };
    const typeofField = (n: ts.Expression): boolean => {
      const e = unwrap(n);
      if (ts.isTypeOfExpression(e)) return isField(e.expression);
      return ts.isBinaryExpression(e) && [e.left, e.right].some(typeofField);
    };
    const checkValue = (v: ts.Expression) => (isAny(v) ? structural++ : exact++);
    const checkObject = (value: ts.Expression) => {
      const o = resolve(value);
      if (ts.isCallExpression(o) && /^expect\.(objectContaining|arrayContaining)$/.test(callee(o)) && o.arguments[0]) return checkObject(o.arguments[0]);
      if (ts.isArrayLiteralExpression(o)) return o.elements.forEach(checkObject);
      if (!ts.isObjectLiteralExpression(o)) return;
      for (const p of o.properties) {
        if (ts.isPropertyAssignment(p)) {
          if (fields.includes(p.name.getText().replace(/['"]/g, ""))) checkValue(p.initializer);
          else checkObject(p.initializer);
        } else if (ts.isShorthandPropertyAssignment(p) && fields.includes(p.name.text)) exact++;
        else if (ts.isSpreadAssignment(p)) checkObject(p.expression);
      }
    };

    for (const e of calls(parse(file), ...EXPECT)) {
      const subject = e.arguments[0] && unwrap(e.arguments[0]);
      // expect(x).matcher(arg), also with .not / .resolves in between
      let access: ts.Node = e.parent;
      let negated = false;
      while (ts.isPropertyAccessExpression(access) && ts.isPropertyAccessExpression(access.parent)) {
        negated ||= access.name.text === "not";
        access = access.parent;
      }
      if (!subject || negated || !ts.isPropertyAccessExpression(access) || !ts.isCallExpression(access.parent)) continue;
      const matcher = access.name.text;
      const [arg, second] = access.parent.arguments;

      if (typeofField(subject)) structural++;
      else if (isField(subject)) {
        const bare = (n: ts.Expression) => unwrap(n).getText().replace(/\.trim\(\)$/, "");
        const itself = !!arg && bare(arg) === bare(subject);
        if (matcher === "toBeTypeOf" || (arg && isAny(arg)) || (matcher === "toMatch" && isFormPattern(arg))) structural++;
        else if (!itself && /^(toBe|toEqual|toStrictEqual|toContain|toMatch)$/.test(matcher)) exact++;
      } else if (matcher === "toHaveProperty") {
        if (isText(arg) && fields.includes(arg.text) && second) checkValue(second);
      } else if (arg && /^(toEqual|toStrictEqual|toMatchObject)$/.test(matcher)) checkObject(arg);
    }
    return structural > 0 && exact === 0;
  };

// --- `// Covers:` block of test-writer-backend ------------------------------------

export function coversBlock(file: string): boolean {
  const lines = file.split("\n").map((l) => l.trim());
  const first = lines.findIndex(Boolean);
  return lines[first] === "// Covers:" && /^\/\/.*\p{L}{2,}/u.test(lines[first + 1] ?? "");
}
