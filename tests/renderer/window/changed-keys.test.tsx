// @vitest-environment jsdom
// The window's shortcuts, each changed to another key (decision 1997): the new key acts and the old one no more.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_SUBAGENTS } from "../../../src/renderer/chat/open-subagents.js";
import { TOGGLE_ZEN } from "../../../src/renderer/review/toggle-zen.js";
import { onSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { useSessionDrag } from "../../../src/renderer/window/drag.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import { oneRowEach } from "../../../src/renderer/window/sessions.js";
import { type SessionEntry, Window } from "../../../src/renderer/window/Window.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import { DEFAULT_SETTINGS, vimOf } from "../../../src/shared/settings.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { groupsWith } from "../../helpers/groups.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { onSession } from "../../helpers/routes.js";
import { rowActions } from "../../helpers/row-actions.js";

/** What the window was asked to do, by the listener's name, with what it was given when that says which. */
const heard: string[] = [];
const hears = (name: string) => (what?: unknown) =>
  void heard.push(typeof what === "object" && what && "view" in what ? `${name} ${what.view}` : name);

const row = (id: string, name = id): SessionEntry => ({
  ...{ id, name, ring: "idle", status: "Idle", age: "now", path: "~/kladler" },
});
const session: SessionEntry = {
  ...row("a", "kladler"),
  since: { added: 4, removed: 2, turns: 1, at: 0 },
};

const NO_GROUPS = groupsWith();

function Shown() {
  const rows = oneRowEach([row("above"), session, row("below")]);
  const [drag, order] = [
    useSessionDrag(vi.fn()),
    useRowOrder(
      rows,
      { on: false, row: null },
      vi.fn(async () => true),
      null,
      NO_GROUPS,
    ),
  ];
  return (
    <Window
      {...{
        mac: true,
        rows,
        order,
        groups: NO_GROUPS,
        drag,
        zen: false,
        waiting: 0,
        pulls: 0,
        work: 0,
        workStatus: "",
        tourCrumb: "",
      }}
      {...{
        pullsCrumb: null,
        workCrumb: null,
        pullsStatus: null,
        notice: null,
        meters: null,
        setup: null,
        scheduled: null,
        newerBuild: null,
      }}
      {...{ banner: null, messages: [], route: onSession("a"), behind: onSession("a") }}
      vim={{ ...vimOf(DEFAULT_SETTINGS), leaderPause: 0 }}
      go={hears("go")}
      onNext={hears("next")}
      onWay={() => false}
      ways={{ back: false, forward: false }}
      onSideButton={() => () => undefined}
      onNew={hears("new")}
      onLibrary={hears("library")}
      onPalette={hears("palette")}
      onTheme={hears("theme")}
      onSettings={hears("settings")}
      onTour={hears("tour")}
      onSetup={hears("setup")}
      clear={{ count: () => 0, open: () => undefined }}
      onFeedback={hears("feedback")}
      onShortcuts={hears("shortcuts")}
      rowActions={rowActions({ newIn: hears("new here"), diffSince: hears("diff"), backToCli: hears("terminal") })}
      {...{
        onPick: (id: string) => void heard.push(`pick ${id}`),
        onRename: hears("rename"),
        onHandOff: hears("hand off"),
      }}
      {...{ onMarkDone: hears("done"), onArchive: hears("archive") }}
      {...{ onPanes: hears("panes"), onZoom: vi.fn(), onDropFolder: vi.fn(), onNotice: vi.fn() }}
    >
      <textarea className="kd-composer-box" aria-label="Message Claude" />
    </Window>
  );
}

const dialog = (name: RegExp) => screen.queryByRole("dialog", { name });
/** What shows or has the focus after a key that no listener hears. */
const seen = () => [
  ...heard,
  ...(dialog(/: what comes next$/) ? ["leader"] : []),
  ...(dialog(/^Earlier messages/) ? ["messages"] : []),
  ...(document.querySelector(".kd-hint") ? ["hints"] : []),
  ...(screen.queryByRole("combobox") ? ["command line"] : []),
  ...(document.querySelector('.kd-window[data-rail="true"]') ? ["rail"] : []),
];

/** The shortcuts of the window and what each comes to. */
const WINDOW: Partial<Record<ShortcutId, string>> = {
  leader: "leader",
  hints: "hints",
  command: "command line",
  "window.palette": "palette",
  "window.newSession": "new",
  "window.home": "new",
  "window.sessionHere": "new here",
  "window.needsYou": "go needs-you",
  "window.pulls": "go pulls",
  "window.devops": "go devops",
  "window.history": "go history",
  "window.library": "library",
  "window.nextCard": "next",
  "window.sessionBelow": "pick below",
  "window.sessionAbove": "pick above",
  "window.sidebar": "rail",
  "window.shortcuts": "shortcuts",
  "session.review": "go session",
  "session.app": "app",
  "session.shell": "shell",
  "session.maximize": "panes",
  "session.rename": "rename",
  "session.done": "done",
  "session.archive": "archive",
  "session.handoff": "hand off",
  "session.terminal": "terminal",
  "session.templates": "templates",
};
/** Those the application menu has, but for a key it can't. */
const MENU: Partial<Record<ShortcutId, string>> = {
  "window.settings": "settings",
  "window.tour": "tour",
  "window.feedback": "feedback",
};
/** What follows Space. */
const SPACE: Partial<Record<ShortcutId, string>> = {
  "space.needsYou": "go needs-you",
  "space.nextCard": "next",
  "space.pulls": "go pulls",
  "space.devops": "go devops",
  "space.history": "go history",
  "space.home": "new",
  "space.newSession": "new",
  "space.review": "go session",
  "space.subagents": "subagents",
  "space.app": "app",
  "space.shell": "shell",
  "space.zen": "zen",
  "space.sidebar": "rail",
  "space.theme": "theme",
  "space.settings": "settings",
  "space.command": "command line",
  "space.earlier": "messages",
  "space.feedback": "feedback",
  "space.shortcuts": "shortcuts",
};
const idsOf = (acts: Partial<Record<ShortcutId, string>>) => Object.entries(acts) as [ShortcutId, string][];
/** Each of them with a key that types a sign, and with one that has modifiers. */
const onNewKeys = (acts: Partial<Record<ShortcutId, string>>) =>
  idsOf(acts).flatMap(([id, what]) => NEW_KEYS.map((key) => [id, key, what] as const));

const subagents = hears("subagents");
const zen = hears("zen");
let offSurface = () => {};
/** Space's panel loads when it first shows, and shows at once from then on. */
beforeAll(async () => {
  render(<Shown />);
  pressKey("Space");
  await screen.findByRole("dialog", { name: "Space: what comes next" });
  cleanup();
});
beforeEach(() => {
  heard.length = 0;
  window.addEventListener(OPEN_SUBAGENTS, subagents);
  window.addEventListener(TOGGLE_ZEN, zen);
  offSurface = onSurfaceCommand("a", ({ kind }) => {
    if (kind === "toggle-app") heard.push("app");
    if (kind === "toggle-terminal") heard.push("shell");
    if (kind === "toggle-templates") heard.push("templates");
  });
  // jsdom lays nothing out, and a hint goes only on what is in sight.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 40, 20));
  document.elementFromPoint = () => null;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.removeEventListener(OPEN_SUBAGENTS, subagents);
  window.removeEventListener(TOGGLE_ZEN, zen);
  offSurface();
  vi.restoreAllMocks();
});

describe("a changed shortcut", () => {
  it.each(onNewKeys(WINDOW))("%s acts in the window on %s alone when that is its key", (id, key, what) => {
    bindKeys({ [id]: key });
    render(<Shown />);
    pressKey(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    pressKey(key);
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(MENU))("%s acts in the window on a key that the menu can't have", (id, what) => {
    bindKeys({ [id]: "%" });
    render(<Shown />);
    pressKey(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    pressKey("%");
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(WINDOW))("%s still acts on its own key while it isn't changed", (id, what) => {
    render(<Shown />);
    pressKey(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(MENU))("%s is the menu's alone while the menu can have its key", (id) => {
    bindKeys({ [id]: "Mod+Shift+U" });
    render(<Shown />);
    pressKey("Mod+Shift+U");
    expect(seen()).toEqual([]);
  });

  it.each(onNewKeys(SPACE))("%s acts after Space on %s alone when that is its key", (id, key, what) => {
    bindKeys({ [id]: key });
    render(<Shown />);
    pressKey("Space");
    pressKey(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    pressKey("Space");
    pressKey(key);
    expect(seen()).toEqual([what]);
  });

  it("moves the focus after Space on its new key alone", () => {
    bindKeys({ "space.message": "1", "space.paneLeft": "Backspace", "space.paneRight": "Mod+Shift+U" });
    render(<Shown />);
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    const to = (key: string) => {
      pressKey("Space", screen.getByRole("main"));
      pressKey(key);
      return document.activeElement === box ? "box" : document.activeElement?.closest(".kd-sidebar") && "sidebar";
    };
    expect(["M", "H", "Backspace"].map(to)).toEqual([null, null, "sidebar"]);
    expect(["L", "Mod+Shift+U"].map(to)).toEqual(["sidebar", "box"]);
  });

  it.each([
    ["%", "%"],
    ["Mod+Shift+U", "⇧⌘U"],
  ])("opens what changed since you looked, from the row, on %s", (key, chip) => {
    bindKeys({ "sidebar.diff": key });
    render(<Shown />);
    const row = screen.getByRole("button", { name: /^kladler/ });
    pressKey("D", row);
    expect(heard).toEqual([]);
    pressKey(key, row);
    expect(heard).toEqual(["diff"]);
    expect(screen.getByRole("button", { name: /^Diff since I looked/ }).textContent).toContain(chip);
  });

  it("deletes text in a text field, where ⌫ is part of its key", () => {
    bindKeys({ "session.done": "Mod+Backspace", "session.archive": "Mod+Shift+U" });
    render(<Shown />);
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    pressKey("Mod+Backspace", box);
    expect(heard).toEqual([]);
    pressKey("Mod+Shift+U", box);
    pressKey("Mod+Backspace", document.body);
    expect(heard).toEqual(["archive", "done"]);
  });

  it("shows on its chips and in Space's panel", () => {
    bindKeys({ "window.newSession": "Mod+Shift+U", "space.newSession": "F2", "window.settings": "%", leader: "," });
    render(<Shown />);
    expect(screen.getByRole("button", { name: /^New session/ }).textContent).toBe("New session⇧⌘U");
    pressKey(",");
    const rows = [...screen.getByRole("dialog").querySelectorAll("li")].map((row) => row.textContent);
    expect(rows).toEqual(expect.arrayContaining(["F2Start a session⇧⌘U", ",Settings%"]));
  });
});
