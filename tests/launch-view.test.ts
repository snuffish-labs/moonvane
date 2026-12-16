import { describe, expect, it } from "vitest";
import { HOME, launchPick } from "../src/renderer/launch-view.js";
import { NEEDS_YOU } from "../src/renderer/window/Window.js";

const sessions = [
  { id: "1", cwd: "/work/a" },
  { id: "2", cwd: "/work/b" },
];

describe("Open at launch", () => {
  it("opens on home or Needs you whatever sessions come back", () => {
    expect(launchPick("home", sessions, "/work/b")).toBe(HOME);
    expect(launchPick("needs-you", sessions, "/work/b")).toBe(NEEDS_YOU);
  });

  it("opens on the session shown last, found by its folder, else the first", () => {
    expect(launchPick("last", sessions, "/work/b")).toBe("2");
    expect(launchPick("last", sessions, "/work/gone")).toBe("1");
    expect(launchPick("last", sessions, null)).toBe("1");
  });

  it("waits while Last session has nothing to show", () => {
    expect(launchPick("last", [], "/work/b")).toBeNull();
  });
});
