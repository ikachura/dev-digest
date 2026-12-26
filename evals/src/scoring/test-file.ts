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
    if (m[1].includes("expect(")) return m[1];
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
const calls = (root: ts.Node, name: string) => find(root, ts.isCallExpression).filter((c) => callee(c) === name);

const unwrap = (n: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n)
    ? unwrap(n.expression)
    : n;

/** The value of a `const x = …`, or the expression itself. */
function resolve(n: ts.Expression, depth = 0): ts.Expression {
  const e = unwrap(n);
  if (!ts.isIdentifier(e) || depth > 5) return e;
  const decl = find(e.getSourceFile(), ts.isVariableDeclaration).find(
    (d) => ts.isIdentifier(d.name) && d.name.text === e.text && d.initializer && d.parent.flags & ts.NodeFlags.Const,
  );
  return decl?.initializer ? resolve(decl.initializer, depth + 1) : e;
}

// --- Rule 1: fixed clock ------------------------------------------------------

/** A time that is the same in every run: literals, dates made of literals, arithmetic on them. */
function isFixedTime(n: ts.Expression): boolean {
  const e = resolve(n);
  if (ts.isNumericLiteral(e) || ts.isStringLiteralLike(e)) return true;
  if (ts.isPrefixUnaryExpression(e)) return isFixedTime(e.operand);
  if (ts.isBinaryExpression(e)) return isFixedTime(e.left) && isFixedTime(e.right);
  if (ts.isNewExpression(e)) {
    return e.expression.getText() === "Date" && !!e.arguments?.length && e.arguments.every(isFixedTime);
  }
  if (ts.isCallExpression(e)) {
    const name = callee(e);
    if (name === "Date.UTC" || name === "Date.parse") return e.arguments.length > 0 && e.arguments.every(isFixedTime);
    return ts.isPropertyAccessExpression(e.expression) && /^(getTime|valueOf)$/.test(e.expression.name.text)
      ? isFixedTime(e.expression.expression)
      : false;
  }
  return false;
}

export function fixedClock(file: string): boolean {
  const src = parse(file);
  const set = calls(src, "vi.setSystemTime");
  return (
    calls(src, "vi.useFakeTimers").length > 0 &&
    set.length > 0 &&
    set.every((c) => c.arguments.length === 1 && isFixedTime(c.arguments[0]))
  );
}

// --- Rule 2: clean-up ---------------------------------------------------------

export const realTimersInAfterEach = (file: string): boolean =>
  calls(parse(file), "afterEach").some((c) =>
    c.arguments.some((a) => find(a, ts.isPropertyAccessExpression).some((p) => p.getText() === "vi.useRealTimers")),
  );

// --- Rule 3: the function under test is real ------------------------------------

const moduleMocks = (root: ts.Node) => [...calls(root, "vi.mock"), ...calls(root, "vi.doMock")];

export const noModuleMock = (file: string): boolean => moduleMocks(parse(file)).length === 0;

/** `name` is called, its module is not mocked, and nothing replaces it with a fake. */
export const notMocked =
  (name: string) =>
  (file: string): boolean => {
    const src = parse(file);
    const bare = (s: string) => s.replace(/\.(js|ts)$/, "");
    const modules = find(src, ts.isImportDeclaration)
      .filter((d) => new RegExp(`\\b${name}\\b`).test(d.importClause?.getText() ?? ""))
      .map((d) => bare((d.moduleSpecifier as ts.StringLiteral).text));
    const mocked = moduleMocks(src).some((c) => {
      const target = c.arguments[0];
      return target && (ts.isStringLiteralLike(target) ? modules.includes(bare(target.text)) : true);
    });
    const spied = calls(src, "vi.spyOn").some((c) => c.arguments[1] && ts.isStringLiteralLike(c.arguments[1]) && c.arguments[1].text === name);
    const isFake = (e?: ts.Expression) => !!e && /^vi\.(fn|mocked)\b/.test(e.getText());
    const replaced =
      find(src, ts.isVariableDeclaration).some((d) => d.name.getText() === name && isFake(d.initializer)) ||
      find(src, ts.isBinaryExpression).some(
        (b) => b.operatorToken.kind === ts.SyntaxKind.EqualsToken && b.left.getText() === name && isFake(b.right),
      );
    return calls(src, name).length > 0 && !mocked && !spied && !replaced;
  };

// --- Rule 5: no snapshots -------------------------------------------------------

export const noSnapshots = (file: string): boolean =>
  !find(parse(file), ts.isPropertyAccessExpression).some((p) => /Snapshot$/.test(p.name.text));

// --- Rule 6: a comment above every expect ---------------------------------------

export function commentAboveEveryExpect(file: string): boolean {
  const src = parse(file);
  const lines = file.split("\n");
  const expects = calls(src, "expect");
  return (
    expects.length > 0 &&
    expects.every((c) => {
      const line = src.getLineAndCharacterOfPosition(c.getStart()).line;
      const comment = lines[line - 1]?.trim().match(/^\/\/\s*(.+)$/)?.[1] ?? "";
      return comment.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2;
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

/** Every one of `fields` that is checked is checked by its type, and at least one is. */
export const structuralLlmAnswer =
  (fields: string[]) =>
  (file: string): boolean => {
    const isField = (n: ts.Expression) => ts.isPropertyAccessExpression(n) && fields.includes(n.name.text);
    let structural = 0;
    let exact = 0;

    const checkObject = (value: ts.Expression) => {
      const o = resolve(value);
      if (ts.isArrayLiteralExpression(o)) return o.elements.forEach(checkObject);
      if (!ts.isObjectLiteralExpression(o)) return;
      for (const p of o.properties) {
        if (ts.isPropertyAssignment(p)) {
          if (!fields.includes(p.name.getText().replace(/['"]/g, ""))) checkObject(p.initializer);
          else if (isAny(p.initializer)) structural++;
          else exact++;
        } else if (ts.isShorthandPropertyAssignment(p) && fields.includes(p.name.text)) exact++;
        else if (ts.isSpreadAssignment(p)) checkObject(p.expression);
      }
    };

    for (const e of calls(parse(file), "expect")) {
      const subject = e.arguments[0] && unwrap(e.arguments[0]);
      // expect(x).matcher(arg), also with .not / .resolves in between
      let access: ts.Node = e.parent;
      while (ts.isPropertyAccessExpression(access) && ts.isPropertyAccessExpression(access.parent)) access = access.parent;
      if (!subject || !ts.isPropertyAccessExpression(access) || !ts.isCallExpression(access.parent)) continue;
      const matcher = access.name.text;
      const arg = access.parent.arguments[0];

      if (ts.isTypeOfExpression(subject)) {
        if (isField(unwrap(subject.expression))) structural++;
      } else if (isField(subject)) {
        if (matcher === "toBeTypeOf" || (arg && isAny(arg)) || (matcher === "toMatch" && isFormPattern(arg))) structural++;
        else if (/^(toBe|toEqual|toStrictEqual|toContain|toMatch)$/.test(matcher)) exact++;
      } else if (arg && /^(toEqual|toStrictEqual|toMatchObject|toHaveProperty)$/.test(matcher)) {
        checkObject(arg);
      }
    }
    return structural > 0 && exact === 0;
  };

// --- `// Covers:` block of test-writer-backend ------------------------------------

export function coversBlock(file: string): boolean {
  const lines = file.split("\n").map((l) => l.trim());
  const first = lines.findIndex(Boolean);
  return lines[first] === "// Covers:" && /^\/\/.*\p{L}{2,}/u.test(lines[first + 1] ?? "");
}
