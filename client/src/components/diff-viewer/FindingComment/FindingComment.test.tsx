import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import prReviewMessages from "../../../../messages/en/prReview.json";
import shellMessages from "../../../../messages/en/shell.json";
import { FindingComment } from "./FindingComment";
import { DiffViewer, type DiffFindingApi } from "..";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "WARNING",
  category: "perf",
  title: "N+1 query in user loop",
  file: "src/api/users.ts",
  start_line: 45,
  end_line: 52,
  rationale: "Each iteration issues its own **query**.",
  suggestion: "Batch the lookups with a single `IN` query.",
  confidence: 0.82,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, shell: shellMessages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingComment", () => {
  it("shows the finding, fires accept/dismiss and collapses to one line", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingComment finding={FINDING} onAction={onAction} />);

    expect(screen.getByText("N+1 query in user loop")).toBeInTheDocument();
    expect(screen.getByText("Warning")).toBeInTheDocument(); // severity badge
    expect(screen.getByText("perf")).toBeInTheDocument();
    expect(screen.getByText("L45–52")).toBeInTheDocument();
    expect(screen.getByText("82% conf")).toBeInTheDocument();
    expect(screen.getByText("query")).toBeInTheDocument(); // markdown rationale
    expect(screen.getByText("Suggested fix")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onAction).toHaveBeenCalledWith("dismiss");

    const toggle = screen.getByRole("button", { name: "Collapse finding" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    const collapsed = screen.getByRole("button", { name: "Expand finding" });
    expect(collapsed).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("N+1 query in user loop")).toBeInTheDocument();
    expect(screen.queryByText("query")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
  });

  it("disables both actions while pending and shows a single-line label", () => {
    renderWithIntl(
      <FindingComment
        finding={{ ...FINDING, start_line: 12, end_line: 12, accepted_at: "2026-12-10T00:00:00Z" }}
        pending
        onAction={() => {}}
      />,
    );
    expect(screen.getByText("L12")).toBeInTheDocument();
    expect(screen.getByText("accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeDisabled();
  });
});

describe("DiffViewer with findings", () => {
  // new side: 44 ctx, 45 add, 46 ctx
  const FILES: PrFile[] = [
    {
      path: "src/api/users.ts",
      additions: 1,
      deletions: 0,
      patch: "@@ -44,2 +44,3 @@\n const a = 1;\n+for (const u of users) await q(u);\n const b = 2;",
    },
    { path: "src/clean.ts", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n x;\n+y;" },
  ];
  const ON_LINE = FINDING;
  const OUTSIDE: FindingRecord = {
    ...FINDING,
    id: "f2",
    severity: "CRITICAL",
    title: "Webhook signature check ignores timestamp",
    start_line: 88,
    end_line: 91,
  };

  function api(over: Partial<DiffFindingApi> = {}): DiffFindingApi {
    return { findings: [ON_LINE, OUTSIDE], show: true, pendingId: null, onAction: vi.fn(), ...over };
  }

  it("anchors a finding under its line, lists the rest outside the patch and marks the file", () => {
    const findingApi = api({ pendingId: "f2" });
    renderWithIntl(<DiffViewer files={FILES} findings={findingApi} />);

    // Line label + comment under the anchored line; the dot on the file header only.
    expect(screen.getByText("warning")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "This file has review findings" })).toHaveLength(1);
    expect(screen.getByText("N+1 query in user loop")).toBeInTheDocument();

    const outside = screen.getByRole("region", { name: "Findings outside the visible diff" });
    expect(within(outside).getByText("These lines are not part of this file's patch.")).toBeInTheDocument();
    expect(within(outside).getByText("Webhook signature check ignores timestamp")).toBeInTheDocument();
    expect(within(outside).getByRole("button", { name: "Accept" })).toBeDisabled();

    // Accept on the anchored comment reports the finding id.
    const [anchoredAccept] = screen.getAllByRole("button", { name: "Accept" });
    fireEvent.click(anchoredAccept!);
    expect(findingApi.onAction).toHaveBeenCalledWith("f1", "accept");
  });

  it("hides comments but keeps the line label and dot when show is off; a collapse-all signal starts the cards closed", () => {
    renderWithIntl(<DiffViewer files={FILES} findings={api({ show: false })} />);
    expect(screen.getByText("warning")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "This file has review findings" })).toBeInTheDocument();
    expect(screen.queryByText("N+1 query in user loop")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Findings outside the visible diff" })).not.toBeInTheDocument();

    cleanup();
    renderWithIntl(
      <DiffViewer files={FILES} findings={api()} filesWithFindings={new Set(["src/clean.ts"])} openAll={{ open: false, rev: 1 }} />,
    );
    expect(screen.getByText("src/api/users.ts")).toBeInTheDocument();
    expect(screen.queryByText("y;")).not.toBeInTheDocument();
    expect(screen.queryByText("N+1 query in user loop")).not.toBeInTheDocument();
    // filesWithFindings drives the dot, not the findings list
    const dots = screen.getAllByRole("img", { name: "This file has review findings" });
    expect(dots).toHaveLength(1);
    fireEvent.click(screen.getByText("src/clean.ts"));
    expect(screen.getByText("y;")).toBeInTheDocument();
  });
});
