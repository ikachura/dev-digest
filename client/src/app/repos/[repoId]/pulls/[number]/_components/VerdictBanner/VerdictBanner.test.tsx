import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";
import { VerdictBanner } from "./VerdictBanner";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("VerdictBanner (smoke)", () => {
  it("shows verdict label + score + finding count (no duplicated blockers text)", () => {
    renderWithIntl(
      <VerdictBanner
        verdict="request_changes"
        summary="Hardcoded secret introduced."
        score={42}
        findingsCount={1}
        blockers={1}
        agentName="Security Reviewer"
      />,
    );
    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("1 findings")).toBeInTheDocument();
    expect(screen.queryByText(/blocker/)).not.toBeInTheDocument();
  });

  it("SPEC-03 D7: labels come from prReview by default and from the given namespace otherwise", () => {
    const labels = (of: string) => ({ verdict: { approve: `${of} approve`, findingsCount: `${of} {count}`, prScore: `${of} score` } });
    const ui = (namespace?: "brief.banner") => (
      <NextIntlClientProvider locale="en" messages={{ prReview: labels("runs"), brief: { banner: labels("brief") } }}>
        <VerdictBanner verdict="approve" summary={null} score={90} findingsCount={3} namespace={namespace} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui());
    for (const text of ["runs approve", "runs 3", "runs score"]) expect(screen.getByText(text)).toBeInTheDocument();
    rerender(ui("brief.banner"));
    for (const text of ["brief approve", "brief 3", "brief score"]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/^runs/)).not.toBeInTheDocument();
  });
});
