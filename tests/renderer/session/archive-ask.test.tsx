// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { ArchiveAsk } from "../../../src/renderer/session/ArchiveAsk.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

const TESTS = { id: "b1", kind: "shell", description: "Run the tests", startedAt: 5 };
const SERVER = { ...TESTS, id: "b2", description: "Start the dev server", server: true as const };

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

function ask(when: Props["when"], more: Partial<Props> = {}) {
  const on = { onTo: vi.fn(), onGo: vi.fn() };
  const el = (next: Partial<Props>) => (
    <ArchiveAsk
      {...{
        when,
        to: "archive" as const,
        info: its,
        busy: true,
        queued: 0,
        agents: 0,
        failed: false,
        keys: true,
        ...on,
        ...more,
        ...next,
      }}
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
    const { onTo, onGo } = ask("asks");
    const check = () => {
      expect(onGo).toHaveBeenCalledTimes(key === "Enter" ? 1 : 0);
      expect(onTo.mock.calls).toEqual({ Enter: [[]], e: [["later"]], Escape: [[]] }[key]);
    };
    // A key held from before it stood there answers nothing.
    fireEvent.keyDown(window, { key });
    expect(onTo.mock.calls.length + onGo.mock.calls.length).toBe(0);
    press(key);
    check();
    onTo.mockClear();
    onGo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
    check();
  });

  it("waits on while your server can't be reached, since nothing says then how its turn goes", () => {
    const there = { ...its, server: { name: "north" } };
    const { now, onGo } = ask("later", { info: there });
    now({ info: { ...there, server: { name: "north", lostAt: NOW } }, busy: false });
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onGo).not.toHaveBeenCalled();
    now({ info: there, busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onGo).toHaveBeenCalledOnce();
  });

  it.each(NEW_KEYS)("archives later on its changed key alone, %s, which the button shows", (key) => {
    bindKeys({ "session.archiveLater": key });
    const { onTo } = ask("asks");
    const later = screen.getByRole("button", { name: /^Archive when its turn ends/ });
    expect(later.textContent).toBe(`Archive when its turn ends${keyText(key, false)}`);
    press("e");
    expect(onTo).not.toHaveBeenCalled();
    pressKey(key, undefined, { mac: false });
    expect(onTo).toHaveBeenCalledExactlyOnceWith("later");
  });

  it("shows the changed key of Archive while it waits to", () => {
    bindKeys({ "session.archive": "F2" });
    ask("later");
    expect(screen.getByRole("button", { name: /^Archive now/ }).textContent).toBe("Archive nowF2");
  });

  it("offers no later once the turn has ended, and still archives only when you say so", () => {
    const { now, onGo, onTo } = ask("asks");
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(words()).toBe("Claude's turn has ended. Archive it?");
    expect(screen.queryByRole("button", { name: /turn ends/ })).toBeNull();
    press("e");
    expect(onTo).not.toHaveBeenCalled();
    expect(onGo).not.toHaveBeenCalled();
    press("Enter");
    expect(onGo).toHaveBeenCalledOnce();
  });

  it("goes once its turn is over, with the messages that waited", () => {
    const { now, onGo, onTo } = ask("later");
    act(() => void vi.advanceTimersByTime(60_000));
    now({ busy: false, queued: 1 });
    act(() => void vi.advanceTimersByTime(5000));
    now({ busy: true });
    expect(onGo).not.toHaveBeenCalled();
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onGo).toHaveBeenCalledOnce();
    // Should that fail, it isn't tried again after a later turn.
    expect(onTo.mock.calls).toEqual([[]]);
  });

  it("asks while only subagents work, says so, and lets them finish", () => {
    const { now, onGo, onTo } = ask("asks", { busy: false, agents: 1 });
    expect(words()).toBe("A subagent still works on this. 3 files are not committed. Archive it anyway?");
    expect(screen.getByRole("button", { name: /^Stop and archive/ })).toBeTruthy();
    now({ agents: 2, info: { ...its, workLeft: { files: 0, commits: 0 } } });
    expect(words()).toBe("2 subagents still work on this. Archive it anyway?");
    fireEvent.click(screen.getByRole("button", { name: /^Archive when they are done/ }));
    expect(onTo.mock.calls).toEqual([["later"]]);
    now({ when: "later", agents: 2 });
    expect(words()).toMatch(/^Archived when its subagents are done\./);
    expect(onGo).not.toHaveBeenCalled();
  });

  it("asks while only a command it started runs, and waits for its end and what Claude then does", () => {
    const { now, onGo } = ask("asks", { busy: false, info: { ...its, background: [TESTS, SERVER] } });
    expect(words()).toBe("A command it started still runs. 3 files are not committed. Archive it anyway?");
    expect(screen.getByRole("button", { name: /^Archive when it is done/ })).toBeTruthy();
    now({ when: "later", busy: false, info: { ...its, background: [TESTS, SERVER] } });
    expect(words()).toMatch(/^Archived when what it started is done\./);
    now({ when: "later", busy: false, info: { ...its, background: [SERVER] } });
    act(() => void vi.advanceTimersByTime(8000));
    expect(onGo).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(8000));
    expect(onGo).toHaveBeenCalledOnce();
  });

  it("waits for a subagent that works on after the turn, and for what Claude then does with its answer", () => {
    const { now, onGo } = ask("later");
    now({ busy: false, agents: 1 });
    act(() => void vi.advanceTimersByTime(60_000));
    now({ busy: false });
    // Claude's own turn shows only with the first word of its answer.
    act(() => void vi.advanceTimersByTime(8000));
    now({ busy: true });
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onGo).not.toHaveBeenCalled();
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(2000));
    expect(onGo).toHaveBeenCalledOnce();
  });

  it("waits for what Claude does with one that ended while it read another's answer", () => {
    const { now, onGo } = ask("later", { busy: false, agents: 2 });
    now({ agents: 1 });
    now({ busy: true, agents: 1 });
    now({ busy: true, agents: 0 });
    now({ agents: 0 });
    act(() => void vi.advanceTimersByTime(8000));
    expect(onGo).not.toHaveBeenCalled();
  });

  it("goes by how the turn after a subagent ends, not by the question or error before it", () => {
    const { now, onGo, onTo } = ask("later", { busy: false, agents: 1, failed: true });
    now({ agents: 0 });
    act(() => void vi.advanceTimersByTime(8000));
    expect(onTo).not.toHaveBeenCalled();
    now({ agents: 0, busy: true, failed: false });
    now({ agents: 0, failed: false });
    act(() => void vi.advanceTimersByTime(2000));
    expect(onGo).toHaveBeenCalledOnce();
  });

  it("goes once a subagent is done that Claude has nothing to say about", () => {
    const { now, onGo } = ask("later", { busy: false, agents: 1 });
    now({ agents: 0 });
    act(() => void vi.advanceTimersByTime(20_000));
    expect(onGo).toHaveBeenCalledOnce();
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
    const { now, onGo, onTo } = ask("later");
    now({ busy: false });
    act(() => void vi.advanceTimersByTime(300));
    now({ busy: false, ...more });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onGo).not.toHaveBeenCalled();
    expect(onTo.mock.calls).toEqual([[]]);
  });

  it("can still go now, or stay", () => {
    const { onGo, onTo } = ask("later");
    fireEvent.click(screen.getByRole("button", { name: /^Archive now/ }));
    expect(onGo).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Don't archive" }));
    expect(onTo.mock.calls).toEqual([[]]);
  });

  it("asks before it comes home from your server, with its own words and no key for now", () => {
    const { onGo, now } = ask("asks", { to: "home", info: { ...its, server: { name: "north" } } });
    expect(words()).toMatch(/Bring it home anyway\? Claude goes on here\.$/);
    const named = () => screen.getAllByRole("button").map((b) => b.textContent);
    expect(named()).toEqual(["Stop and bring home↵", "Bring home when its turn endsE", "Leave it thereEsc"]);
    now({ when: "later" });
    expect(words()).toMatch(/^Comes home when this turn ends\./);
    expect(named()).toEqual(["Bring home now", "Leave it there"]);
    now({ when: "later", busy: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(onGo).toHaveBeenCalledOnce();
  });

  describe("on in a terminal", () => {
    const to = "terminal" as const;

    it("asks with the same keys, and says what each does", () => {
      const { onTo, onGo, now } = ask("asks", { to });
      expect(words()).toBe(
        "Claude is working on this. Its turn has run for 17 min, and 3 files are not committed. Go on in a terminal anyway?",
      );
      const named = screen.getAllByRole("button").map((b) => b.textContent);
      expect(named).toEqual(["Stop and copy the command↵", "Copy it when its turn endsE", "Stay hereEsc"]);
      press("e");
      expect(onTo.mock.calls).toEqual([["later"]]);
      press("Enter");
      expect(onGo).toHaveBeenCalledOnce();
      now({ busy: false });
      expect(words()).toBe("Claude's turn has ended. Go on in a terminal?");
    });

    it("copies once the turn is over, and in a window without the focus once it has it", () => {
      const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
      const { now, onGo } = ask("later", { to });
      expect(words()).toMatch(/^Goes to a terminal when this turn ends\. .*The command is copied then/);
      now({ busy: false });
      act(() => void vi.advanceTimersByTime(5000));
      expect(onGo).not.toHaveBeenCalled();
      act(() => void window.dispatchEvent(new Event("focus")));
      expect(onGo).toHaveBeenCalledOnce();
      cleanup();
      focus.mockReturnValue(true);
      const here = ask("later", { to });
      here.now({ busy: false });
      act(() => void vi.advanceTimersByTime(5000));
      expect(here.onGo).toHaveBeenCalledOnce();
    });

    it("copies nothing on a later focus once Claude goes on or you stay", () => {
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      const { now, onGo } = ask("later", { to });
      now({ busy: false });
      act(() => void vi.advanceTimersByTime(5000));
      now({ busy: true });
      act(() => void window.dispatchEvent(new Event("focus")));
      expect(onGo).not.toHaveBeenCalled();
    });
  });
});
