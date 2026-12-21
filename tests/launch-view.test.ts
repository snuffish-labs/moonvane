// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAST_SHOWN, launchPick, useLaunchView } from "../src/renderer/launch-view.js";
import { HOME, NEEDS_YOU } from "../src/renderer/window/Window.js";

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

describe("the window at launch", () => {
  afterEach(() => localStorage.clear());

  const launch = (openAt: "home" | "last" | "needs-you", unpicked = true) => {
    const pick = vi.fn();
    const onError = vi.fn();
    // Sessions are back before the setting is: the first session shows and is remembered meanwhile.
    renderHook(() =>
      useLaunchView({
        sessions,
        unpicked,
        pick,
        shownCwd: "/work/a",
        readOpenAt: async () => openAt,
        onError,
      }),
    );
    return { pick, onError };
  };

  it("opens the session shown before quitting, though the first one showed while the setting was read", async () => {
    localStorage.setItem(LAST_SHOWN, "/work/b");
    const { pick } = launch("last");
    await waitFor(() => expect(pick).toHaveBeenCalledWith("2"));
    expect(localStorage.getItem(LAST_SHOWN)).toBe("/work/a");
  });

  it("leaves the window alone once the user has picked something", async () => {
    const { pick } = launch("home", false);
    await new Promise((r) => setTimeout(r, 0));
    expect(pick).not.toHaveBeenCalled();
  });

  it("shows why it couldn't read the setting", async () => {
    const onError = vi.fn();
    renderHook(() =>
      useLaunchView({
        sessions,
        unpicked: true,
        pick: vi.fn(),
        shownCwd: null,
        readOpenAt: () => Promise.reject(new Error("launch:open-at is only for MoonVane's page")),
        onError,
      }),
    );
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith("Couldn't read Open at launch: launch:open-at is only for MoonVane's page"),
    );
  });
});
