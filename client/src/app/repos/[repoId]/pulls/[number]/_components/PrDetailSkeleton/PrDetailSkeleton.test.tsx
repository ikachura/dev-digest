import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/common.json";
import { PrDetailSkeleton } from "./PrDetailSkeleton";

afterEach(cleanup);

describe("PrDetailSkeleton", () => {
  it("renders a busy status region labelled for assistive tech", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ common: messages }}>
        <PrDetailSkeleton />
      </NextIntlClientProvider>,
    );
    const region = screen.getByRole("status", { name: messages.states.loading });
    expect(region).toHaveAttribute("aria-busy", "true");
  });
});
