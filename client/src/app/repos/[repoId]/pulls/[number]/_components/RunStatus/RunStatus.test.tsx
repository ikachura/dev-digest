import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";

const runState = vi.hoisted(() => ({ running: false }));

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: runState.running }),
}));

import { RunStatus } from "./RunStatus";

afterEach(() => {
  cleanup();
  runState.running = false;
});

function withIntl(ui: React.ReactElement) {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("RunStatus", () => {
  it("renders nothing when there are no run ids", () => {
    const { container } = render(withIntl(<RunStatus runIds={[]} />));
    expect(container.firstChild).toBeNull();
  });

  it("calls onDone exactly once on running → false, even across re-renders with a new onDone", () => {
    const first = vi.fn();
    runState.running = true;
    const { rerender } = render(withIntl(<RunStatus runIds={["r1"]} onDone={first} />));
    expect(first).not.toHaveBeenCalled();

    runState.running = false;
    rerender(withIntl(<RunStatus runIds={["r1"]} onDone={() => first()} />));
    expect(first).toHaveBeenCalledTimes(1);

    // Parent re-renders with fresh inline callbacks after the run finished.
    const later = vi.fn();
    rerender(withIntl(<RunStatus runIds={["r1"]} onDone={later} />));
    rerender(withIntl(<RunStatus runIds={["r1"]} onDone={() => later()} />));
    expect(first).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
  });

  it("never calls onDone if the run was never seen running", () => {
    const onDone = vi.fn();
    const { rerender } = render(withIntl(<RunStatus runIds={["r1"]} onDone={onDone} />));
    rerender(withIntl(<RunStatus runIds={["r1"]} onDone={() => onDone()} />));
    expect(onDone).not.toHaveBeenCalled();
  });
});
