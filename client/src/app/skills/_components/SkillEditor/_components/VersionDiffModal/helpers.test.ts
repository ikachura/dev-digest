import { describe, it, expect } from "vitest";
import { metaChanges } from "./helpers";

describe("metaChanges", () => {
  it("lists changed name / description / type; skips fields missing on a side", () => {
    expect(
      metaChanges(
        { name: "a", description: "d", type: "custom" },
        { name: "b", description: "d", type: null },
      ),
    ).toEqual([{ field: "name", before: "a", after: "b" }]);
  });
});
