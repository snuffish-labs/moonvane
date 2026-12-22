// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAST_SHOWN, launchPick, useLaunchView } from "../../src/renderer/launch-view.js";
import { HOME, NEEDS_YOU } from "../../src/renderer/window/Window.js";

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

  /** Launches on `openAt`, with `first` picked already; `onDraw` runs as each draw reaches the page, before its effects. */
  const launch = (
    openAt: "home" | "last" | "needs-you",
    first: string | null = null,
    onDraw: (draw: number, pick: (id: string) => void) => unknown = () => undefined,
  ) => {
    const read = vi.fn(async () => openAt);
    // Sessions are back before the setting is: the first session shows and is remembered meanwhile.
    return renderHook(() => {
      const [picked, pick] = useState(first);
      useLaunchView({
        sessions,
        unpicked: picked === null,
        pick,
        shownCwd: "/work/a",
        readOpenAt: read,
        onError: vi.fn(),
      });
      const draw = useRef(0);
      useLayoutEffect(() => {
        draw.current += 1;
        onDraw(draw.current, pick);
      });
      return picked;
    });
  };

  it("opens the session shown before quitting, though the first one showed while the setting was read", async () => {
    localStorage.setItem(LAST_SHOWN, "/work/b");
    const { result } = launch("last");
    await waitFor(() => expect(result.current).toBe("2"));
    expect(localStorage.getItem(LAST_SHOWN)).toBe("/work/a");
  });

  it("leaves the window alone once the user has picked something", async () => {
    const { result } = launch("home", "2");
    await act(async () => undefined);
    expect(result.current).toBe("2");
  });

  it("leaves a session picked just as the setting is read, as by a notification's click", async () => {
    // The second draw is the one with the setting.
    const { result } = launch("home", null, (draw, pick) => draw === 2 && pick("2"));
    await act(async () => undefined);
    expect(result.current).toBe("2");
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
