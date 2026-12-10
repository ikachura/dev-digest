import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReviewMessages from "../../../../../../../../../../messages/en/prReview.json";
import type { OpenAllSignal } from "@/components/diff-viewer";
import { SmartDiffGroup } from "./SmartDiffGroup";

afterEach(cleanup);

function renderGroup(props: Partial<React.ComponentProps<typeof SmartDiffGroup>> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages }}>
      <SmartDiffGroup role="core" fileCount={3} findingFileCount={0} {...props}>
        {(openAll: OpenAllSignal | null) => (
          <div>
            group files
            <span data-testid="signal">{openAll ? `${openAll.open}:${openAll.rev}` : "none"}</span>
          </div>
        )}
      </SmartDiffGroup>
    </NextIntlClientProvider>,
  );
}

describe("SmartDiffGroup", () => {
  it("shows label, subtitle and file count, hides the findings badge at 0, and toggles its files", () => {
    renderGroup();
    const header = screen.getByRole("button", { name: /Core/ });
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Business logic — review these first")).toBeInTheDocument();
    expect(screen.getByText("3 files")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText("● 0")).not.toBeInTheDocument();
    expect(screen.getByText(/group files/)).toBeInTheDocument();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/group files/)).not.toBeInTheDocument();
    fireEvent.click(header);
    expect(screen.getByText(/group files/)).toBeInTheDocument();
  });

  it("expand/collapse-all button alternates collapse → expand on an open group", () => {
    renderGroup();
    expect(screen.getByTestId("signal")).toHaveTextContent("none");
    fireEvent.click(screen.getByRole("button", { name: "Collapse all files" }));
    expect(screen.getByTestId("signal")).toHaveTextContent("false:1");
    fireEvent.click(screen.getByRole("button", { name: "Expand all files" }));
    expect(screen.getByTestId("signal")).toHaveTextContent("true:2");
  });

  it("expand-all on a closed group opens the group and expands its files", () => {
    renderGroup({ role: "docs", defaultOpen: false });
    fireEvent.click(screen.getByRole("button", { name: "Expand all files" }));
    expect(screen.getByRole("button", { name: /^Docs/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("signal")).toHaveTextContent("true:1");
  });

  it("starts closed with defaultOpen=false and shows the findings badge with its aria-label", () => {
    renderGroup({ role: "docs", fileCount: 1, findingFileCount: 2, defaultOpen: false });
    expect(screen.getByRole("button", { name: /Docs/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/group files/)).not.toBeInTheDocument();
    expect(screen.getByText("1 file")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "2 files with findings" })).toHaveTextContent("● 2");
  });
});
