import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useOrderedIds } from "./useOrderedIds";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const setup = () => {
  const onSave = vi.fn();
  const hook = renderHook(() =>
    useOrderedIds({
      savedIds: SAVED,
      onSave,
      movedMessage: ({ id, position, total }) => `${id} ${position}/${total}`,
      debounceMs: 300,
    }),
  );
  return { onSave, ...hook };
};
const SAVED = ["a", "b", "c"];

describe("useOrderedIds", () => {
  it("saves quick moves once with the final order; a toggle in between includes the pending move", () => {
    const { result, onSave } = setup();
    act(() => result.current.move("a", 1));
    act(() => result.current.move("a", 1));
    expect(result.current.ids).toEqual(["b", "c", "a"]);
    expect(result.current.announcement).toBe("a 3/3");
    act(() => result.current.move("a", 1)); // already last
    expect(onSave).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(300));
    expect(onSave.mock.calls).toEqual([[["b", "c", "a"]]]);

    act(() => result.current.move("c", -1));
    act(() => result.current.toggle("d", true));
    expect(onSave).toHaveBeenLastCalledWith(["a", "c", "b", "d"]);
    act(() => void vi.advanceTimersByTime(300));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("flushes a pending move on unmount", () => {
    const { result, onSave, unmount } = setup();
    act(() => result.current.move("c", -1));
    unmount();
    expect(onSave.mock.calls).toEqual([[["a", "c", "b"]]]);
    vi.advanceTimersByTime(300);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("a cancelled drag restores the order and saves nothing", () => {
    const { result, onSave } = setup();
    act(() => result.current.drag.start("c"));
    act(() => result.current.drag.over("a"));
    expect(result.current.ids).toEqual(["c", "a", "b"]);
    act(() => result.current.drag.end(true));
    expect(result.current.ids).toEqual(SAVED);
    vi.advanceTimersByTime(300);
    expect(onSave).not.toHaveBeenCalled();
  });
});
