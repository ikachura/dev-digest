/* PeriodControl + MetricsView over the real hooks and a mocked API: the states of a
   statistics view and the custom range (SPEC-06 AC-3 to AC-5, AC-35 to AC-37, AC-43). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import agentMetrics from "../../../messages/en/agentMetrics.json";
import { useAgentPerformance } from "@/lib/hooks/agent-performance";
import { usePeriod } from "@/lib/hooks/usePeriod";
import { MetricsView, PeriodControl } from ".";

const nav = vi.hoisted(() => {
  const state = { query: "", listeners: new Set<() => void>() };
  const replace = vi.fn((url: string) => {
    state.query = url.split("?")[1] ?? "";
    state.listeners.forEach((l) => l());
  });
  return { state, replace };
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/view",
    useRouter: () => ({ replace: nav.replace }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (l) => (nav.state.listeners.add(l), () => void nav.state.listeners.delete(l)),
          () => nav.state.query,
        ),
      ),
  };
});

const PERIOD = {
  start: new Date(2026, 10, 26, 14, 30).toISOString(),
  end: new Date(2026, 11, 26, 14, 30).toISOString(),
};
const answer = (runs: number) => new Response(JSON.stringify({ period: PERIOD, summary: { runs } }));
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 26, 14, 30) });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  nav.replace.mockClear();
  nav.state.query = "tab=stats";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function View() {
  const { choice, setChoice } = usePeriod();
  const query = useAgentPerformance(choice);
  return (
    <>
      <PeriodControl choice={choice} onChange={setChoice} period={query.data?.period} />
      <main>
        <MetricsView query={query}>{(data) => <p>{data.summary.runs} runs</p>}</MetricsView>
      </main>
    </>
  );
}

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const ui = (shown: boolean) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agentMetrics }}>
        {shown && <View />}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(ui(true));
  return { close: () => rerender(ui(false)), reopen: () => rerender(ui(true)) };
}

const main = () => screen.getByRole("main");
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("states of a statistics view", () => {
  it("placeholders without a number, then the data; another period never shows the old numbers", async () => {
    let finish!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    open();
    expect(screen.getByRole("status")).toHaveTextContent("Loading the statistics…");
    expect(main().textContent).not.toMatch(/\d/);
    expect(screen.queryByText(/^Shown:/)).not.toBeInTheDocument();
    finish(answer(7));
    expect(await screen.findByText("7 runs")).toBeInTheDocument();
    expect(screen.getByText(/^Shown: Nov 26, 2026, .* – Dec 26, 2026, /)).toBeInTheDocument();

    click("1 day");
    expect(nav.state.query).toBe("tab=stats&period=1d"); // other parameters stay
    expect(screen.getByRole("button", { name: "1 day" })).toHaveAttribute("aria-pressed", "true");
    expect(main().textContent).not.toMatch(/\d/);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    finish(answer(1));
    expect(await screen.findByText("1 runs")).toBeInTheDocument();
  });

  it("a failed first load shows only the error with Retry", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("The statistics could not be loaded");
    expect(main().textContent).not.toMatch(/\d/);
    expect(main().children).toHaveLength(1);
    fetchMock.mockImplementation(async () => answer(7));
    click("Retry");
    expect(await screen.findByText("7 runs")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opening again reads again; when that fails the data stays, with a notice", async () => {
    fetchMock.mockImplementation(async () => answer(7));
    const { close, reopen } = open();
    await screen.findByText("7 runs");
    close();
    fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));
    reopen();
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(screen.getByText("7 runs")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("custom range", () => {
  it("shows the reason of every invalid draft and loads nothing until a valid one is applied", async () => {
    fetchMock.mockImplementation(async () => answer(7));
    open();
    const shown = (await screen.findByText(/^Shown:/)).textContent;
    click("Custom");
    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    expect([from, to].map((x) => (x as HTMLInputElement).value)).toEqual(["2026-11-26", "2026-12-26"]);

    const draft = (a: string, b: string) => {
      fireEvent.change(from, { target: { value: a } });
      fireEvent.change(to, { target: { value: b } });
    };
    const REASONS = [
      ["", "2026-12-26", "Choose both dates."],
      ["2026-12-26", "2026-12-25", "The start day must not be after the end day."],
      ["2026-12-01", "2026-12-27", "The end day must not be after today."],
      ["2025-12-25", "2026-12-26", "The range must not be longer than 366 days."],
    ] as const;
    for (const [a, b, reason] of REASONS) {
      draft(a, b);
      expect(from).toHaveAccessibleDescription(reason);
      expect(to).toHaveAccessibleDescription(reason);
      click("Apply");
      fireEvent.submit(from.closest("form")!); // Enter in a date field
    }
    expect(nav.replace).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("7 runs")).toBeInTheDocument();
    expect(screen.getByText(/^Shown:/).textContent).toBe(shown);

    draft("2026-12-01", "2026-12-26");
    expect(from).not.toHaveAccessibleDescription();
    expect(fetchMock).toHaveBeenCalledTimes(1); // still a draft
    click("Apply");
    expect(nav.state.query).toBe("tab=stats&period=custom&from=2026-12-01&to=2026-12-26");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const sent = new URL(fetchMock.mock.calls[1]![0]).searchParams;
    expect(sent.get("from")).toBe(new Date(2026, 11, 1).toISOString());
    expect(sent.get("to")).toBe(new Date(2026, 11, 27).toISOString());
  });

  it("an address with a range that is not allowed loads 30 days", async () => {
    nav.state.query = "period=custom&from=2026-12-10&to=2026-12-09";
    fetchMock.mockImplementation(async () => answer(7));
    open();
    await screen.findByText("7 runs");
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/agents\/performance\?period=30d$/);
    expect(screen.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
  });
});
