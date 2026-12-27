import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../messages/en/prReview.json";
import { FindingCard } from "./FindingCard";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });

  it("SPEC-11 AC-1, AC-2, AC-8: offers an eval case after a decision, or opens the one it has", () => {
    const onOpen = vi.fn();
    const card = (over: Partial<FindingRecord>, caseId: string | null = null) => {
      cleanup();
      renderWithIntl(<FindingCard f={{ ...FINDING, ...over }} defaultExpanded evalCase={{ caseId, onOpen }} />);
    };
    card({});
    const undecided = screen.getByRole("button", { name: "Turn into eval case" });
    expect(undecided).toBeDisabled();
    expect(undecided).toHaveAccessibleDescription("Accept or dismiss the finding first.");

    for (const decided of [{ accepted_at: "2026-12-26T10:00:00Z" }, { dismissed_at: "2026-12-26T10:00:00Z" }]) {
      card(decided);
      fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
      expect(screen.queryByText(/first\.$/)).not.toBeInTheDocument();
    }
    card({}, "c1"); // the decision was taken back, the case is still there
    fireEvent.click(screen.getByRole("button", { name: "In eval set" }));
    expect(onOpen).toHaveBeenCalledTimes(3);

    cleanup();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded />);
    expect(screen.queryByRole("button", { name: /eval/ })).not.toBeInTheDocument();
  });

  it("opens from its title, once per click, and names the severity in text", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, start_line: 15, end_line: 11 }} />);
    const title = screen.getByRole("button", { name: FINDING.title });
    expect(screen.getByRole("img", { name: "Critical" })).toBeInTheDocument();
    expect(screen.getByText("src/config.ts:11-15")).toBeInTheDocument();
    expect(title).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(title);
    expect(title).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Suggested fix")).toBeInTheDocument();
    fireEvent.click(title);
    expect(title).toHaveAttribute("aria-expanded", "false");
  });
});
