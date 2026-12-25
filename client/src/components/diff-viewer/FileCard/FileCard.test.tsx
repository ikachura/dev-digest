import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import briefMessages from "../../../../messages/en/brief.json";
import prReviewMessages from "../../../../messages/en/prReview.json";
import shellMessages from "../../../../messages/en/shell.json";
import { FileCard } from "./FileCard";
import type { DiffCommentApi } from "../comments";
import type { DiffFindingApi } from "../findings";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "bug",
  title: "Right-line finding",
  file: "src/a.ts",
  start_line: 11,
  end_line: 11,
  rationale: "why",
  suggestion: null,
  confidence: 0.9,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};
const OUTSIDE: FindingRecord = { ...FINDING, id: "f2", title: "Outside finding", start_line: 500, end_line: 500 };
const FILE: PrFile = {
  path: "src/a.ts",
  additions: 1,
  deletions: 0,
  patch: "@@ -10,2 +10,3 @@\n a;\n+added;\n c;", // new lines 10, 11, 12
};

const api = (findings: FindingRecord[]): DiffFindingApi => ({ findings, show: true, pendingId: null, onAction: vi.fn() });

function renderCard(props: Partial<React.ComponentProps<typeof FileCard>>) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, shell: shellMessages }}>
      <FileCard file={FILE} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("FileCard as the target of the page address", () => {
  // jsdom has no scrollIntoView.
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockReset();
    Element.prototype.scrollIntoView = function (this: Element, arg) {
      scroll(this, arg);
    };
  });

  const card = (props: Partial<React.ComponentProps<typeof FileCard>>) => (
    <NextIntlClientProvider
      locale="en"
      messages={{ brief: briefMessages, prReview: prReviewMessages, shell: shellMessages }}
    >
      <FileCard file={FILE} {...props} />
    </NextIntlClientProvider>
  );
  const target = (line: number | null) => ({ file: FILE.path, line });

  it("AC-22: opens a big file, waits until settled, then scrolls once to the row and takes focus; it can be closed", () => {
    const big = { ...FILE, additions: 500 };
    const { rerender } = render(card({ file: big, target: target(11), targetSettled: false, findings: api([FINDING]) }));
    const group = screen.getByRole("group", { name: "src/a.ts" });
    expect(screen.getByText("added;")).toBeInTheDocument();
    expect(group.style.outline).toContain("var(--accent)");
    expect(scroll).not.toHaveBeenCalled();
    expect(group).not.toHaveFocus();

    rerender(card({ file: big, target: target(11), targetSettled: true, findings: api([FINDING]) }));
    expect(scroll).toHaveBeenCalledTimes(1);
    const [row, options] = scroll.mock.calls[0]!;
    expect(row).toContainElement(screen.getByText("added;"));
    expect(row).not.toContainElement(screen.getByText("Right-line finding")); // the code row, not its comments
    expect(options).toEqual({ block: "center" });
    expect(group).toHaveFocus();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("src/a.ts"));
    rerender(card({ file: big, target: target(11), targetSettled: true, findings: api([FINDING, OUTSIDE]) }));
    expect(screen.queryByText("added;")).not.toBeInTheDocument();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("AC-23: without a line it goes to the top of the file, without a note", () => {
    render(card({ target: target(null) }));
    const group = screen.getByRole("group", { name: "src/a.ts" });
    expect(scroll.mock.calls).toEqual([[group, { block: "start" }]]);
    expect(group).toHaveFocus();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it.each([
    ["with a patch", FILE.patch],
    ["without a patch", null],
  ])("AC-25: a line that is not in a file %s: top of the file and a note, only once settled", (_name, patch) => {
    const file = { ...FILE, patch };
    const { rerender } = render(card({ file, target: target(400), targetSettled: false }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    rerender(card({ file, target: target(400), targetSettled: true }));
    const group = screen.getByRole("group", { name: "src/a.ts" });
    expect(screen.getByRole("note")).toHaveTextContent("Line 400 is not in this diff.");
    expect(group).toHaveAccessibleDescription("Line 400 is not in this diff.");
    expect(scroll.mock.calls).toEqual([[group, { block: "start" }]]);
    expect(group).toHaveFocus();
  });

  it("AC-22: a refused reveal keeps the outline but neither scrolls nor takes focus", () => {
    render(card({ target: target(11), claimReveal: () => false }));
    expect(screen.getByRole("group", { name: "src/a.ts" })).not.toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe("FileCard with findings", () => {
  it("puts the finding under the line equal to start_line with its severity label, others outside the patch", () => {
    renderCard({ findings: api([FINDING, OUTSIDE]), hasFindings: true });
    expect(screen.getByText("blocker")).toBeInTheDocument();
    expect(screen.getByText("Right-line finding")).toBeInTheDocument();
    const outside = screen.getByRole("region", { name: "Findings outside the visible diff" });
    expect(within(outside).getByText("Outside finding")).toBeInTheDocument();
    expect(within(outside).queryByText("Right-line finding")).not.toBeInTheDocument();
  });

  it("a file without a patch lists every finding outside the patch", () => {
    renderCard({ file: { ...FILE, patch: null }, findings: api([FINDING]) });
    expect(screen.getByText("No diff text available (binary or unfetched patch).")).toBeInTheDocument();
    const outside = screen.getByRole("region", { name: "Findings outside the visible diff" });
    expect(within(outside).getByText("Right-line finding")).toBeInTheDocument();
  });

  it("the dot is a bare marker, separate from the GitHub comment counter", () => {
    const commenting = {
      comments: [{ id: 1, path: "src/a.ts", line: 11, side: "RIGHT", body: "hi", user: "u", created_at: "2026-12-10T00:00:00Z" }],
      canComment: false,
      showComments: true,
      posting: false,
      onSubmit: vi.fn(),
    } as unknown as DiffCommentApi;
    renderCard({ findings: api([]), hasFindings: true, commenting });
    const dot = screen.getByRole("img", { name: "This file has review findings" });
    expect(dot).toBeEmptyDOMElement();
    expect(dot).not.toHaveTextContent(/\d/);
    expect(screen.getByText("1")).toBeInTheDocument(); // comment counter
    cleanup();
    renderCard({ findings: api([]), hasFindings: false });
    expect(screen.queryByRole("img", { name: "This file has review findings" })).not.toBeInTheDocument();
  });

  it("header summary: dot in the top severity colour, its icon and the finding count", () => {
    const warn: FindingRecord = { ...FINDING, id: "f3", severity: "WARNING" };
    renderCard({ findings: api([warn, FINDING, OUTSIDE]), hasFindings: true, defaultOpen: false });
    expect(screen.getByLabelText("3 findings")).toHaveTextContent("3");
    expect(screen.getByRole("img", { name: "This file has review findings" })).toHaveStyle({ background: "var(--crit)" });
  });

  it("openAll overrides defaultOpen and re-applies on every new rev", () => {
    const { rerender } = renderCard({ defaultOpen: false, openAll: { open: true, rev: 1 } });
    expect(screen.getByText("added;")).toBeInTheDocument();
    const wrap = (openAll: { open: boolean; rev: number }) => (
      <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, shell: shellMessages }}>
        <FileCard file={FILE} defaultOpen={false} openAll={openAll} />
      </NextIntlClientProvider>
    );
    rerender(wrap({ open: false, rev: 2 }));
    expect(screen.queryByText("added;")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("src/a.ts")); // manual toggle still works
    expect(screen.getByText("added;")).toBeInTheDocument();
    rerender(wrap({ open: false, rev: 3 }));
    expect(screen.queryByText("added;")).not.toBeInTheDocument();
  });

  it("defaultOpen=false keeps the body closed until the header is clicked", () => {
    renderCard({ findings: api([FINDING]), defaultOpen: false });
    expect(screen.queryByText("added;")).not.toBeInTheDocument();
    expect(screen.queryByText("Right-line finding")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("src/a.ts"));
    expect(screen.getByText("added;")).toBeInTheDocument();
    expect(screen.getByText("Right-line finding")).toBeInTheDocument();
  });
});
