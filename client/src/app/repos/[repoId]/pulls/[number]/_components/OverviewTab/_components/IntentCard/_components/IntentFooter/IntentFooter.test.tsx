/* IntentFooter — model · cost (~ + tooltip when estimated) · relative generated
   time · Regenerate. Missing metadata hides its segment; while regenerating the
   button reads "Regenerating…" and is disabled. The clock is pinned so the
   relative time is deterministic. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntentRecord } from "@devdigest/shared";
import brief from "../../../../../../../../../../../../messages/en/brief.json";
import { IntentFooter } from "./IntentFooter";

const NOW = new Date("2026-12-10T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BASE: PrIntentRecord = {
  pr_id: "pr1",
  intent: "Add rate limiting.",
  in_scope: [],
  out_of_scope: [],
  model: "deepseek/deepseek-v4-flash",
  provider: "openrouter",
  cost_usd: 0.0012,
  cost_estimated: true,
  generated_at: new Date(NOW.getTime() - 3 * 60 * 60_000).toISOString(),
};

function renderFooter(intent: PrIntentRecord, regenerating = false) {
  const onRegenerate = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <IntentFooter intent={intent} regenerating={regenerating} onRegenerate={onRegenerate} />
    </NextIntlClientProvider>,
  );
  return { onRegenerate };
}

describe("IntentFooter", () => {
  it("shows model, estimated cost with tooltip, relative time, and Regenerate calls back", () => {
    const { onRegenerate } = renderFooter(BASE);

    expect(screen.getByText("deepseek/deepseek-v4-flash")).toBeInTheDocument();
    expect(screen.getByText("~$0.0012")).toBeInTheDocument();
    expect(screen.getByText(/^Cost/)).toHaveAttribute("title", "Estimated from token counts");
    const time = screen.getByText("Generated 3 hours ago");
    expect(time).toHaveAttribute("datetime", BASE.generated_at);

    const btn = screen.getByRole("button", { name: "Regenerate" });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("billed cost has no ~ and no tooltip; missing metadata hides its segment", () => {
    renderFooter({ ...BASE, cost_estimated: false });
    expect(screen.getByText("$0.0012")).toBeInTheDocument();
    expect(screen.getByText(/^Cost/)).not.toHaveAttribute("title");
    cleanup();

    renderFooter({ ...BASE, model: null, cost_usd: null, generated_at: null });
    expect(screen.queryByText(/^Model/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Cost/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Generated/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeInTheDocument();
  });

  it("while regenerating the button reads Regenerating… and is disabled", () => {
    const { onRegenerate } = renderFooter(BASE, true);
    const btn = screen.getByRole("button", { name: "Regenerating…" });
    expect(btn).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Regenerate" })).not.toBeInTheDocument();
    fireEvent.click(btn);
    expect(onRegenerate).not.toHaveBeenCalled();
  });
});
