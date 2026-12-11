import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReviewMessages from "../../../../../../../../../../messages/en/prReview.json";
import { AllFilesToggle } from "./AllFilesToggle";

afterEach(cleanup);

function renderToggle(nextOpen: boolean, onToggle = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages }}>
      <AllFilesToggle nextOpen={nextOpen} onToggle={onToggle} />
    </NextIntlClientProvider>,
  );
  return onToggle;
}

describe("AllFilesToggle", () => {
  it("is labelled by the next action and calls onToggle on click", () => {
    const onToggle = renderToggle(false);
    fireEvent.click(screen.getByRole("button", { name: "Collapse all files" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    cleanup();
    renderToggle(true);
    expect(screen.getByRole("button", { name: "Expand all files" })).toBeInTheDocument();
  });
});
