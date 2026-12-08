import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../messages/en/common.json";
import ErrorBoundaryPage from "../../error";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderError(error: Error & { digest?: string }, reset = vi.fn()) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(
    <NextIntlClientProvider locale="en" messages={{ common: messages }}>
      <ErrorBoundaryPage error={error} reset={reset} />
    </NextIntlClientProvider>,
  );
  return reset;
}

describe("app/error.tsx", () => {
  it("shows the translated error and calls reset when 'Try again' is clicked", () => {
    const reset = renderError(new Error("boom"));
    expect(screen.getByRole("alert")).toHaveTextContent(messages.errorBoundary.title);
    fireEvent.click(screen.getByRole("button", { name: messages.errorBoundary.retry }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("shows the error digest when Next provides one", () => {
    renderError(Object.assign(new Error("boom"), { digest: "abc123" }));
    expect(screen.getByText("Error reference: abc123")).toBeInTheDocument();
  });
});
