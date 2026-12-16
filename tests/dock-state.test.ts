import { describe, expect, it } from "vitest";
import { dockIconFile, dockState } from "../src/dock-state.js";

describe("the Dock icon's state", () => {
  it("shows the most urgent across sessions: waiting, then done unseen, then working", () => {
    expect(dockState(0, false, 0)).toBe("idle");
    expect(dockState(0, false, 2)).toBe("working");
    expect(dockState(0, true, 2)).toBe("done");
    expect(dockState(1, true, 2)).toBe("waiting");
  });

  it("draws the state in the look Settings picks, Auto following whether the app shows dark", () => {
    expect(dockIconFile("working", "auto", true)).toBe("dock-working.png");
    expect(dockIconFile("working", "auto", false)).toBe("dock-working-latte.png");
    expect(dockIconFile("done", "latte", true)).toBe("dock-done-latte.png");
    expect(dockIconFile("idle", "mocha", false)).toBe("dock-idle.png");
  });
});
