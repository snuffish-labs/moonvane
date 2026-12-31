// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { starts } from "../../../src/renderer/example/starts/sidebar.js";
import type { MoonVaneBridge } from "../../../src/shared/ipc.js";
import type { Workspace } from "../../../src/shared/workspaces.js";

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

  it("keeps a workspace in the group you put it in when you then pin it, and lets it out with the group", async () => {
    const start = starts["three sessions"]?.();
    if (!start) throw new Error("no such start");
    installBridge(start.data);
    start.answers?.(window.moonvane);
    let rows: Workspace[] = [];
    window.moonvane.workspaces.on(
      (now) => {
        rows = now;
      },
      () => undefined,
    );
    const session = rows[0]?.focus ?? "";
    const id = await window.moonvane.groups.make("Later", session);
    await window.moonvane.workspaces.pin(session, true);
    expect(rows[0]).toMatchObject({ focus: session, group: id, pinned: 1 });
    await window.moonvane.workspaces.activate(session);
    expect(rows[0]).toMatchObject({ focus: session, group: id, pinned: 1 });
    await window.moonvane.groups.remove(id);
    expect(rows[0]).not.toHaveProperty("group");
    expect(rows[0]).toHaveProperty("pinned");
  });
});
