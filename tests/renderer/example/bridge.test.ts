// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import type { MoonVaneBridge } from "../../../src/shared/ipc.js";

const nothing: BridgeData = { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };

afterEach(() => void Reflect.deleteProperty(window, "moonvane"));

describe("the example bridge", () => {
  it("goes into a page without a bridge", () => {
    installBridge(nothing);
    expect(window.moonvane.pathOf(new File([], "a"))).toBe("");
  });

  it("isn't put in a page that has the real one, which stays as it is", () => {
    const real = {} as MoonVaneBridge;
    window.moonvane = real;
    expect(() => installBridge(nothing)).toThrow("already has a bridge");
    expect(window.moonvane).toBe(real);
  });
});
