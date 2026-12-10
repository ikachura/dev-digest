import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReviewMessages from "../../../../../../../../../../messages/en/prReview.json";
import { DiffOrderToggle } from "./DiffOrderToggle";

afterEach(cleanup);

function renderToggle(value: "smart" | "original", onChange = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages }}>
      <DiffOrderToggle value={value} onChange={onChange} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("DiffOrderToggle", () => {
  it("marks the current order as pressed and reports a click on the other one", () => {
    const onChange = renderToggle("smart");
    expect(screen.getByRole("group", { name: "File order" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Smart order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(onChange).toHaveBeenCalledWith("original");
  });

  it("reports smart when original is current", () => {
    const onChange = renderToggle("original");
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
    expect(onChange).toHaveBeenCalledWith("smart");
  });
});
