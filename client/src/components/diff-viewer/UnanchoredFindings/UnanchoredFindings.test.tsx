import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import prReviewMessages from "../../../../messages/en/prReview.json";
import shellMessages from "../../../../messages/en/shell.json";
import { UnanchoredFindings } from "./UnanchoredFindings";
import type { DiffFindingApi } from "../findings";

afterEach(cleanup);

const F1: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "bug",
  title: "First outside",
  file: "src/a.ts",
  start_line: 500,
  end_line: 500,
  rationale: "why",
  suggestion: null,
  confidence: 0.9,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};
const F2: FindingRecord = { ...F1, id: "f2", title: "Second outside" };

function renderBlock(findings: FindingRecord[], onAction = vi.fn()) {
  const api: DiffFindingApi = { findings, show: true, pendingId: null, onAction };
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, shell: shellMessages }}>
      <UnanchoredFindings findings={findings} findingApi={api} />
    </NextIntlClientProvider>,
  );
  return onAction;
}

describe("UnanchoredFindings", () => {
  it("renders nothing without findings", () => {
    renderBlock([]);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("lists each finding under a labelled region with a hint, and Accept reports the finding id", () => {
    const onAction = renderBlock([F1, F2]);
    const region = screen.getByRole("region", { name: "Findings outside the visible diff" });
    expect(within(region).getByText("These lines are not part of this file's patch.")).toBeInTheDocument();
    expect(within(region).getByText("First outside")).toBeInTheDocument();
    expect(within(region).getByText("Second outside")).toBeInTheDocument();
    fireEvent.click(within(region).getAllByRole("button", { name: "Accept" })[1]!);
    expect(onAction).toHaveBeenCalledWith("f2", "accept");
  });
});
