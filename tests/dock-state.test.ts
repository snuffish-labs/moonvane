import { describe, expect, it } from "vitest";
import { dockState } from "../src/dock-state.js";

describe("the Dock icon's state", () => {
  it("shows the most urgent across sessions: waiting, then done unseen, then working", () => {
    expect(dockState(0, false, 0)).toBe("idle");
    expect(dockState(0, false, 2)).toBe("working");
    expect(dockState(0, true, 2)).toBe("done");
    expect(dockState(1, true, 2)).toBe("waiting");
  });
});
