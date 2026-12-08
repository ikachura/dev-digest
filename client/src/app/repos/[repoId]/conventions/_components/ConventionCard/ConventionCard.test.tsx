/* ConventionCard — rendering, accept / reject toggling and inline rule edit. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import { ToastProvider } from "../../../../../../lib/toast";
import { ConventionCard } from "./ConventionCard";
import { confidenceColor, evidenceLabel, nextStatus } from "./helpers";

afterEach(cleanup);

const C: ConventionCandidate = {
  id: "c1",
  rule: "Always use async/await instead of .then() chains",
  evidence_path: "src/api/users.ts",
  evidence_snippet: "const user = await db.users.find(id);",
  evidence_start_line: 23,
  evidence_end_line: 31,
  confidence: 0.91,
  accepted: false,
  status: "pending",
};

function setup(over: Partial<ConventionCandidate> = {}, onRule = vi.fn(async (_rule: string) => undefined)) {
  const onStatus = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ToastProvider>
        <ConventionCard
          convention={{ ...C, ...over }}
          repoFullName="acme/payments-api"
          branch="main"
          onStatus={onStatus}
          onRule={onRule}
        />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
  return { onStatus, onRule };
}

describe("ConventionCard", () => {
  it("shows the rule, evidence linked to GitHub, snippet and confidence", () => {
    setup();
    expect(screen.getByRole("heading", { name: C.rule })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /src\/api\/users\.ts:23-31/ });
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/main/src/api/users.ts#L23-L31");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText(C.evidence_snippet)).toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
  });

  it("accepts and rejects; clicking the active decision returns to pending", () => {
    const first = setup();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(first.onStatus.mock.calls).toEqual([["accepted"], ["rejected"]]);
    cleanup();

    const acc = setup({ status: "accepted", accepted: true });
    const btn = screen.getByRole("button", { name: "Accepted" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btn);
    expect(acc.onStatus).toHaveBeenCalledWith("pending");
  });

  it("edits the rule inline", async () => {
    const { onRule } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Rule" });
    fireEvent.change(box, { target: { value: "Use async/await, never .then()" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onRule).toHaveBeenCalledWith("Use async/await, never .then()");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Rule" })).not.toBeInTheDocument());
  });

  it("keeps the editor open with the edit when saving fails", async () => {
    const onRule = vi.fn(async (_rule: string) => {
      throw new Error("PATCH failed");
    });
    setup({}, onRule);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rule" }), { target: { value: "Edited rule" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onRule).toHaveBeenCalled());
    expect(screen.getByRole("textbox", { name: "Rule" })).toHaveValue("Edited rule");
  });

  it("says when the snippet could not be copied", async () => {
    const clipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    setup();
    fireEvent.click(screen.getByRole("button", { name: /copy/i }));
    expect(await screen.findByText(/Couldn’t copy/)).toBeInTheDocument();
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  });
});

describe("ConventionCard helpers", () => {
  it("colours confidence by threshold", () => {
    expect(confidenceColor(0.91)).toBe("var(--ok)");
    expect(confidenceColor(0.78)).toBe("var(--warn)");
    expect(confidenceColor(0.4)).toBe("var(--crit)");
  });
  it("labels evidence with lines when known", () => {
    expect(evidenceLabel(C)).toBe("src/api/users.ts:23-31");
    expect(evidenceLabel({ ...C, evidence_end_line: 23 })).toBe("src/api/users.ts:23");
    expect(evidenceLabel({ ...C, evidence_start_line: null })).toBe("src/api/users.ts");
  });
  it("toggles status", () => {
    expect(nextStatus("pending", "accepted")).toBe("accepted");
    expect(nextStatus("accepted", "accepted")).toBe("pending");
    expect(nextStatus("accepted", "rejected")).toBe("rejected");
  });
});
