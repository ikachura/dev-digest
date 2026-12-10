import { describe, it, expect } from "vitest";
import type { IntentSource } from "@devdigest/shared";
import { basisLabelKey, confidenceTone, driftCount, isCapped, riskIcon, riskTone, sortSources } from "./helpers";

const src = (kind: IntentSource["kind"], status: IntentSource["status"], ref: string = kind): IntentSource => ({
  kind,
  ref,
  status,
  chars: 10,
});

describe("IntentCard helpers", () => {
  it("maps basis and confidence to label keys and tones", () => {
    expect(basisLabelKey("stated")).toBe("basis.stated");
    expect(basisLabelKey("inferred")).toBe("basis.inferred");
    expect(confidenceTone("high")).toBe("ok");
    expect(confidenceTone("medium")).toBe("warn");
    expect(confidenceTone("low")).toBe("danger");
    expect(riskIcon("auth")).toBe("Lock");
    expect(riskIcon("dependency")).toBe("Boxes");
  });

  it("flags capped confidence only for linked issues/docs that were not read", () => {
    expect(isCapped(null)).toBe(false);
    expect(isCapped([src("issue", "used"), src("repo_doc", "truncated")])).toBe(false);
    // A failed built-in source (title, files…) never caps.
    expect(isCapped([src("files", "error")])).toBe(false);
    expect(isCapped([src("issue", "used"), src("external_doc", "not_fetched")])).toBe(true);
    expect(isCapped([src("repo_doc", "not_found")])).toBe(true);
  });

  it("counts drift files and sorts sources used → truncated → others (stable)", () => {
    expect(driftCount(undefined)).toBe(0);
    expect(driftCount(["a.ts", "b.ts"])).toBe(2);
    const sorted = sortSources([
      src("external_doc", "error", "e"),
      src("issue", "not_found", "n"),
      src("repo_doc", "truncated", "t"),
      src("title", "used", "u1"),
      src("description", "used", "u2"),
      src("external_doc", "not_fetched", "f"),
    ]);
    expect(sorted.map((s) => s.ref)).toEqual(["u1", "u2", "t", "n", "f", "e"]);
  });
});

describe("riskTone", () => {
  it("gives security/auth the critical tone and keeps config/other neutral", () => {
    expect(riskTone("security").color).toBe("var(--crit)");
    expect(riskTone("auth").color).toBe("var(--crit)");
    expect(riskTone("data").color).toBe("var(--warn)");
    expect(riskTone("other").bg).toBe("transparent");
  });
});
