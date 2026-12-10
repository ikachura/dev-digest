import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import prReviewMessages from "../../../../../../../../messages/en/prReview.json";
import shellMessages from "../../../../../../../../messages/en/shell.json";

const mocks = vi.hoisted(() => ({
  reviews: undefined as unknown,
  comments: [] as unknown[],
  smart: {} as Record<string, unknown>,
  mutate: vi.fn(),
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: mocks.comments }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: mocks.reviews }),
  useFindingAction: () => ({ mutate: mocks.mutate, isPending: false, variables: undefined }),
}));
vi.mock("@/lib/hooks/smart-diff", () => ({ useSmartDiff: () => mocks.smart }));

import { DiffTab } from "./DiffTab";

const patch = (extra: string) => `@@ -10,2 +10,3 @@\n a;\n+${extra};\n c;`; // new lines 10, 11, 12
const FILES: PrFile[] = [
  { path: "README.md", additions: 1, deletions: 0, patch: patch("readme-line") },
  { path: "pnpm-lock.yaml", additions: 1, deletions: 0, patch: patch("lock-line") },
  { path: "src/core.ts", additions: 1, deletions: 0, patch: patch("core-line") },
  { path: "src/big.ts", additions: 150, deletions: 100, patch: patch("big-line") },
  { path: "test/core.test.ts", additions: 1, deletions: 0, patch: patch("test-line") },
  { path: "src/index.ts", additions: 1, deletions: 0, patch: patch("wiring-line") },
];
const file = (path: string, lines: number[] = []) => {
  const f = FILES.find((x) => x.path === path)!;
  return { path, additions: f.additions, deletions: f.deletions, finding_lines: lines };
};
const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [file("src/core.ts", [11, 99]), file("src/big.ts")] },
    { role: "tests", files: [file("test/core.test.ts")] },
    { role: "wiring", files: [file("src/index.ts")] },
    { role: "docs", files: [file("README.md")] },
    { role: "boilerplate", files: [file("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
};

const finding = (over: Partial<FindingRecord>): FindingRecord => ({
  id: "f1",
  severity: "CRITICAL",
  category: "bug",
  title: "On-line finding",
  file: "src/core.ts",
  start_line: 11,
  end_line: 11,
  rationale: "why",
  suggestion: null,
  confidence: 0.9,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
  ...over,
});
const REVIEW: ReviewRecord = {
  id: "r1",
  pr_id: "pr-1",
  agent_id: "a1",
  run_id: null,
  kind: "review",
  verdict: null,
  summary: null,
  score: null,
  model: null,
  created_at: "2026-12-10T00:00:00Z",
  findings: [finding({}), finding({ id: "f2", severity: "WARNING", title: "Off-patch finding", start_line: 99, end_line: 99 })],
};

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, shell: shellMessages }}>
      <DiffTab prId="pr-1" filesCount={FILES.length} files={FILES} canComment={false} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mocks.reviews = [REVIEW];
  mocks.comments = [];
  mocks.smart = { data: SMART, isError: false, refetch: vi.fn() };
  mocks.mutate.mockReset();
});
afterEach(cleanup);

describe("DiffTab", () => {
  it("Smart order: five role groups in order, ● N counts files, docs/boilerplate collapsed, big core file closed", () => {
    renderTab();
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      expect.stringMatching(/^Core.*Business logic — review these first/),
      expect.stringMatching(/^Tests/),
      expect.stringMatching(/^Wiring/),
      expect.stringMatching(/^Docs/),
      expect.stringMatching(/^Boilerplate/),
    ]);
    expect(within(headings[0]!).getByText("2 files")).toBeInTheDocument();
    expect(within(headings[1]!).getByText("1 file")).toBeInTheDocument();
    // two finding lines in ONE file → "● 1", only the core group has it
    expect(screen.getAllByRole("img", { name: /with findings$/ })).toHaveLength(1);
    expect(within(headings[0]!).getByRole("img", { name: "1 file with findings" })).toHaveTextContent("● 1");

    expect(screen.getByRole("button", { name: /^Core/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("core-line;")).toBeInTheDocument();
    expect(screen.queryByText("big-line;")).not.toBeInTheDocument(); // 250 changed lines → closed
    expect(screen.getByText("src/big.ts")).toBeInTheDocument();

    const docs = screen.getByRole("button", { name: /^Docs/ });
    expect(docs).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    fireEvent.click(docs);
    expect(docs).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("README.md")).toBeInTheDocument();
    expect(screen.getByText("readme-line;")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /^Boilerplate/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
  });

  it("hides roles with no files", () => {
    mocks.smart = { data: { ...SMART, groups: SMART.groups.slice(0, 2) }, isError: false, refetch: vi.fn() };
    renderTab();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Docs/ })).not.toBeInTheDocument();
  });

  it("Original order shows the flat list in files[] order without group headers, and back", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    const paths = screen.getAllByText(/^[\w./-]+\.(ts|md|yaml)$/).map((e) => e.textContent);
    expect(paths).toEqual(FILES.map((f) => f.path));

    fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(5);
  });

  it("Original order has one expand/collapse-all button for the flat list", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByText("core-line;")).toBeInTheDocument();
    expect(screen.getByText("readme-line;")).toBeInTheDocument();
    expect(screen.queryByText("big-line;")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse all files" }));
    expect(screen.queryByText("core-line;")).not.toBeInTheDocument();
    expect(screen.queryByText("readme-line;")).not.toBeInTheDocument();
    expect(screen.getByText("src/core.ts")).toBeInTheDocument(); // header stays

    fireEvent.click(screen.getByRole("button", { name: "Expand all files" }));
    expect(screen.getByText("core-line;")).toBeInTheDocument();
    expect(screen.getByText("big-line;")).toBeInTheDocument(); // large file opens too
  });

  it("findings toggle hides finding comments but keeps line label and dot, and Accept/Dismiss send the prId", () => {
    renderTab();
    expect(screen.getByText("On-line finding")).toBeInTheDocument();
    const outside = screen.getByRole("region", { name: "Findings outside the visible diff" });
    expect(within(outside).getByText("Off-patch finding")).toBeInTheDocument();

    const [accept] = screen.getAllByRole("button", { name: "Accept" });
    fireEvent.click(accept!);
    expect(mocks.mutate).toHaveBeenCalledWith({ findingId: "f1", action: "accept", prId: "pr-1" });
    fireEvent.click(within(outside).getByRole("button", { name: "Dismiss" }));
    expect(mocks.mutate).toHaveBeenCalledWith({ findingId: "f2", action: "dismiss", prId: "pr-1" });

    expect(screen.queryByRole("button", { name: /comments \(/ })).not.toBeInTheDocument(); // no GitHub comments → no comments toggle
    fireEvent.click(screen.getByRole("button", { name: "Hide findings (2)" }));
    expect(screen.queryByText("On-line finding")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Findings outside the visible diff" })).not.toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "This file has review findings" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show findings (2)" }));
    expect(screen.getByText("On-line finding")).toBeInTheDocument();
  });

  it("comments and findings have separate toggles; each hides only its own content", () => {
    mocks.comments = [
      { id: 1, path: "src/core.ts", line: 11, side: "RIGHT", body: "GitHub says hi", user: "octo", created_at: "2026-12-10T00:00:00Z" },
    ];
    renderTab();
    expect(screen.getByText("GitHub says hi")).toBeInTheDocument();
    expect(screen.getByText("On-line finding")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide comments (1)" }));
    expect(screen.queryByText("GitHub says hi")).not.toBeInTheDocument();
    expect(screen.getByText("On-line finding")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide findings (2)" }));
    expect(screen.queryByText("On-line finding")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show comments (1)" }));
    expect(screen.getByText("GitHub says hi")).toBeInTheDocument();
    expect(screen.queryByText("On-line finding")).not.toBeInTheDocument();
  });

  it("no toggle without comments or findings; shows 'review not run yet' only when no review exists", () => {
    mocks.reviews = [];
    renderTab();
    expect(screen.getByText(/Review not run yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /(comments|findings) \(/ })).not.toBeInTheDocument();
    cleanup();
    mocks.reviews = [REVIEW];
    renderTab();
    expect(screen.queryByText(/Review not run yet/)).not.toBeInTheDocument();
  });

  it("shows a loading state, then an error fallback with Retry and the original list", () => {
    mocks.smart = { data: undefined, isError: false, isLoading: true, refetch: vi.fn() };
    renderTab();
    expect(screen.getByRole("status")).toHaveTextContent("Grouping files by role…");
    expect(screen.queryByText("src/core.ts")).not.toBeInTheDocument();
    cleanup();

    const refetch = vi.fn();
    mocks.smart = { data: undefined, isError: true, refetch };
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't group the files — showing the original order.");
    expect(screen.getByText("src/core.ts")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalled();
  });
});
