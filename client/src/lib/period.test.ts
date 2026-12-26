import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  checkRange,
  daysOfPeriod,
  formatPeriod,
  periodQuery,
  periodSearch,
  readPeriod,
  type PeriodChoice,
} from "./period";

// The zone is set here, so the days of 23 and 25 hours are tested on any machine.
beforeAll(() => void vi.stubEnv("TZ", "Europe/Berlin"));
afterAll(() => void vi.unstubAllEnvs());

const now = () => new Date(2026, 11, 26, 14, 30);
const read = (search: string) => readPeriod(new URLSearchParams(search), now());
const hours = (from: string, to: string) => {
  const q = new URLSearchParams(periodQuery({ kind: "custom", from, to }));
  return (Date.parse(q.get("to")!) - Date.parse(q.get("from")!)) / 3_600_000;
};

describe("period", () => {
  it("runs in the stubbed time zone", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Europe/Berlin");
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120);
  });

  it.each([
    ["no period", ""],
    ["unknown", "period=7d"],
    ["no dates", "period=custom"],
    ["reversed", "period=custom&from=2026-12-10&to=2026-12-09"],
    ["future", "period=custom&from=2026-12-10&to=2026-12-27"],
    ["367 days", "period=custom&from=2025-12-25&to=2026-12-26"],
    ["not a real day", "period=custom&from=2026-02-30&to=2026-03-05"],
  ])("AC-4: an address with %s gives 30 days", (_name, search) => {
    expect(read(search)).toEqual({ kind: "30d" });
  });

  it("AC-5: names the reason; 366 days up to today pass", () => {
    expect(checkRange("", "2026-12-26", now())).toBe("empty");
    expect(checkRange("2026-12-26", "2026-12-25", now())).toBe("order");
    expect(checkRange("2026-12-01", "2026-12-27", now())).toBe("future");
    expect(checkRange("2025-12-25", "2026-12-26", now())).toBe("too_long");
    expect(checkRange("2025-12-26", "2026-12-26", now())).toBeNull();
    expect(checkRange("2026-12-26", "2026-12-26", now())).toBeNull();
  });

  it("choice → address → choice is the same", () => {
    const choices: PeriodChoice[] = [
      { kind: "1d" },
      { kind: "30d" },
      { kind: "custom", from: "2026-11-01", to: "2026-12-26" },
    ];
    for (const choice of choices) expect(read(periodSearch(choice))).toEqual(choice);
  });

  it("asks the API for whole local days, also when the clock changes", () => {
    expect(periodQuery({ kind: "1d" })).toBe("period=1d");
    const query = new URLSearchParams(periodQuery({ kind: "custom", from: "2026-12-01", to: "2026-12-02" }));
    expect(Object.fromEntries(query)).toEqual({ from: "2026-11-30T23:00:00.000Z", to: "2026-12-02T23:00:00.000Z" });
    expect(hours("2026-03-29", "2026-03-29")).toBe(23);
    expect(hours("2026-10-25", "2026-10-25")).toBe(25);
  });

  it("AC-3: shows an end at midnight as 23:59 of the day before, in the browser's zone", () => {
    const whole = { start: "2026-11-30T23:00:00.000Z", end: "2026-12-02T23:00:00.000Z" };
    const text = (p: typeof whole) => formatPeriod(p).replace(/\s/g, " "); // ICU uses a narrow space before PM
    expect(text(whole)).toBe("Dec 1, 2026, 12:00 AM – Dec 2, 2026, 11:59 PM");
    expect(daysOfPeriod(whole)).toEqual({ from: "2026-12-01", to: "2026-12-02" });
    expect(text({ start: "2026-12-25T13:30:00Z", end: "2026-12-26T13:30:00Z" })).toBe(
      "Dec 25, 2026, 2:30 PM – Dec 26, 2026, 2:30 PM",
    );
  });
});
