// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { ArchiveAsk } from "../../../src/renderer/session/ArchiveAsk.js";

const NOW = new Date(2026, 11, 26, 9, 0).getTime();
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  // jsdom has no layout.
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Props = Parameters<typeof ArchiveAsk>[0];
const its: SessionInfo = {
  ...{ id: "1", cwd: "/work/shop-web", state: "running", startedAt: 1, activeAt: NOW - 17 * 60_000 },
  workLeft: { files: 3, commits: 0 },
};

function ask(what: Props["what"], more: Partial<Props> = {}) {
  const on = { onTo: vi.fn(), onArchive: vi.fn() };
  const el = (next: Partial<Props>) => (
    <ArchiveAsk
      {...{ what, info: its, busy: true, queued: 0, agents: false, failed: false, keys: true, ...on, ...more, ...next }}
    />
  );
  const { rerender } = render(el({}));
  return { ...on, now: (next: Partial<Props>) => rerender(el(next)) };
}
const words = () => document.querySelector(".kd-archive-ask p")?.textContent;
/** Once you can have read it. */
const press = (key: string, target: Element | Window = document.activeElement ?? window) => {
  act(() => void vi.advanceTimersByTime(600));
  fireEvent.keyDown(target, { key });
};

describe("archiving a session at work", () => {
  it("asks first: how long the turn has run, and what is not committed", () => {
    const { now } = ask("asks");
    expect(words()).toBe(
      "Claude is working on this. Its turn has run for 17 min, and 3 files are not committed. Archive it anyway?",
    );
    now({ info: { ...its, workLeft: { files: 0, commits: 2 } }, queued: 2 });
    expect(words()).toBe(
      "Claude is working on this. Its turn has run for 17 min. 2 messages that wait for it would be dropped. Archive it anyway?",
    );
  });

  it.each([
    ["Enter", "Stop and archive"],
    ["e", "Archive when its turn ends"],
    ["Escape", "Keep it"],
  ])("answers on %s as on its button, %s", (key, name) => {
    const { onTo, onArchive } = ask("asks");
    const check = () => {
      expect(onArchive).toHaveBeenCalledTimes(key === "Enter" ? 1 : 0);
      expect(onTo.mock.calls).toEqual({ Enter: [[]], e: [["later"]], Escape: [[]] }[key]);
    };
    // A key held from before it stood there answers nothing.
    fireEvent.keyDown(window, { key });
    expect(onTo.mock.calls.length + onArchive.mock.calls.length).toBe(0);
    press(key);
    check();
    onTo.mockClear();
    onArchive.mockClear();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
    check();
  });

  it("offers no later once the turn has ended, and still archives only when you say so", () => {
    const { now, onArchive, onTo } = ask("asks");
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(words()).toBe("Claude's turn has ended. Archive it?");
    expect(screen.queryByRole("button", { name: /turn ends/ })).toBeNull();
    press("e");
    expect(onTo).not.toHaveBeenCalled();
    expect(onArchive).not.toHaveBeenCalled();
    press("Enter");
    expect(onArchive).toHaveBeenCalledOnce();
  });

  it("goes once its turn is over, with the messages that waited", () => {
    const { now, onArchive, onTo } = ask("later");
    act(() => void vi.advanceTimersByTime(60_000));
    now({ busy: false, queued: 1 });
    act(() => void vi.advanceTimersByTime(5000));
    now({ busy: true });
    expect(onArchive).not.toHaveBeenCalled();
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onArchive).toHaveBeenCalledOnce();
    // Should that fail, it isn't tried again after a later turn.
    expect(onTo.mock.calls).toEqual([[]]);
  });

  it("waits for a subagent that works on after the turn", () => {
    const { now, onArchive } = ask("later");
    now({ busy: false, agents: true });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onArchive).not.toHaveBeenCalled();
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onArchive).toHaveBeenCalledOnce();
  });

  it("leaves the focus where you write", () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.focus();
    ask("asks");
    expect(document.activeElement).toBe(box);
    press("e");
    box.remove();
    cleanup();
    ask("asks");
    expect(document.activeElement?.className).toBe("kd-archive-ask");
  });

  it.each<[string, Partial<Props>]>([
    ["asks you something", { info: { ...its, asked: { question: "Both?", at: NOW } } }],
    ["ends with an error", { failed: true }],
    ["ends with its process, whatever waits", { info: { ...its, state: "stopped", stoppedAt: NOW }, queued: 1 }],
  ])("stays open when the turn %s, which main says a moment later", (_, more) => {
    const { now, onArchive, onTo } = ask("later");
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(300));
    now({ busy: false, ...more });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onArchive).not.toHaveBeenCalled();
    expect(onTo.mock.calls).toEqual([[]]);
  });

  it("can still go now, or stay", () => {
    const { onArchive, onTo } = ask("later");
    fireEvent.click(screen.getByRole("button", { name: /^Archive now/ }));
    expect(onArchive).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Don't archive" }));
    expect(onTo.mock.calls).toEqual([[]]);
  });
});
