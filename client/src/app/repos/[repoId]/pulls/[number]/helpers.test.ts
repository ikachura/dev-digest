import { describe, it, expect } from "vitest";
import { diffTargetHref, readDiffTarget } from "./helpers";

const PR = "/repos/r1/pulls/7";
const paramsOf = (href: string) => new URL(href, "http://localhost").searchParams;

describe("diff target in the page address", () => {
  it.each([
    "src/a.ts",
    "docs/my notes.md",
    "src/c#/a&b=c?.ts",
    "app/repos/[id]/(group)/page.tsx",
    "документи/план 1.md",
    "a+b%20c.ts",
  ])("AC-26: %s survives the way into the address and back, with and without a line", (file) => {
    const href = diffTargetHref(PR, file, 12);
    expect(new URL(href, "http://localhost").pathname).toBe(PR);
    expect(paramsOf(href).get("tab")).toBe("diff");
    expect(readDiffTarget(paramsOf(href))).toEqual({ file, line: 12 });
    expect(readDiffTarget(paramsOf(diffTargetHref(PR, file)))).toEqual({ file, line: null });
  });

  it.each(["abc", "0", "-1", "1.5", "1e3", "", "99999999999999999999"])(
    "AC-26: line=%s gives the file without a line",
    (line) => {
      expect(readDiffTarget(new URLSearchParams({ file: "src/a.ts", line }))).toEqual({ file: "src/a.ts", line: null });
    },
  );

  it("AC-26: no file, no target", () => {
    expect(readDiffTarget(new URLSearchParams("tab=diff&line=3"))).toBeNull();
    expect(readDiffTarget(new URLSearchParams("tab=diff&file="))).toBeNull();
  });
});
