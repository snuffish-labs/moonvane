// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAST_SHOWN, launchPick, useLaunchView } from "../../src/renderer/launch-view.js";
import { START, type To, useRoute } from "../../src/renderer/window/route.js";

const sessions = [
  { id: "1", cwd: "/work/a" },
  { id: "2", cwd: "/work/b" },
];

describe("Open at launch", () => {
  it("opens on home or Needs you whatever sessions come back", () => {
    expect(launchPick("home", sessions, "/work/b")).toEqual({ view: "home" });
    expect(launchPick("needs-you", sessions, "/work/b")).toEqual({ view: "needs-you" });
  });

  it("opens on the session shown last, found by its folder, else the first", () => {
    expect(launchPick("last", sessions, "/work/b")).toEqual({ view: "session", id: "2" });
    expect(launchPick("last", sessions, "/work/gone")).toEqual({ view: "session", id: "1" });
    expect(launchPick("last", sessions, null)).toEqual({ view: "session", id: "1" });
  });

  it("waits while Last session has nothing to show", () => {
    expect(launchPick("last", [], "/work/b")).toBeNull();
  });
});

const needsYou = async () => "needs-you" as const;

describe("the window at launch", () => {
  afterEach(() => localStorage.clear());

  const second: To = { view: "session", id: "2" };
  /** Launches on `openAt`; `onDraw` runs as each draw reaches the page, before its effects. */
  const launch = (
    openAt: "home" | "last" | "needs-you",
    onDraw: (draw: number, go: (to: To) => void) => unknown = () => undefined,
  ) => {
    const read = vi.fn(async () => openAt);
    // Sessions are back before the setting is: the first session shows and is remembered meanwhile.
    return renderHook(() => {
      const { route, go } = useRoute();
      useLaunchView({
        sessions,
        route,
        go,
        shownCwd: "/work/a",
        readOpenAt: read,
        onError: vi.fn(),
      });
      const draw = useRef(0);
      useLayoutEffect(() => {
        draw.current += 1;
        onDraw(draw.current, go);
      });
      return route.view === "session" ? route.session.id : route.view;
    });
  };

  it("opens the session shown before quitting, though the first one showed while the setting was read", async () => {
    localStorage.setItem(LAST_SHOWN, "/work/b");
    const { result } = launch("last");
    await waitFor(() => expect(result.current).toBe("2"));
    expect(localStorage.getItem(LAST_SHOWN)).toBe("/work/a");
  });

  it("leaves the window alone once the user has picked something", async () => {
    const { result } = launch("home", (draw, go) => draw === 1 && go(second));
    await act(async () => undefined);
    expect(result.current).toBe("2");
  });

  it("leaves a session picked just as the setting is read, as by a notification's click", async () => {
    // The second draw is the one with the setting.
    const { result } = launch("home", (draw, go) => draw === 2 && go(second));
    await act(async () => undefined);
    expect(result.current).toBe("2");
  });

  it("stays in Settings opened while the window loads, with the picked view behind it", async () => {
    const { result } = renderHook(() => {
      const { route, go, settings } = useRoute();
      useLaunchView({ sessions, route, go, shownCwd: null, readOpenAt: needsYou, onError: vi.fn() });
      return { view: route.view, go, back: settings.back };
    });
    act(() => result.current.go({ view: "settings" }));
    await act(async () => undefined);
    expect(result.current.view).toBe("settings");
    act(() => result.current.back());
    expect(result.current.view).toBe("needs-you");
  });

  it("shows why it couldn't read the setting", async () => {
    const onError = vi.fn();
    renderHook(() =>
      useLaunchView({
        sessions,
        route: START,
        go: vi.fn(),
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
