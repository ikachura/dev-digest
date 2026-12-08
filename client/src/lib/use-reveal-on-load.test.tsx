import React from "react";
import { describe, expect, it, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { REVEAL_FLASH_CLASS, revealInList, useRevealOnLoad } from "./use-reveal-on-load";

afterEach(cleanup);

const rect = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;

describe("revealInList", () => {
  it("scrolls an item to the top of its list (minus a small gap) and flashes it", () => {
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    const item = document.createElement("div");
    box.appendChild(item);
    document.body.appendChild(box);
    Object.defineProperty(box, "scrollHeight", { value: 1000 });
    Object.defineProperty(box, "clientHeight", { value: 200 });
    box.getBoundingClientRect = () => rect(0, 200);
    item.getBoundingClientRect = () => rect(600, 100);

    revealInList(item);
    expect(box.scrollTop).toBe(592); // 600 below the list top, minus the 8px gap
    expect(item.classList.contains(REVEAL_FLASH_CLASS)).toBe(true);
    box.remove();
  });
});

function List({ id, items = ["a", "b"], enabled }: { id: string | null; items?: string[]; enabled?: boolean }) {
  useRevealOnLoad(id, items.join(), enabled);
  return (
    <div>
      {items.map((x) => (
        <div key={x} data-reveal-id={x}>
          {x}
        </div>
      ))}
    </div>
  );
}
const flashed = (c: HTMLElement, id: string) =>
  c.querySelector(`[data-reveal-id="${id}"]`)!.classList.contains(REVEAL_FLASH_CLASS);

describe("useRevealOnLoad", () => {
  it("flashes the selected item once on mount, not on later selections", async () => {
    const { container, rerender } = render(<List id="a" />);
    await waitFor(() => expect(flashed(container, "a")).toBe(true));
    rerender(<List id="b" />);
    await new Promise((r) => requestAnimationFrame(r));
    expect(flashed(container, "b")).toBe(false);
  });

  it("finds an item that only arrives with a later version of the list", async () => {
    const { container, rerender } = render(<List id="new" items={["a"]} />);
    rerender(<List id="new" items={["a", "new"]} />);
    await waitFor(() => expect(flashed(container, "new")).toBe(true));
  });

  it("does not flash a later click when the page opened with nothing selected", async () => {
    const { container, rerender } = render(<List id={null} />);
    await new Promise((r) => requestAnimationFrame(r));
    rerender(<List id="a" />);
    await new Promise((r) => requestAnimationFrame(r));
    expect(flashed(container, "a")).toBe(false);
  });

  it("does not flash a later click when the opened id is not in the list", async () => {
    const { container, rerender } = render(<List id="deleted" />);
    await new Promise((r) => requestAnimationFrame(r));
    rerender(<List id="b" />);
    await new Promise((r) => requestAnimationFrame(r));
    expect(flashed(container, "b")).toBe(false);
  });

  it("does nothing when disabled", async () => {
    const { container } = render(<List id="a" enabled={false} />);
    await new Promise((r) => requestAnimationFrame(r));
    expect(flashed(container, "a")).toBe(false);
  });
});
