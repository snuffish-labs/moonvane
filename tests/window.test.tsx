// @vitest-environment jsdom
import { EMPTY_USAGE } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionState } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ageOf, folderName, rowStatus, shortPath, statusOf } from "../src/renderer/window/sessions.js";
import { HISTORY, NEEDS_YOU, PULLS, type SessionEntry, Window } from "../src/renderer/window/Window.js";

afterEach(cleanup);

const idle: SessionState = {
  connected: true,
  unreachable: false,
  busy: false,
  stopped: false,
  cards: [],
  inbox: [],
  context: { cwd: "/Users/snuffish/Projects/kladler" },
  usage: EMPTY_USAGE,
  settings: null,
};

const entry = (id: string, name: string): SessionEntry => ({
  id,
  name,
  ring: "idle",
  status: "Idle",
  age: "now",
  path: `~/Projects/${name}`,
});

function win(
  mac: boolean,
  sessions: SessionEntry[],
  onNext = vi.fn(),
  onReview = vi.fn(),
  onNew = vi.fn(),
  onShortcuts = vi.fn(),
  onPalette = vi.fn(),
  onRename = vi.fn(),
  onArchive = vi.fn(),
) {
  const onSelect = vi.fn();
  render(
    <Window
      mac={mac}
      sessions={sessions}
      waiting={2}
      pulls={3}
      review={false}
      onReview={onReview}
      onNext={onNext}
      onNew={onNew}
      onShortcuts={onShortcuts}
      onPalette={onPalette}
      onRename={onRename}
      onArchive={onArchive}
      selected="a"
      meters={null}
      banner={null}
      onSelect={onSelect}
      footer={["Ready", "2 sessions"]}
    >
      <p>stage</p>
    </Window>,
  );
  return onSelect;
}

describe("the window", () => {
  it("lists the sessions with ⌘1–9 and shows the selected one's view", () => {
    win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    const rows = within(screen.getByRole("navigation")).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Needs you2⌘0",
      "New session⌘N",
      "Pull requests3⇧⌘P",
      "kladler⌘1Idle · now~/Projects/kladler",
      "dotfiles⌘2Idle · now~/Projects/dotfiles",
      "History⌘Y",
    ]);
    expect(rows[3]?.getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("stage")).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toBe("Ready2 sessions");
  });

  it("selects a session with ⌘ and its number on a Mac", () => {
    const onSelect = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    expect(onSelect).toHaveBeenCalledWith("b");
    fireEvent.keyDown(window, { key: "2", ctrlKey: true });
    fireEvent.keyDown(window, { key: "3", metaKey: true });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("selects with Ctrl off a Mac", () => {
    const onSelect = win(false, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(onSelect.mock.calls).toEqual([["a"]]);
    expect(within(screen.getByRole("navigation")).getAllByRole("button")[4]?.textContent).toBe(
      "dotfilesCtrl2Idle · now~/Projects/dotfiles",
    );
  });

  it("opens Needs you with ⌘0 and its entry, and asks for the next card with ⌘J", () => {
    const onNext = vi.fn();
    const onSelect = win(true, [entry("a", "kladler")], onNext);
    fireEvent.keyDown(window, { key: "0", metaKey: true });
    fireEvent.click(screen.getByText("Needs you"));
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(onSelect.mock.calls).toEqual([[NEEDS_YOU], [NEEDS_YOU]]);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("opens the palette with ⌘K, or Ctrl+K off a Mac", () => {
    const onPalette = vi.fn();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), onPalette);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(onPalette).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(onPalette).toHaveBeenCalledOnce();
  });

  it("opens History with ⌘Y or its entry", () => {
    const onSelect = win(true, [entry("a", "kladler")]);
    fireEvent.keyDown(window, { key: "y", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^History/ }));
    expect(onSelect.mock.calls).toEqual([[HISTORY], [HISTORY]]);
  });

  it("opens Pull requests with ⇧⌘P or its entry", () => {
    const onSelect = win(true, [entry("a", "kladler")]);
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Pull requests/ }));
    expect(onSelect.mock.calls).toEqual([[PULLS], [PULLS]]);
  });

  it("opens the New session sheet with ⌘N or its entry", () => {
    const onNew = vi.fn();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), onNew);
    fireEvent.keyDown(window, { key: "n", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: /New session/ }));
    expect(onNew).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /New session/ }).textContent).toBe("New sessionCtrlN");
  });

  it("opens the selected session's Review tab with ⇧⌘R or its button, and goes back with Session", () => {
    const onReview = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), onReview);
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: /Review/ }));
    fireEvent.click(screen.getByRole("button", { name: "Session" }));
    expect(onReview.mock.calls).toEqual([[true], [true], [false]]);
    expect(screen.getByRole("button", { name: /Review/ }).textContent).toBe("Review⇧⌘R");
  });

  it("renames the selected session with ⌘R and archives it with ⌘⌫, but ⌘⌫ in a text field stays the field's", () => {
    const onRename = vi.fn();
    const onArchive = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), onRename, onArchive);
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    fireEvent.keyDown(window, { key: "Backspace", metaKey: true });
    const box = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(box, { key: "Backspace", metaKey: true });
    box.remove();
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.setAttribute("role", "dialog");
    fireEvent.keyDown(sheet.appendChild(document.createElement("button")), { key: "Backspace", metaKey: true });
    sheet.remove();
    expect([onRename.mock.calls.length, onArchive.mock.calls.length]).toEqual([1, 1]);
  });

  it("opens the shortcuts sheet with ?, but not while typing or with ⌘", () => {
    const onShortcuts = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), onShortcuts);
    const box = document.body.appendChild(document.createElement("textarea"));
    fireEvent.keyDown(box, { key: "?", shiftKey: true });
    fireEvent.keyDown(window, { key: "?", shiftKey: true, metaKey: true });
    expect(onShortcuts).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(onShortcuts).toHaveBeenCalledOnce();
    box.remove();
  });

  it("selects a session by clicking its row", () => {
    const onSelect = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.click(screen.getByText("dotfiles"));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("leaves room for the traffic lights only on a Mac", () => {
    win(true, []);
    expect(document.querySelector(".kd-titlebar")?.hasAttribute("data-inset")).toBe(true);
    cleanup();
    win(false, []);
    expect(document.querySelector(".kd-titlebar")?.hasAttribute("data-inset")).toBe(false);
  });
});

describe("a session row's status", () => {
  it("puts what needs you before a running turn", () => {
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(statusOf({ ...idle, busy: true, cards: [question] })).toEqual({ ring: "waiting", status: "Question" });
    expect(statusOf({ ...idle, busy: true, inbox: [{}] })).toEqual({ ring: "waiting", status: "Screen" });
    expect(statusOf({ ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
    expect(statusOf({ ...idle, stopped: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf({ ...idle, connected: false })).toEqual({ ring: "idle", status: "Connecting" });
    expect(statusOf({ ...idle, connected: false, unreachable: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf(idle)).toEqual({ ring: "idle", status: "Idle" });
  });

  it("says how long in the largest whole unit", () => {
    expect([59_000, 120_000, 3 * 3_600_000 + 5, 26 * 3_600_000].map(ageOf)).toEqual(["now", "2m", "3h", "1d"]);
  });

  it("names the session by its folder and shortens the home folder to ~", () => {
    expect(folderName("/Users/snuffish/Projects/kladler")).toBe("kladler");
    expect(shortPath("/Users/snuffish/Projects/kladler")).toBe("~/Projects/kladler");
    expect(shortPath("/home/snuffish")).toBe("~");
    expect(shortPath("/srv/app")).toBe("/srv/app");
  });
});

describe("a row from main's process state", () => {
  it("says Starting or Stopped from the process before the session's own state", () => {
    const busy = { ...idle, busy: true };
    expect(rowStatus("starting", busy)).toEqual({ ring: "idle", status: "Starting" });
    expect(rowStatus("stopped", busy)).toEqual({ ring: "idle", status: "Stopped" });
    expect(rowStatus("running", busy)).toEqual({ ring: "working", status: "Working" });
  });
});
