// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import type { Inbox, NewComment } from "@moonvane/azure-devops/protocol";
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { PlanView } from "../../../src/main/plans/plans.js";
import type { WouldConflict } from "../../../src/main/sessions/sessions.js";
import { OPEN_SUBAGENTS } from "../../../src/renderer/chat/open-subagents.js";
import { ageOf } from "../../../src/renderer/clock.js";
import { toggleHelp } from "../../../src/renderer/help/helping.js";
import { FolderDrop } from "../../../src/renderer/home/FolderDrop.js";
import { TOGGLE_ZEN } from "../../../src/renderer/review/toggle-zen.js";
import type { SessionState } from "../../../src/renderer/session/types.js";
import type { SettingsAt } from "../../../src/renderer/settings/place.js";
import { onSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { useSessionDrag, zoneAt } from "../../../src/renderer/window/drag.js";
import { Drops, Panes } from "../../../src/renderer/window/Panes.js";
import { moved, type Route, rowOf } from "../../../src/renderer/window/route.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import {
  atOf,
  branchLines,
  folderName,
  isAtRest,
  movedSince,
  nameOf,
  oneRowEach,
  ownRow,
  placeOf,
  planRows,
  reviewRow,
  rowStatus,
  shortPath,
  stageOf,
  statusOf,
  whyNotIn,
  withClashes,
  workspaceRows,
} from "../../../src/renderer/window/sessions.js";
import { TOGGLE_SIDEBAR } from "../../../src/renderer/window/sidebar.js";
import { Window as Bare, type SessionEntry, type WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import { repositoryInCloud } from "../../../src/shared/place.js";
import { DEFAULT_SETTINGS, type VimSettings, vimOf } from "../../../src/shared/settings.js";
import {
  activate,
  counter,
  join,
  move,
  panes,
  pin,
  sync,
  type Target,
  type Workspace,
} from "../../../src/shared/workspaces.js";
import { groupsWith } from "../../helpers/groups.js";
import { onSession, routeTo } from "../../helpers/routes.js";
import { rowActions } from "../../helpers/row-actions.js";
import "../../helpers/setup-ui-sdk.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const HISTORY = routeTo({ view: "history" });
const NEEDS_YOU = routeTo({ view: "needs-you" });
const PULLS = routeTo({ view: "pulls" });
const HOME = routeTo({ view: "home" });

// The leader's panel at once, so tests can look at it after Space; the pause before it has tests of its own.
const VIM: VimSettings = { ...vimOf(DEFAULT_SETTINGS), leaderPause: 0 };

/** The stage as main.tsx draws it: the frames, and over them the drop layers while a session is dragged. */
function Stage(p: {
  row: WorkspaceEntry;
  shown: string;
  on: Omit<Parameters<typeof Panes>[0], "row" | "shown" | "drag">;
  onMove: (s: string, to: Target) => void;
}) {
  const drag = useSessionDrag(p.onMove);
  return (
    <>
      <Panes row={p.row} shown={p.shown} {...p.on} drag={drag} />
      <Drops panes={p.row.panes} drag={drag} />
    </>
  );
}

const NO_GROUPS = groupsWith();

/** The window with the real drag of sessions, as main.tsx gives it: a drop asks `onMove` to move the session. */
function Window({
  onMove,
  ...props
}: Omit<Parameters<typeof Bare>[0], "drag" | "order" | "groups"> &
  Partial<Pick<Parameters<typeof Bare>[0], "order" | "groups">> & { onMove?: (s: string, to: Target) => void }) {
  const drag = useSessionDrag(onMove ?? vi.fn());
  const groups = props.groups ?? NO_GROUPS;
  const order = useRowOrder(props.rows, drag, async () => true, rowOf(props.route), groups);
  return <Bare order={order} {...props} groups={groups} drag={drag} />;
}

const idle: SessionState = {
  connected: true,
  unreachable: false,
  busy: false,
  stopped: false,
  cards: [],
  waitingSurfaces: 0,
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
  go = vi.fn(),
  onNew = vi.fn(),
  onShortcuts = vi.fn(),
  onPalette = vi.fn(),
  onRename = vi.fn(),
  onArchive = vi.fn(),
  over: Partial<Parameters<typeof Window>[0]> = {},
) {
  const onPick = vi.fn();
  render(
    <Window
      pullsCrumb={null}
      zen={null}
      mac={mac}
      rows={oneRowEach(sessions)}
      waiting={2}
      pulls={3}
      work={0}
      workStatus=""
      workCrumb={null}
      pullsStatus={null}
      go={go}
      onNext={onNext}
      onWay={() => false}
      ways={{ back: false, forward: false }}
      onSideButton={() => () => undefined}
      onNew={onNew}
      onLibrary={vi.fn()}
      onShortcuts={onShortcuts}
      onPalette={onPalette}
      onRename={onRename}
      onMarkDone={vi.fn()}
      onArchive={onArchive}
      onHandOff={vi.fn()}
      onPanes={vi.fn()}
      rowActions={rowActions()}
      route={onSession("a")}
      behind={onSession("a")}
      meters={null}
      setup={null}
      scheduled={null}
      newerBuild={null}
      banner={null}
      onPick={onPick}
      onTheme={vi.fn()}
      onZoom={vi.fn()}
      onSettings={vi.fn()}
      onTour={vi.fn()}
      onSetup={vi.fn()}
      tourCrumb=""
      clear={{ count: () => 0, open: () => undefined }}
      onFeedback={vi.fn()}
      onDropFolder={vi.fn()}
      notice={null}
      onNotice={vi.fn()}
      vim={VIM}
      messages={[]}
      {...over}
    >
      <p>stage</p>
    </Window>,
  );
  return onPick;
}

/** `win`'s own listeners, for a test that only gives its last argument. */
const USUAL = [undefined, undefined, undefined, undefined, undefined, undefined, undefined] as const;

/** The window on `route`, with `view` as its main region's content and `vim` as Settings › Vim. */
function shown(route: Route, view: ReactNode, vim = VIM) {
  return (
    <Window
      pullsCrumb={null}
      zen={null}
      mac={true}
      rows={oneRowEach([entry("a", "kladler"), entry("b", "dotfiles")])}
      waiting={0}
      pulls={0}
      work={0}
      workStatus=""
      workCrumb={null}
      pullsStatus={null}
      go={vi.fn()}
      onNext={vi.fn()}
      onWay={() => false}
      ways={{ back: false, forward: false }}
      onSideButton={() => () => undefined}
      onNew={vi.fn()}
      onLibrary={vi.fn()}
      onShortcuts={vi.fn()}
      onPalette={vi.fn()}
      onRename={vi.fn()}
      onMarkDone={vi.fn()}
      onArchive={vi.fn()}
      onHandOff={vi.fn()}
      onPanes={vi.fn()}
      rowActions={rowActions()}
      route={route}
      behind={route}
      meters={null}
      setup={null}
      scheduled={null}
      newerBuild={null}
      banner={null}
      onPick={vi.fn()}
      onTheme={vi.fn()}
      onZoom={vi.fn()}
      onSettings={vi.fn()}
      onTour={vi.fn()}
      onSetup={vi.fn()}
      tourCrumb=""
      clear={{ count: () => 0, open: () => undefined }}
      onFeedback={vi.fn()}
      onDropFolder={vi.fn()}
      notice={null}
      onNotice={vi.fn()}
      vim={vim}
      messages={[]}
    >
      {view}
    </Window>
  );
}

/** Space's panel loads when it first shows, and shows at once from then on. */
beforeAll(async () => {
  render(shown(HOME, null));
  fireEvent.keyDown(screen.getByRole("main"), { key: " " });
  await screen.findByRole("dialog", { name: "Space: what comes next" });
  cleanup();
});

const more = () => screen.getByRole("button", { name: "More" });
/** Picks an item of More, the menu at the sidebar's foot. */
function pickMore(name: string) {
  fireEvent.click(more());
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${name}`) }));
}

describe("where a session is, for its project's heading", () => {
  const info = { id: "a", cwd: "/clones/a", state: "running" as const, startedAt: 0 };
  const pull = {
    organization: "harbor",
    repositoryId: "r1",
    id: 7,
    title: "Dates",
    repository: "Tiles",
    source: "dates",
  };
  const none: Inbox = { state: "signed-out" };

  it("is its folder's repository, and its branch when that isn't the default one", () => {
    const repository = { id: "github.com/harbor/api", name: "api" };
    expect(atOf(info, none, [])).toBeUndefined();
    expect(atOf({ ...info, repository }, none, [])).toEqual({ repository, folder: "/clones/a" });
    expect(atOf({ ...info, repository, workBranch: "dates" }, none, [])).toMatchObject({ branch: "dates" });
  });

  it("is its pull request's repository, in the project that the list knows", () => {
    const there = { folder: "/clones/a", branch: "dates" };
    expect(atOf({ ...info, pull: { ...pull, repositoryId: "812" } }, none, [])).toEqual({
      repository: { id: "github.com/harbor/tiles", name: "Tiles" },
      ...there,
    });
    const synced = { state: "synced", pulls: [{ ...pull, id: 3, project: "Map app" }] } as unknown as Inbox;
    expect(atOf({ ...info, own: pull }, synced, [])?.repository.id).toBe("dev.azure.com/harbor/map app/tiles");
    expect(atOf({ ...info, pull: { ...pull, project: "Map app" } }, none, [])?.repository.id).toBe(
      "dev.azure.com/harbor/map app/tiles",
    );
    expect(atOf({ ...info, pull }, none, [])?.repository).toEqual({ id: "dev.azure.com/harbor/r1", name: "Tiles" });
  });

  it("is the repository a cloud session works in, on either host", () => {
    expect(repositoryInCloud("harbor/api").id).toBe("github.com/harbor/api");
    expect(repositoryInCloud("dev.azure.com/harbor/Map app/Tiles").id).toBe("dev.azure.com/harbor/map app/tiles");
  });
});

describe("the workspaces under their projects' headings", () => {
  const api = { id: "github.com/harbor/api", name: "api" };
  const notes = { id: "/home/me/notes", name: "notes" };
  const on = (id: string, repository: typeof api, branch?: string): SessionEntry => ({
    ...entry(id, id),
    path: branch ? `api @ ${branch}` : `~/Projects/${repository.name}`,
    at: { repository, folder: `/code/${repository.name}`, ...(branch !== undefined && { branch }) },
    workLeft: { files: 3, commits: 0 },
  });
  const all = [on("a", api, "dates"), on("b", api, "dates"), on("c", api), on("n", notes)];
  const heading = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
  const rows = () =>
    [...document.querySelectorAll(".kd-sidebar-list :is(.kd-headed-head, .kd-session)")].map((e) => e.textContent);
  beforeEach(() => localStorage.setItem("moonvane.workspaceGrouping", "project"));
  afterEach(() => localStorage.clear());

  it("say what their rows then don't: the project, the branch and what isn't committed on it", () => {
    win(true, all);
    expect(rows()).toEqual([
      "api3",
      "dates3",
      "a⌘1Idle · now",
      "b⌘2Idle · now",
      "c⌘3Idle · now3",
      "notes1",
      "n⌘4Idle · now3",
    ]);
  });

  it("keep the branch of a session alone on it, and the work item it was started from", () => {
    const item = { organization: "harbor", id: 4211 };
    win(true, [on("a", api, "dates"), { ...on("c", api), item }]);
    expect(rows()).toEqual(["api2", "a⌘1Idle · nowdates3", "c⌘2Idle · now#42113"]);
  });

  it("have those idle for a day under a line of their own, which opens with a click or → and starts folded", () => {
    const old = Date.now() - 2 * 24 * 60 * 60 * 1000;
    const onPick = win(true, [on("c", api), { ...on("n", notes), workLeft: { files: 0, commits: 0 }, activeAt: old }]);
    const line = heading("1 idle for over a day");
    expect(rows()).toEqual(["api1", "c⌘1Idle · now3", "1 idle for over a day"]);
    fireEvent.keyDown(line, { key: "ArrowRight" });
    // No project's heading is over it here, so its row says where it is.
    expect(rows().at(-1)).toBe("n⌘2Idle · now~/Projects/notes");
    fireEvent.click(line);
    expect(rows()).toHaveLength(3);
    fireEvent.keyDown(document.body, { key: "2", metaKey: true });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("fold with a click and stay folded, with a ring for each kind of session, and the keys pass over what they hide", () => {
    const onPick = win(true, [{ ...on("a", api), ring: "working", status: "Working" }, on("c", api), on("n", notes)]);
    fireEvent.click(heading("api"));
    expect(rows()).toEqual(["api11", "notes1", "n⌘1Idle · now3"]);
    expect(within(heading("api")).getByRole("img", { name: "1 working" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "1", metaKey: true });
    expect(onPick).toHaveBeenLastCalledWith("n");
    cleanup();
    win(true, [on("a", api), on("n", notes)]);
    expect(heading("api").getAttribute("aria-expanded")).toBe("false");
    // The session shown is the first, under it.
    expect(heading("api").hasAttribute("data-holds")).toBe(true);
  });

  it("step from a session under a folded heading to the one after it", () => {
    localStorage.setItem("moonvane.workspacesFolded", JSON.stringify([api.id]));
    const onPick = win(true, [on("a", api), on("c", api), on("n", notes)]);
    fireEvent.keyDown(window, { key: "j", code: "KeyJ", metaKey: true, shiftKey: true });
    expect(onPick).toHaveBeenLastCalledWith("n");
  });

  it("fold and open with ← and →, and from the right-click menu", () => {
    win(true, all);
    fireEvent.keyDown(heading("dates"), { key: "ArrowLeft" });
    expect(rows()).toEqual(["api3", "dates23", "c⌘1Idle · now3", "notes1", "n⌘2Idle · now3"]);
    fireEvent.keyDown(heading("dates"), { key: "ArrowRight" });
    expect(rows()).toHaveLength(7);
    fireEvent.contextMenu(heading("notes"));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Fold/ }));
    expect(heading("notes").getAttribute("aria-expanded")).toBe("false");
  });
});

describe("the window", () => {
  it("lists the sessions with ⌘1–9 and shows the selected one's view", () => {
    win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    const rows = within(screen.getByRole("navigation", { name: "Sessions" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Needs you2⌘0",
      "Pulls3⇧⌘P",
      "Work⇧⌘D",
      "Library⇧⌘Y",
      // The list's view, an icon.
      "",
      "New session⌘N",
      "kladler⌘1Idle · now~/Projects/kladler",
      "dotfiles⌘2Idle · now~/Projects/dotfiles",
      "More",
    ]);
    expect(rows[6]?.getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("stage")).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALIdle · now⇧F1help");
  });

  it("groups the top four views in a 2×2 nav grid with shortcut tooltips, and keeps full names on the rail", () => {
    win(true, [entry("a", "kladler")]);
    const nav = document.querySelector(".kd-sidebar-nav");
    expect(nav).not.toBeNull();
    const buttons = within(nav as HTMLElement).getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("title"))).toEqual([
      "Needs you (⌘0)",
      "Pull requests (⇧⌘P)",
      "Work (⇧⌘D)",
      "Library (⇧⌘Y)",
    ]);
    expect(within(nav as HTMLElement).getByRole("button", { name: /^Pulls/ }).textContent).toBe("Pulls3⇧⌘P");

    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(buttons.map((b) => b.getAttribute("title"))).toEqual([null, null, null, null]);
    expect(buttons[1]?.textContent).toBe("Pull requests3⇧⌘P");
  });

  it("opens Settings from the sidebar, which says where you are in it and where Esc goes back to", () => {
    const onSettings = vi.fn();
    const sessions = [entry("a", "kladler"), entry("b", "dotfiles")];
    win(true, sessions, ...USUAL, { onSettings });
    pickMore("Settings");
    expect(onSettings).toHaveBeenCalledOnce();
    cleanup();

    const over = (behind: Route, at: Partial<SettingsAt>) => {
      win(true, sessions, ...USUAL, { behind, route: moved(behind, { view: "settings", ...at }) });
      const said = [screen.getByRole("banner").textContent, screen.getByRole("contentinfo").textContent];
      cleanup();
      return said;
    };
    const [title, status] = over(onSession("b"), { section: "vim" });
    expect(title).toContain("Settings/Vim");
    expect(status).toContain("Esc goes back to dotfiles");
    const [searching, history] = over(HISTORY, { query: "theme" });
    expect(searching).toContain("Settings/Search");
    expect(history).toContain("Esc goes back to History");
  });

  it("opens the Tour from the sidebar, which names its feature and the one step back, also over Settings", () => {
    const onTour = vi.fn();
    win(true, [entry("a", "kladler")], ...USUAL, { onTour });
    pickMore("Tour");
    expect(onTour).toHaveBeenCalledOnce();
    cleanup();

    const onNotice = vi.fn();
    const settings = moved(onSession("a"), { view: "settings", section: "vim" });
    const over = (from: Route, view: "tour" | "settings") => {
      const props = { behind: onSession("a"), route: moved(from, { view }), tourCrumb: "Undo an answer", onNotice };
      win(true, [entry("a", "kladler")], ...USUAL, props);
      fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
      const said = [screen.getByRole("banner").textContent, screen.getByRole("contentinfo").textContent];
      cleanup();
      return said.join(" ");
    };
    expect(over(onSession("a"), "tour")).toMatch(/Tour\/Undo an answer.*Esc goes back to kladler/);
    expect(over(settings, "tour")).toMatch(/Tour\/Undo an answer.*Esc goes back to Settings/);
    expect(onNotice).toHaveBeenCalledWith({ news: "The sidebar is back when you leave the Tour." });
    expect(over(moved(onSession("a"), { view: "tour" }), "settings")).toMatch(
      /Settings\/General.*Esc goes back to Tour/,
    );
  });

  it("gives Settings the sidebar's full width where the rail was, and keeps the rail for afterwards", () => {
    localStorage.setItem("moonvane.sidebar.rail", "true");
    onTestFinished(() => localStorage.removeItem("moonvane.sidebar.rail"));
    const onNotice = vi.fn();
    const width = () => document.querySelector<HTMLElement>(".kd-window")?.style.getPropertyValue("--sidebar-width");
    win(true, [entry("a", "kladler")], ...USUAL, { onNotice });
    const rail = width();
    cleanup();
    win(true, [entry("a", "kladler")], ...USUAL, { onNotice, route: moved(onSession("a"), { view: "settings" }) });
    expect([rail, width()]).toEqual(["52px", "240px"]);
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(onNotice).toHaveBeenCalledWith({ news: "The sidebar is back when you leave Settings." });
    expect(localStorage.getItem("moonvane.sidebar.rail")).toBe("true");
  });

  it("selects a session with ⌘ and its number on a Mac", () => {
    const onPick = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    expect(onPick).toHaveBeenCalledWith("b");
    fireEvent.keyDown(window, { key: "2", ctrlKey: true });
    fireEvent.keyDown(window, { key: "3", metaKey: true });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it("holds the rows still while hints label them", () => {
    const onHints = vi.fn();
    const { result } = renderHook(() => useRowOrder([], { on: false, row: null }, async () => true, null, NO_GROUPS));
    const held = { ...result.current, onHints };
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    rect.mockReturnValue(new DOMRect(10, 10, 40, 20));
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { order: held });
    fireEvent.keyDown(window, { key: "f" });
    expect(onHints).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onHints).toHaveBeenLastCalledWith(false);
    rect.mockRestore();
  });

  it("selects with Ctrl off a Mac", () => {
    const onPick = win(false, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(onPick.mock.calls).toEqual([["a"]]);
    expect(within(screen.getByRole("navigation", { name: "Sessions" })).getAllByRole("button")[7]?.textContent).toBe(
      "dotfilesCtrl2Idle · now~/Projects/dotfiles",
    );
  });

  it("opens Needs you with ⌘0 and its entry, and asks for the next card with ⌘J", () => {
    const onNext = vi.fn();
    const go = vi.fn();
    win(true, [entry("a", "kladler")], onNext, go);
    fireEvent.keyDown(window, { key: "0", metaKey: true });
    fireEvent.click(screen.getByText("Needs you"));
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(go.mock.calls).toEqual([[{ view: "needs-you" }], [{ view: "needs-you" }]]);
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

  it("opens History with ⌘H or from More, which is marked while it shows", () => {
    const go = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), go);
    fireEvent.keyDown(window, { key: "h", metaKey: true });
    expect(more().getAttribute("aria-current")).toBeNull();
    pickMore("History");
    expect(go.mock.calls).toEqual([[{ view: "history" }], [{ view: "history" }]]);
    cleanup();
    win(true, [entry("a", "kladler")], ...USUAL, { route: HISTORY });
    expect(more().getAttribute("aria-current")).toBe("true");
  });

  it("keeps in More what you open now and then, each with its key, and no fold in a window too narrow for it", () => {
    win(true, []);
    fireEvent.click(more());
    const items = () => screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items()).toEqual(["History⌘H", "Performance", "TourF1", "Settings⌘,", "Fold sidebar⇧⌘B"]);
    cleanup();
    vi.stubGlobal("innerWidth", 900);
    onTestFinished(() => void vi.unstubAllGlobals());
    win(true, []);
    fireEvent.click(more());
    expect(items()).toEqual(["History⌘H", "Performance", "TourF1", "Settings⌘,"]);
  });

  it("opens Work with ⇧⌘D or its entry", () => {
    const go = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), go);
    fireEvent.keyDown(window, { key: "D", metaKey: true, shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Work/ }));
    expect(go.mock.calls).toEqual([[{ view: "devops" }], [{ view: "devops" }]]);
  });

  it("opens Pull requests with ⇧⌘P or its entry", () => {
    const go = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), go);
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Pulls/ }));
    expect(go.mock.calls).toEqual([[{ view: "pulls" }], [{ view: "pulls" }]]);
  });

  it("asks for a new session with ⌘N, ⇧⌘N or its entry", () => {
    const onNew = vi.fn();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), onNew);
    fireEvent.keyDown(window, { key: "n", ctrlKey: true });
    fireEvent.keyDown(window, { key: "N", ctrlKey: true, shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: /New session/ }));
    expect(onNew).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: /New session/ }).textContent).toBe("New sessionCtrlN");
  });

  it("opens the shown session's review with ⇧⌘R or the breadcrumb's Review, and its name goes back", () => {
    const go = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), go);
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe(
      "~/Projects/kladler/kladlerReview⇧⌘RApp⇧⌘L",
    );
    fireEvent.click(screen.getByRole("button", { name: /^Review/ }));
    cleanup();
    win(true, [entry("a", "kladler")], vi.fn(), go, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      route: onSession("a", "review"),
    });
    const crumb = screen.getByRole("navigation", { name: "Where you are" });
    expect(crumb.textContent).toBe("~/Projects/kladler/kladler/Review");
    fireEvent.click(within(crumb).getByRole("button", { name: "kladler" }));
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    const [review, chat] = [
      { view: "session", id: "a", over: "review" },
      { view: "session", id: "a", over: null },
    ];
    expect(go.mock.calls).toEqual([[review], [review], [chat], [chat]]);
  });

  it("brings a session on your server home from its place's menu, by its key or its row's menu", () => {
    const actions = rowActions();
    const show = (its: SessionEntry) => win(true, [its], ...USUAL, { rowActions: actions });
    const there = { ...entry("a", "Fix the cart"), path: "north · acme/shop-web", server: "north" };
    show({ ...there, brings: "the chat and 2 commits" });
    const open = () => fireEvent.click(screen.getByRole("button", { name: /^Where it runs: north/ }));
    open();
    const rows = () => screen.getAllByRole("menuitem").map((row) => row.textContent);
    expect(rows()).toEqual(["On north ✓it goes on with this Mac closed1", "On this Macbrings the chat and 2 commits2"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "1" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(actions.bringHome).not.toHaveBeenCalled();
    open();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "2" });
    expect(actions.bringHome).toHaveBeenCalledExactlyOnceWith("a");
    const rightClick = () =>
      fireEvent.contextMenu(screen.getByRole("button", { name: /^Fix the cart/ }), { button: 2 });
    rightClick();
    fireEvent.click(screen.getByRole("menuitem", { name: "Bring home" }));
    expect(actions.bringHome).toHaveBeenCalledTimes(2);
    cleanup();
    // Out of reach, there is nothing to choose.
    show(there);
    rightClick();
    expect(rows().at(-1)).toBe("Stop on north⌘⌫");
    expect(screen.queryByRole("menuitem", { name: "Bring home" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Where it runs/ })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toContain("north · acme/shop-web");
  });

  it("opens your pull request from its session's breadcrumb, where ⇧⌘R is the pull request's own", () => {
    const go = vi.fn();
    const own: SessionEntry[] = [{ ...entry("a", "!1507 Retry status"), own: true }];
    win(true, own, vi.fn(), go);
    fireEvent.click(screen.getByRole("button", { name: "Pull request" }));
    expect(go).toHaveBeenCalledExactlyOnceWith({ view: "session", id: "a", over: "pull" });
    cleanup();
    go.mockClear();
    win(true, own, vi.fn(), go, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      route: onSession("a", "pull"),
      pullsStatus: "Reviewing !1507 · 2 comments drafted",
    });
    expect(screen.getByText("Reviewing !1507 · 2 comments drafted")).toBeTruthy();
    const crumb = screen.getByRole("navigation", { name: "Where you are" });
    expect(crumb.textContent).toBe("~/Projects/!1507 Retry status/!1507 Retry statusChatPull requestReviewApp⇧⌘L");
    expect(within(crumb).getByRole("button", { current: "page" }).textContent).toBe("Pull request");
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(within(crumb).getByRole("button", { name: "Chat" }));
    expect(go).toHaveBeenCalledExactlyOnceWith({ view: "session", id: "a", over: null });
  });

  it("opens the running app from the breadcrumb, over the pull request too", () => {
    const go = vi.fn();
    const heard: string[] = [];
    onTestFinished(onSurfaceCommand("a", ({ kind }) => void heard.push(kind)));
    win(true, [entry("a", "kladler")], vi.fn(), go);
    fireEvent.click(screen.getByRole("button", { name: /^App/ }));
    expect(go).not.toHaveBeenCalled();
    cleanup();
    win(true, [{ ...entry("a", "Retry"), own: true }], vi.fn(), go, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      route: onSession("a", "pull"),
    });
    fireEvent.click(screen.getByRole("button", { name: /^App/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith({ view: "session", id: "a", over: null });
    expect(heard).toEqual(["toggle-app", "show-app"]);
  });

  it("names the window's own views across all projects in the breadcrumb, and home has none", () => {
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      route: NEEDS_YOU,
    });
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe("all projects/Needs you");
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMAL1 session");
    cleanup();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { route: HOME });
    expect(screen.queryByRole("navigation", { name: "Where you are" })).toBeNull();
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALNo sessions running");
  });

  it("puts the place switch at the title bar's end across views, and hides it in zen mode", () => {
    const places = [
      { id: "dev.azure.com/harbor/map", name: "Map", repositories: [] },
      { id: "github.com/example-labs/atlas", name: "atlas", repositories: [] },
    ];
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { places });
    const sw = screen.getByRole("button", { name: "Show: Everywhere" });
    expect(sw.closest(".kd-titlebar-end")).not.toBeNull();
    expect(sw.closest(".kd-crumb")).toBeNull();
    cleanup();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { route: HOME, places });
    expect(screen.getByRole("button", { name: "Show: Everywhere" }).closest(".kd-titlebar-end")).not.toBeNull();
    cleanup();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      places,
      zen: "1 of 4",
    });
    expect(screen.queryByRole("button", { name: /^Show:/ })).toBeNull();
  });

  it("searches with the title bar's field, jumps to Needs you from its pill, and switches light or dark", () => {
    const onPalette = vi.fn();
    const onTheme = vi.fn();
    const go = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), go, vi.fn(), vi.fn(), onPalette, vi.fn(), vi.fn(), {
      onTheme,
    });
    const search = screen.getByRole("button", { name: /^Search sessions, surfaces, commands/ });
    expect(search.textContent).toBe("Search sessions, surfaces, commands⌘K");
    fireEvent.click(search);
    fireEvent.click(screen.getByRole("button", { name: "waiting 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch light or dark" }));
    expect([onPalette.mock.calls.length, go.mock.calls, onTheme.mock.calls.length]).toEqual([
      1,
      [[{ view: "needs-you" }]],
      1,
    ]);
  });

  it("says in the status bar what the shown session waits on, unless a notice takes its place", () => {
    const waiting: SessionEntry = { ...entry("a", "kladler"), ring: "waiting", status: "Question", age: "11m" };
    win(true, [waiting]);
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALWaiting on you · Question · 11m⇧F1help");
    cleanup();
    win(true, [{ ...waiting, status: "Asked you", age: "1m" }]);
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALAsked you · 1m⇧F1help");
    cleanup();
    win(true, [waiting], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { notice: "Connecting…" });
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALConnecting…⇧F1help");
  });

  it("names Azure DevOps in the breadcrumb on Pull requests, and says what the inbox holds in the status bar", () => {
    const over = { route: PULLS, pullsStatus: "5 to review, 3 of yours need you" };
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), over);
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe("Azure DevOps/Pull requests");
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMAL5 to review, 3 of yours need you");
    cleanup();
    const open = { ...over, pullsCrumb: "!1482 Checkout retry", pullsStatus: "Reviewing !1482 · 3 comments drafted" };
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), open);
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe(
      "Azure DevOps/!1482 Checkout retry",
    );
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALReviewing !1482 · 3 comments drafted");
  });

  it("names the open work item in the breadcrumb on Work", () => {
    const over = { route: routeTo({ view: "devops" }), workCrumb: "#9012 Retry declined cards" };
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), over);
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe(
      "Work/#9012 Retry declined cards",
    );
  });

  it("renames the selected session with ⌘R and archives it with ⌘⌫, once while held, but ⌘⌫ in a text field stays the field's", () => {
    const onRename = vi.fn();
    const onArchive = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), onRename, onArchive);
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    fireEvent.keyDown(window, { key: "Backspace", metaKey: true });
    fireEvent.keyDown(window, { key: "Backspace", metaKey: true, repeat: true });
    const box = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(box, { key: "Backspace", metaKey: true });
    box.remove();
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.setAttribute("role", "dialog");
    fireEvent.keyDown(sheet.appendChild(document.createElement("button")), { key: "Backspace", metaKey: true });
    sheet.remove();
    expect([onRename.mock.calls.length, onArchive.mock.calls.length]).toEqual([1, 1]);
  });

  it("marks the selected session done with ⌘D, Ctrl+D off a Mac, and not with no session shown", () => {
    const onMarkDone = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onMarkDone });
    fireEvent.keyDown(window, { key: "d", metaKey: true });
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    cleanup();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onMarkDone });
    fireEvent.keyDown(window, { key: "d", ctrlKey: true });
    cleanup();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onMarkDone, route: HOME });
    fireEvent.keyDown(window, { key: "d", metaKey: true });
    expect(onMarkDone).toHaveBeenCalledTimes(2);
  });

  it("hands the shown session to a terminal with ⇧⌘E, never from under a sheet or while held", () => {
    const actions = rowActions();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rowActions: actions,
    });
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    document.body.append(sheet);
    fireEvent.keyDown(sheet, { key: "E", metaKey: true, shiftKey: true });
    sheet.remove();
    fireEvent.keyDown(window, { key: "E", metaKey: true, shiftKey: true, repeat: true });
    fireEvent.keyDown(window, { key: "e", metaKey: true });
    expect(actions.backToCli).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "E", metaKey: true, shiftKey: true });
    expect(actions.backToCli).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("opens the handoff sheet for the selected session with ⇧⌘H", () => {
    const onHandOff = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onHandOff });
    fireEvent.keyDown(window, { key: "H", metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "h", metaKey: true });
    expect(onHandOff).toHaveBeenCalledTimes(1);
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
    // Swerty on a Mac types ? with Option: the key says ?, so it opens the sheet too.
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true, altKey: true });
    expect(onShortcuts).toHaveBeenCalledTimes(2);
    box.remove();
  });

  it("suppresses window shortcuts, ?, ⇧⌘E, and ⌥⌘N while a dialog sheet is open, while allowing ⌘K only outside it", () => {
    const onShortcuts = vi.fn();
    const onPalette = vi.fn();
    const onRename = vi.fn();
    const onMarkDone = vi.fn();
    const onArchive = vi.fn();
    const go = vi.fn();
    const actions = rowActions();
    win(true, [entry("a", "kladler")], vi.fn(), go, vi.fn(), onShortcuts, onPalette, onRename, onArchive, {
      onMarkDone,
      rowActions: actions,
    });
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    const field = document.createElement("button");
    sheet.append(field);
    document.body.append(sheet);
    fireEvent.keyDown(field, { key: "k", metaKey: true });
    expect(onPalette).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "0", metaKey: true });
    fireEvent.keyDown(document.body, { key: "r", metaKey: true });
    fireEvent.keyDown(document.body, { key: "d", metaKey: true });
    fireEvent.keyDown(document.body, { key: "Backspace", metaKey: true });
    fireEvent.keyDown(document.body, { key: "E", metaKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "n", metaKey: true, altKey: true });
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(go).not.toHaveBeenCalled();
    expect(onRename).not.toHaveBeenCalled();
    expect(onMarkDone).not.toHaveBeenCalled();
    expect(onArchive).not.toHaveBeenCalled();
    expect(actions.backToCli).not.toHaveBeenCalled();
    expect(actions.newIn).not.toHaveBeenCalled();
    expect(onShortcuts).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    sheet.remove();
    expect(onPalette).toHaveBeenCalledOnce();
  });

  it("keeps focus on a Coordinator tab when route.session.page.tab changes from the tablist, and moves it otherwise", () => {
    const base: Parameters<typeof Window>[0] = {
      pullsCrumb: null,
      zen: null,
      mac: true,
      rows: oneRowEach([entry("a", "kladler")]),
      waiting: 0,
      pulls: 0,
      work: 0,
      workStatus: "",
      workCrumb: null,
      pullsStatus: null,
      go: vi.fn(),
      onNext: vi.fn(),
      onWay: () => false,
      ways: { back: false, forward: false },
      onSideButton: () => () => undefined,
      onNew: vi.fn(),
      onLibrary: vi.fn(),
      onShortcuts: vi.fn(),
      onPalette: vi.fn(),
      onRename: vi.fn(),
      onMarkDone: vi.fn(),
      onArchive: vi.fn(),
      onHandOff: vi.fn(),
      onPanes: vi.fn(),
      rowActions: rowActions(),
      route: onSession("a"),
      behind: onSession("a"),
      meters: null,
      setup: null,
      scheduled: null,
      newerBuild: null,
      banner: null,
      onPick: vi.fn(),
      onTheme: vi.fn(),
      onZoom: vi.fn(),
      onSettings: vi.fn(),
      onTour: vi.fn(),
      onSetup: vi.fn(),
      tourCrumb: "",
      clear: { count: () => 0, open: vi.fn() },
      onFeedback: vi.fn(),
      onDropFolder: vi.fn(),
      notice: null,
      onNotice: vi.fn(),
      vim: VIM,
      messages: [],
      children: (
        <div>
          <button type="button" role="tab" aria-selected="true">
            Notes
          </button>
          <button type="button" data-view-focus="">
            Target
          </button>
        </div>
      ),
    };
    const withTab = (tab: "Notes" | "Rules") => ({
      ...base,
      route: {
        ...onSession("a"),
        session: { ...onSession("a").session, page: { ...onSession("a").session.page, tab } },
      },
    });
    const { rerender } = render(<Window {...withTab("Rules")} />);
    const tab = screen.getByRole("tab", { name: "Notes" });
    tab.focus();
    rerender(<Window {...withTab("Notes")} />);
    expect(document.activeElement).toBe(tab);
    tab.blur();
    expect(document.activeElement).toBe(document.body);
    rerender(<Window {...withTab("Rules")} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Target" }));
  });

  describe("back and forward", () => {
    /** The window with a step to take each way, and the mouse's side button as main sends it. */
    function ways(mac: boolean, onWay = vi.fn(() => true)) {
      const press = { side: (_: "back" | "forward"): void => undefined };
      const onSideButton = (fn: typeof press.side) => {
        press.side = fn;
        return () => undefined;
      };
      win(mac, [entry("a", "kladler")], ...USUAL, { onWay, onSideButton, ways: { back: true, forward: true } });
      return { onWay, side: (way: "back" | "forward") => act(() => press.side(way)) };
    }
    const LEFT = { key: "ArrowLeft" };
    const RIGHT = { key: "ArrowRight" };

    it("goes with ⌃⌘← and ⌃⌘→ on a Mac, and with Alt elsewhere, and leaves a text field's own keys alone", () => {
      const mac = ways(true);
      const on = { metaKey: true, ctrlKey: true };
      fireEvent.keyDown(document.body, { ...LEFT, ...on });
      fireEvent.keyDown(document.body, { ...RIGHT, ...on });
      expect(mac.onWay.mock.calls).toEqual([["back"], ["forward"]]);
      for (const its of [{ metaKey: true }, { altKey: true }, { ...on, shiftKey: true }])
        expect(fireEvent.keyDown(document.body, { ...LEFT, ...its })).toBe(true);
      expect(mac.onWay).toHaveBeenCalledTimes(2);
      cleanup();

      const linux = ways(false);
      fireEvent.keyDown(document.body, { ...LEFT, altKey: true });
      fireEvent.keyDown(document.body, { ...RIGHT, altKey: true });
      expect(linux.onWay.mock.calls).toEqual([["back"], ["forward"]]);
      fireEvent.keyDown(document.body, { ...LEFT, ctrlKey: true });
      expect(linux.onWay).toHaveBeenCalledTimes(2);
    });

    it("takes one step for a key held down, before the row of tabs or the field that has the focus", () => {
      const { onWay } = ways(false);
      const own = vi.fn();
      const field = document.createElement("textarea");
      field.addEventListener("keydown", own);
      document.body.append(field);
      onTestFinished(() => field.remove());
      expect(fireEvent.keyDown(field, { ...LEFT, altKey: true })).toBe(false);
      expect(fireEvent.keyDown(field, { ...LEFT, altKey: true, repeat: true })).toBe(false);
      expect(onWay).toHaveBeenCalledOnce();
      expect(own).not.toHaveBeenCalled();
    });

    it("goes with the mouse's side buttons, and gives the focus to the view that shows only when there was a step", () => {
      const onWay = vi.fn(() => false);
      const { side } = ways(true, onWay);
      act(() => more().focus());
      side("back");
      expect(onWay).toHaveBeenCalledWith("back");
      expect(document.activeElement).toBe(more());
      onWay.mockReturnValue(true);
      side("forward");
      expect(onWay).toHaveBeenLastCalledWith("forward");
      expect(screen.getByRole("main").contains(document.activeElement)).toBe(true);
    });

    it("stays where it is under a sheet, with the button, the key and the arrow", () => {
      const onWay = vi.fn(() => true);
      const { side } = ways(false, onWay);
      const sheet = document.createElement("div");
      sheet.setAttribute("role", "dialog");
      document.body.append(sheet);
      onTestFinished(() => sheet.remove());
      side("back");
      fireEvent.click(screen.getByRole("button", { name: "Go back" }));
      fireEvent.keyDown(document.body, { ...LEFT, altKey: true });
      expect(onWay).not.toHaveBeenCalled();
    });

    it("goes with the arrows in the title bar, each off where there is nowhere to go, and gives the view the focus", () => {
      const onWay = vi.fn(() => true);
      win(false, [entry("a", "kladler")], ...USUAL, { onWay, ways: { back: true, forward: false } });
      const back = screen.getByRole<HTMLButtonElement>("button", { name: "Go back" });
      const forward = screen.getByRole<HTMLButtonElement>("button", { name: "Go forward" });
      expect([back.title, forward.title]).toEqual(["Go back (Alt←)", "Go forward (Alt→)"]);
      expect([back.disabled, forward.disabled]).toEqual([false, true]);
      act(() => back.focus());
      fireEvent.click(back);
      fireEvent.click(forward);
      expect(onWay.mock.calls).toEqual([["back"]]);
      expect(screen.getByRole("main").contains(document.activeElement)).toBe(true);
    });

    it("goes from the command line too, which shows the key", () => {
      const { onWay } = ways(false);
      fireEvent.keyDown(document.body, { key: ":" });
      const line = screen.getByRole("combobox");
      fireEvent.change(line, { target: { value: "back" } });
      expect(screen.getByRole("option", { name: /Go back to where you were/ }).textContent).toContain("Alt←");
      fireEvent.keyDown(line, { key: "Enter" });
      expect(onWay).toHaveBeenCalledWith("back");
    });
  });

  it("selects a session by clicking its row", () => {
    const onPick = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.click(screen.getByText("dotfiles"));
    expect(onPick).toHaveBeenCalledWith("b");
  });

  it("says there are no sessions yet, and starts one in a folder dropped there", () => {
    const onDropFolder = vi.fn();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onDropFolder, route: HOME });
    const empty = screen.getByRole("region", { name: "No sessions yet" });
    // One line under the title; the picture beside it is for the eye only.
    expect(empty.textContent).toBe("No sessions yetDrop a folder here to start one.");
    const folder = new File([], "kladler");
    fireEvent.dragOver(empty, { dataTransfer: { files: [folder] } });
    expect(empty.hasAttribute("data-over")).toBe(true);
    fireEvent.drop(empty, { dataTransfer: { files: [folder] } });
    expect(empty.hasAttribute("data-over")).toBe(false);
    expect(onDropFolder).toHaveBeenCalledWith(folder);
    cleanup();
    win(true, [entry("a", "kladler")]);
    expect(screen.queryByRole("region", { name: "No sessions yet" })).toBeNull();
  });

  it("leaves room for native traffic lights on a Mac and draws Mac-style traffic lights elsewhere", () => {
    win(true, []);
    expect(document.querySelector(".kd-titlebar")?.hasAttribute("data-inset")).toBe(true);
    expect(screen.queryByRole("group", { name: "Window controls" })).toBeNull();
    cleanup();

    const onWindowControl = vi.fn();
    win(false, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onWindowControl });
    const bar = document.querySelector(".kd-titlebar");
    expect(bar?.hasAttribute("data-inset")).toBe(false);
    const controls = screen.getByRole("group", { name: "Window controls" });
    expect(controls.hasAttribute("data-no-hints")).toBe(true);
    expect(controls.hasAttribute("data-unfocused")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Close window" }));
    fireEvent.click(screen.getByRole("button", { name: "Minimize window" }));
    fireEvent.click(screen.getByRole("button", { name: "Maximize window" }));
    expect(onWindowControl.mock.calls).toEqual([["close"], ["minimize"], ["maximize"]]);

    fireEvent.blur(window);
    expect(controls.hasAttribute("data-unfocused")).toBe(true);
    fireEvent.focus(window);
    expect(controls.hasAttribute("data-unfocused")).toBe(false);
  });
});

describe("a session row's right-click menu", () => {
  /** Two sessions with "a" shown; the menu opens on "b", the one that isn't. */
  function menuWin(over: Partial<Parameters<typeof Window>[0]> = {}, actions = rowActions()) {
    const onPick = vi.fn();
    const onPanes = vi.fn();
    const rows = oneRowEach([entry("a", "kladler"), { ...entry("b", "dotfiles"), done: true, stopped: true }]);
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows,
      onPick,
      onPanes,
      rowActions: actions,
      ...over,
    });
    return { onPick, onPanes, actions };
  }
  const rowNamed = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
  const open = (name: string) => fireEvent.contextMenu(rowNamed(name), { button: 2, clientX: 30, clientY: 40 });
  const choose = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${name}`) }));

  it("is headed by the row's own ring, name and folder, with each item's key", () => {
    menuWin();
    open("dotfiles");
    const menu = screen.getByRole("menu", { name: "dotfiles" });
    expect(within(menu).getByText("~/Projects/dotfiles")).toBeTruthy();
    const items = within(menu)
      .getAllByRole("menuitem")
      .map((i) => i.textContent);
    expect(items).toEqual([
      "New session in this folder⌥⌘N",
      "Rename⌘R",
      "Mark not done⌘D",
      "Hand off…⇧⌘H",
      "Run as phases…",
      "Back to CLI⇧⌘E",
      "Place in this workspace›",
      "Move to group›",
      "Pin workspace",
      "Move up⌥↑",
      "Move down⌥↓",
      "Archive⌘⌫",
    ]);
  });

  it("pins the row's workspace, and takes the pin off a pinned one, whose name starts with a pin", () => {
    const [a, b] = oneRowEach([entry("a", "kladler"), entry("b", "dotfiles")]);
    if (!a || !b) throw new Error("no rows");
    const { actions } = menuWin({ rows: [a, { ...b, pinned: 1 }] });
    open("kladler");
    choose("Pin workspace");
    expect(actions.pin).toHaveBeenLastCalledWith("a", true);
    expect(screen.getAllByRole("img", { name: "Pinned," })).toHaveLength(1);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Pinned,\s*dotfiles/ }), { button: 2 });
    choose("Unpin workspace");
    expect(actions.pin).toHaveBeenLastCalledWith("b", false);
  });

  it("acts on the right-clicked session, not the shown one, and doesn't show it", () => {
    const { onPick, actions } = menuWin();
    for (const [item, action] of [
      ["New session in this folder", actions.newIn],
      ["Rename", actions.rename],
      ["Mark not done", actions.markDone],
      ["Hand off", actions.handOff],
      ["Run as phases", actions.runPlan],
      ["Archive", actions.archive],
    ] as const) {
      open("dotfiles");
      choose(item);
      expect(action).toHaveBeenCalledExactlyOnceWith("b");
    }
    expect(onPick).not.toHaveBeenCalled();
  });

  it("has Run as phases off on a read-only session", () => {
    const { actions } = menuWin({ rows: oneRowEach([{ ...entry("a", "kladler"), readOnly: true }]) });
    open("kladler");
    expect(screen.getByRole("menuitem", { name: /^Run as phases/ }).getAttribute("aria-disabled")).toBe("true");
    choose("Run as phases");
    expect(actions.runPlan).not.toHaveBeenCalled();
  });

  it("has Hand off, Run as phases, and Back to CLI off on a coordinator, and blocks ⇧⌘E", () => {
    const { actions } = menuWin({ rows: oneRowEach([{ ...entry("a", "kladler"), coordinator: true }]) });
    fireEvent.keyDown(window, { key: "E", metaKey: true, shiftKey: true });
    expect(actions.backToCli).not.toHaveBeenCalled();
    open("kladler");
    for (const name of [/^Hand off/, /^Run as phases/, /^Back to CLI/])
      expect(screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")).toBe("true");
    choose("Run as phases");
    expect(actions.runPlan).not.toHaveBeenCalled();
    choose("Back to CLI");
    expect(actions.backToCli).not.toHaveBeenCalled();
  });

  it("has what needs a folder or a start off on a queued session, blocks ⌘D, and has no Review tab", () => {
    const queued = { ...entry("a", "kladler"), queued: true, starting: true, stopped: true };
    const go = vi.fn();
    const onHandOff = vi.fn();
    const onMarkDone = vi.fn();
    const { actions } = menuWin({ rows: oneRowEach([queued]), go, onHandOff, onMarkDone });
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    for (const key of ["R", "H"]) fireEvent.keyDown(window, { key, metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "d", metaKey: true });
    expect(go).not.toHaveBeenCalled();
    expect(onHandOff).not.toHaveBeenCalled();
    expect(onMarkDone).not.toHaveBeenCalled();
    open("kladler");
    for (const name of [/^Mark done/, /^Hand off/, /^Run as phases/, /^Back to CLI/])
      expect(screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")).toBe("true");
    choose("Archive");
    expect(actions.archive).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("names the session under its cloud session for where it is, and doesn't let it be dragged away", () => {
    const cloud = { ...entry("cloud-1", "CSV export"), cloud: true as const };
    const [top, here, other] = oneRowEach([cloud, entry("2", "CSV export"), entry("3", "Login")]);
    if (!top || !here || !other) throw new Error("three rows");
    menuWin({ rows: [top, { ...here, under: { row: top.id, name: "On this computer" } }, other] });
    const row = screen.getByRole("button", { name: /^On this computer/ });
    expect(row.textContent).toContain("⌘2");
    expect(row.closest(".kd-workspace")?.getAttribute("draggable")).toBeNull();
    expect(screen.getByRole("button", { name: /^Login/ }).closest("[draggable]")).not.toBeNull();
    // Its menu is the session's own.
    open("On this computer");
    expect(screen.getByRole("menuitem", { name: /^Mark done/ })).toBeTruthy();
  });

  it("offers Open on claude.ai, Bring home, and Remove the row (⌘⌫) on a cloud row, and wires ⌘⌫", () => {
    const cloud = { ...entry("cloud-1", "CSV export"), cloud: true as const, bringsHome: true as const };
    const route = routeTo({ view: "cloud", id: "cloud-1" });
    const { actions } = menuWin({ rows: oneRowEach([cloud]), route, behind: route });
    fireEvent.keyDown(document.body, { key: "Backspace", metaKey: true });
    expect(actions.archive).toHaveBeenCalledExactlyOnceWith("cloud-1");
    open("CSV export");
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Open on claude.ai",
      "Bring home",
      "Remove the row⌘⌫",
    ]);
    choose("Open on claude.ai");
    expect(actions.openCloud).toHaveBeenCalledExactlyOnceWith("cloud-1");
    open("CSV export");
    choose("Bring home");
    expect(actions.bringHome).toHaveBeenCalledExactlyOnceWith("cloud-1");
  });

  it("keeps Space m enabled on Coordinator and Home, and dimmed on Needs you and pull reviews", () => {
    const check = (over: Partial<Parameters<typeof Window>[0]>, disabled: boolean) => {
      cleanup();
      menuWin(over);
      fireEvent.keyDown(screen.getByRole("main"), { key: " " });
      const row = screen.getByText("Message box").closest("li");
      expect(row?.getAttribute("aria-disabled")).toBe(disabled ? "true" : null);
    };
    check({ rows: oneRowEach([{ ...entry("a", "kladler"), coordinator: true }]) }, false);
    check({ route: HOME, behind: HOME }, false);
    check({ route: NEEDS_YOU, behind: NEEDS_YOU }, true);
    check({ rows: oneRowEach([{ ...entry("a", "kladler"), pull: true }]) }, true);
  });

  it("marks the row of a session that started on a schedule with a clock", () => {
    menuWin({
      rows: oneRowEach([{ ...entry("a", "Read new crash reports"), scheduled: true }, entry("b", "kladler")]),
    });
    expect(rowNamed("Scheduled, ?Read new crash reports").querySelector("svg.kd-session-plan")).not.toBeNull();
    expect(rowNamed("kladler").querySelector("svg.kd-session-plan")).toBeNull();
  });

  it("outlines the row it is open on and leaves it unselected", () => {
    menuWin();
    open("dotfiles");
    expect(rowNamed("dotfiles").parentElement?.hasAttribute("data-open")).toBe(true);
    expect(rowNamed("kladler").parentElement?.hasAttribute("data-open")).toBe(false);
    expect(rowNamed("kladler").getAttribute("aria-current")).toBe("true");
    expect(rowNamed("dotfiles").getAttribute("aria-current")).toBeNull();
  });

  it("offers Back to CLI with its key, and off while the session isn't running", () => {
    const { actions } = menuWin();
    open("dotfiles");
    const back = screen.getByRole("menuitem", { name: /^Back to CLI/ });
    expect(back.textContent).toBe("Back to CLI⇧⌘E");
    expect(back.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(back);
    expect(actions.backToCli).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    open("kladler");
    choose("Back to CLI");
    expect(actions.backToCli).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("has Hand off off for a session that is starting", () => {
    const { actions } = menuWin({
      rows: oneRowEach([entry("a", "kladler"), { ...entry("b", "dotfiles"), starting: true }]),
    });
    open("dotfiles");
    const handOff = screen.getByRole("menuitem", { name: /^Hand off/ });
    expect(handOff.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(handOff);
    expect(actions.handOff).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    open("kladler");
    choose("Hand off");
    expect(actions.handOff).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("opens the diff since you looked from a row with something new: the shown row's button, and D on any", () => {
    const since = { added: 12, removed: 3, turns: 1, at: 0 };
    const rows = oneRowEach([
      { ...entry("a", "kladler"), since },
      { ...entry("b", "dotfiles"), since },
      entry("c", "notes"),
    ]);
    const { actions, onPick } = menuWin({ rows });
    // Only the shown row has the button; the others answer to D.
    const button = screen.getByRole("button", { name: /^Diff since I looked/ });
    expect(button.textContent).toBe("Diff since I lookedD");
    fireEvent.click(button);
    expect(actions.diffSince).toHaveBeenLastCalledWith("a");
    fireEvent.keyDown(rowNamed("dotfiles"), { key: "d" });
    expect(actions.diffSince).toHaveBeenLastCalledWith("b");
    // ⌘D marks done, and a row with nothing new has no diff to show.
    fireEvent.keyDown(rowNamed("dotfiles"), { key: "d", metaKey: true });
    fireEvent.keyDown(rowNamed("notes"), { key: "d" });
    expect(actions.diffSince).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("opens Review on the file from a row's conflict line, shown or not, and keeps a group's lines as words", () => {
    const clash = (id: string, name: string) => ({
      id,
      name,
      file: "needs-you.ts",
      path: "src/needs-you.ts",
      more: 0,
      parted: "1a",
    });
    const rows = oneRowEach([
      { ...entry("a", "kladler"), clashes: [clash("b", "dotfiles")] },
      { ...entry("b", "dotfiles"), clashes: [clash("a", "kladler")] },
    ]);
    const { actions, onPick } = menuWin({ rows });
    const line = screen.getByRole("button", { name: "Would conflict with kladler · needs-you.ts" });
    // Under its row, not in it: a button can't hold another. The row keeps the words for the rail, which has no room
    // under a row.
    expect(line.closest(".kd-session")).toBeNull();
    expect(line.closest(".kd-workspace")).toBe(rowNamed("dotfiles").closest(".kd-workspace"));
    expect(rowNamed("dotfiles").querySelector(".kd-session-clash")?.textContent).toBe(line.textContent);
    fireEvent.click(line);
    expect(actions.reviewClash).toHaveBeenCalledExactlyOnceWith("b", clash("a", "kladler"));
    expect(onPick).not.toHaveBeenCalled();
  });

  it("keeps the button off a plan's row while an earlier phase is shown, since the count is the newest phase's", () => {
    const since = { added: 12, removed: 3, turns: 1, at: 0 };
    const rows = oneRowEach([{ ...entry("a", "kladler"), since, earlierPhases: [entry("a0", "kladler")] }]);
    menuWin({ rows, route: onSession("a0") });
    expect(rowNamed("kladler").getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("button", { name: /^Diff since I looked/ })).toBeNull();
  });

  it("leaves D alone with Settings › Vim's Vim keys off, and shows no key for it", () => {
    const since = { added: 12, removed: 3, turns: 1, at: 0 };
    const rows = oneRowEach([{ ...entry("a", "kladler"), since }, entry("b", "dotfiles")]);
    const { actions } = menuWin({ rows, vim: { ...VIM, vimKeys: false } });
    fireEvent.keyDown(rowNamed("kladler"), { key: "d" });
    expect(actions.diffSince).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Diff since I looked/ }).textContent).toBe("Diff since I looked");
  });

  it("says where a session's branch lands from its row, with a check at where it does now", async () => {
    const landsOn = { branch: "fix", main: "main", to: "main", likely: ["release/2.4", "develop"] };
    const on = { ...entry("b", "dotfiles"), landsOn };
    const { actions } = menuWin({ rows: oneRowEach([entry("a", "kladler"), on]) });
    const lands = async () => {
      open("dotfiles");
      fireEvent.click(screen.getByRole("menuitem", { name: /^Lands on/ }));
      await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
    };
    await lands();
    const choices = screen.getAllByRole("menuitemradio");
    expect(choices.map((c) => [c.textContent, c.getAttribute("aria-checked")])).toEqual([
      ["main✓", "true"],
      ["release/2.4", "false"],
      ["develop", "false"],
      ["It isn’t merged anywhere", "false"],
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "release/2.4" }));
    expect(actions.landOn).toHaveBeenLastCalledWith("b", "fix", "release/2.4");
    await lands();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "It isn’t merged anywhere" }));
    expect(actions.landOn).toHaveBeenLastCalledWith("b", "fix", null);
    await lands();
    choose("Another branch…");
    expect(actions.pickTarget).toHaveBeenCalledExactlyOnceWith("b", "fix");
    // Nothing to choose, so no item that does nothing.
    open("kladler");
    expect(screen.queryByRole("menuitem", { name: /^Lands on/ })).toBeNull();
  });

  it("places the right-clicked session beside, below or as a tab of the shown one, as V, S and T do", async () => {
    const { onPanes } = menuWin();
    for (const [item, zone] of [
      ["Beside", "right"],
      ["Below", "bottom"],
      ["As a tab", "centre"],
    ] as const) {
      open("dotfiles");
      fireEvent.click(screen.getByRole("menuitem", { name: /^Place in this workspace/ }));
      await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
      choose(item);
      expect(onPanes).toHaveBeenLastCalledWith({ move: "b", to: { pane: "pa", zone } });
    }
  });

  it("starts a session in the shown session's folder with ⌥⌘N, or Ctrl+Alt+N off a Mac but not AltGr+N, and not with none shown", () => {
    const { actions } = menuWin();
    fireEvent.keyDown(window, { key: "˜", code: "KeyN", metaKey: true, altKey: true });
    fireEvent.keyDown(window, { key: "n", code: "KeyN", metaKey: true });
    fireEvent.keyDown(window, { key: "N", code: "KeyN", metaKey: true, altKey: true, shiftKey: true });
    expect(actions.newIn).toHaveBeenCalledExactlyOnceWith("a");
    cleanup();
    const off = menuWin({ mac: false });
    fireEvent.keyDown(window, { key: "n", code: "KeyN", ctrlKey: true, altKey: true });
    fireEvent.keyDown(window, { key: "ń", code: "KeyN", ctrlKey: true, altKey: true, modifierAltGraph: true });
    expect(off.actions.newIn).toHaveBeenCalledExactlyOnceWith("a");
    cleanup();
    const none = menuWin({ route: HOME });
    fireEvent.keyDown(window, { key: "˜", code: "KeyN", metaKey: true, altKey: true });
    expect(none.actions.newIn).not.toHaveBeenCalled();
  });
});

describe("the window's normal mode", () => {
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;

  it("puts focus in the view you pick: its target, else the view itself", () => {
    const { rerender } = render(shown(onSession("a"), <button type="button">elsewhere</button>));
    expect(document.activeElement).toBe(screen.getByRole("main"));
    rerender(
      shown(
        NEEDS_YOU,
        <button type="button" data-view-focus>
          open card
        </button>,
      ),
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "open card" }));
  });

  it("skips a target in a view that steps aside, and focuses one a view draws late", async () => {
    const late = (rows: boolean) => (
      <>
        <div hidden>
          <textarea data-view-focus aria-label="hidden box" />
        </div>
        {rows && (
          <button type="button" data-view-focus>
            first row
          </button>
        )}
      </>
    );
    const { rerender } = render(shown(onSession("a"), null));
    rerender(shown(HISTORY, late(false)));
    expect(document.activeElement).toBe(screen.getByRole("main"));
    rerender(shown(HISTORY, late(true)));
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first row" }));
  });

  it("stays on the view when it draws a message box, at once or late", async () => {
    const box = <textarea data-view-focus aria-label="Message Claude" />;
    const { rerender } = render(shown(onSession("a"), box));
    const main = screen.getByRole("main");
    expect(document.activeElement).toBe(main);
    rerender(shown(onSession("b"), null));
    rerender(shown(onSession("b"), box));
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(main);
    expect(mode()).toBe("NORMAL");
  });

  it("leaves focus in a message box that already has it when its view is shown", () => {
    const box = <textarea data-view-focus aria-label="Message Claude" />;
    const { rerender } = render(shown(onSession("a"), box));
    const field = screen.getByRole("textbox", { name: "Message Claude" });
    act(() => field.focus());
    rerender(shown(onSession("b"), box));
    expect(document.activeElement).toBe(field);
  });

  it("keeps focus on the view when Esc comes before the view draws its first row", async () => {
    const { rerender } = render(shown(onSession("a"), null));
    rerender(shown(HISTORY, null));
    const main = screen.getByRole("main");
    fireEvent.keyDown(main, { key: "Escape" });
    rerender(
      shown(
        HISTORY,
        <button type="button" data-view-focus>
          first row
        </button>,
      ),
    );
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(main);
  });

  it("puts focus in the shown session's pane, not a quiet pane beside it", () => {
    const { rerender } = render(shown(onSession("a"), null));
    rerender(
      shown(
        onSession("b"),
        <>
          <div data-quiet>
            <button type="button" data-view-focus>
              quiet card
            </button>
          </div>
          <div>
            <button type="button" data-view-focus>
              shown card
            </button>
          </div>
        </>,
      ),
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "shown card" }));
  });

  it("says INSERT while you type, and Esc leaves the field for the view's target, back in NORMAL", async () => {
    render(
      shown(
        HISTORY,
        <>
          <input aria-label="Search" />
          <button type="button" data-view-focus>
            first row
          </button>
        </>,
      ),
    );
    const search = screen.getByRole("textbox", { name: "Search" });
    act(() => search.focus());
    await act(() => Promise.resolve());
    expect(mode()).toBe("INSERT");
    fireEvent.keyDown(search, { key: "Escape" });
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first row" }));
    expect(mode()).toBe("NORMAL");
  });

  it("leaves the message box for the view itself, but not when the field used Esc or sits in a sheet", () => {
    render(
      shown(
        onSession("a"),
        <>
          <textarea data-view-focus aria-label="Message Claude" />
          <input aria-label="Comment" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} />
          <div role="dialog">
            <input aria-label="Sheet field" />
          </div>
        </>,
      ),
    );
    for (const name of ["Comment", "Sheet field"]) {
      const field = screen.getByRole("textbox", { name });
      act(() => field.focus());
      fireEvent.keyDown(field, { key: "Escape" });
      expect(document.activeElement).toBe(field);
    }
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    act(() => box.focus());
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("walks the sidebar with j/k and the arrows, to its ends with gg and G", () => {
    render(shown(onSession("a"), null));
    const nav = screen.getByRole("navigation", { name: "Sessions" });
    const row = (name: string) => within(nav).getByRole("button", { name: new RegExp(`^${name}`) });
    act(() => row("Needs you").focus());
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? window, { key });
    const at = () => document.activeElement?.textContent?.split("⌘")[0];
    press("j");
    expect(at()).toBe("Pulls⇧");
    press("ArrowDown");
    press("j");
    expect(at()).toBe("Library⇧");
    press("j");
    expect(at()).toBe("New session");
    press("j");
    expect(at()).toBe("kladler");
    press("k");
    press("k");
    press("k");
    press("ArrowUp");
    expect(at()).toBe("Pulls⇧");
    press("G");
    expect(at()).toBe("More");
    press("g");
    press("g");
    expect(at()).toBe("Needs you0");
  });

  it("leaves a key to the view that took it for itself, such as Needs you's J between cards", () => {
    render(
      shown(
        HISTORY,
        <ul data-nav-list=".row">
          <li>
            <button type="button" className="row">
              one
            </button>
          </li>
        </ul>,
      ),
    );
    const main = screen.getByRole("main");
    act(() => main.focus());
    // The view's own listener, as Needs you's, which comes first.
    const taken = (e: KeyboardEvent) => e.preventDefault();
    main.addEventListener("keydown", taken);
    fireEvent.keyDown(main, { key: "j" });
    main.removeEventListener("keydown", taken);
    expect(document.activeElement).toBe(main);
  });

  it("goes from the view itself to its list's first row, and leaves keys typed in a field alone", () => {
    render(
      shown(
        HISTORY,
        <>
          <input aria-label="Search" />
          <ul data-nav-list=".row">
            <li>
              <button type="button" className="row">
                one
              </button>
            </li>
            <li>
              <button type="button" className="row" disabled>
                busy
              </button>
            </li>
            <li>
              <button type="button" className="row">
                two
              </button>
            </li>
          </ul>
        </>,
      ),
    );
    const search = screen.getByRole("textbox", { name: "Search" });
    act(() => search.focus());
    expect(fireEvent.keyDown(search, { key: "j" })).toBe(true);
    act(() => screen.getByRole("main").focus());
    fireEvent.keyDown(screen.getByRole("main"), { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "one" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "one" }), { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "two" }));
  });
});

describe("the Space leader", () => {
  /** The window on session a, with `view` in its main region and `over` for its props. */
  function leaderWin(view: ReactNode, over: Partial<Parameters<typeof Window>[0]> = {}, vim = VIM) {
    const props = {
      go: vi.fn(),
      onPick: vi.fn(),
      onShortcuts: vi.fn(),
      onSettings: vi.fn(),
      onTour: vi.fn(),
      onSetup: vi.fn(),
      tourCrumb: "",
      clear: { count: () => 0, open: vi.fn() },
      onFeedback: vi.fn(),
      onTheme: vi.fn(),
      onZoom: vi.fn(),
    };
    render(
      <Window
        pullsCrumb={null}
        zen={null}
        mac={true}
        rows={oneRowEach([entry("a", "kladler"), entry("b", "dotfiles")])}
        waiting={0}
        pulls={0}
        work={0}
        workStatus=""
        workCrumb={null}
        pullsStatus={null}
        onNext={vi.fn()}
        onWay={() => false}
        ways={{ back: false, forward: false }}
        onSideButton={() => () => undefined}
        onNew={vi.fn()}
        onLibrary={vi.fn()}
        onPalette={vi.fn()}
        onRename={vi.fn()}
        onMarkDone={vi.fn()}
        onArchive={vi.fn()}
        onHandOff={vi.fn()}
        onPanes={vi.fn()}
        rowActions={rowActions()}
        route={onSession("a")}
        behind={onSession("a")}
        meters={null}
        setup={null}
        scheduled={null}
        newerBuild={null}
        banner={null}
        onDropFolder={vi.fn()}
        notice={null}
        onNotice={vi.fn()}
        vim={vim}
        messages={[]}
        {...props}
        {...over}
      >
        {view}
      </Window>,
    );
    return props;
  }
  const press = (key: string, at: Element = document.activeElement ?? document.body) => fireEvent.keyDown(at, { key });
  const panel = () => screen.queryByRole("dialog", { name: "Space: what comes next" });
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;

  it("opens on Space in normal mode, says SPACE, and the next key alone acts and closes it", () => {
    const props = leaderWin(null);
    // The view's own single keys (Needs you's S, vc's) listen on the window too; the leader's key never reaches them.
    const view = vi.fn();
    window.addEventListener("keydown", view);
    press(" ", screen.getByRole("main"));
    expect([panel() !== null, mode()]).toEqual([true, "SPACE"]);
    expect(
      within(panel() as HTMLElement)
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["Go to", "Session", "Window", "More"]);
    view.mockClear();
    press("n");
    expect([props.go.mock.calls, view.mock.calls.length, panel(), mode()]).toEqual([
      [[{ view: "needs-you" }]],
      0,
      null,
      "NORMAL",
    ]);
    press(" ");
    press("2");
    press(" ");
    press("Shift");
    press("?");
    press(" ");
    press(",");
    press(" ");
    press("f");
    window.removeEventListener("keydown", view);
    expect(props.onPick.mock.calls.at(-1)).toEqual(["b"]);
    expect([props.onShortcuts, props.onSettings, props.onFeedback].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("waits Settings › Vim's pause before it shows the panel, and a key typed sooner acts without it", () => {
    vi.useFakeTimers();
    try {
      const props = leaderWin(null, {}, { ...VIM, leaderPause: 400 });
      press(" ", screen.getByRole("main"));
      expect([panel(), mode()]).toEqual([null, "SPACE"]);
      act(() => vi.advanceTimersByTime(399));
      expect(panel()).toBeNull();
      press("n");
      expect([props.go.mock.calls, mode()]).toEqual([[[{ view: "needs-you" }]], "NORMAL"]);
      act(() => vi.advanceTimersByTime(400));
      expect(panel()).toBeNull();
      press(" ", screen.getByRole("main"));
      act(() => vi.advanceTimersByTime(400));
      expect(panel()).not.toBeNull();
      press("2");
      expect([props.onPick.mock.calls.at(-1), panel()]).toEqual([["b"], null]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes on Esc, a key it doesn't list or a click outside, without acting", () => {
    const props = leaderWin(<button type="button">elsewhere</button>);
    for (const close of [
      () => press("Escape"),
      () => press("x"),
      () => fireEvent.pointerDown(screen.getByText("elsewhere")),
    ]) {
      press(" ", screen.getByRole("main"));
      expect(panel()).not.toBeNull();
      close();
      expect(panel()).toBeNull();
    }
    expect([props.go, props.onPick].map((f) => f.mock.calls.length)).toEqual([0, 0]);
  });

  it("stays open while Space is held, and takes a letter the same with Caps Lock on", () => {
    const props = leaderWin(null);
    const main = screen.getByRole("main");
    press(" ", main);
    fireEvent.keyDown(main, { key: " ", repeat: true });
    expect(panel()).not.toBeNull();
    press("N");
    expect([props.go.mock.calls, panel()]).toEqual([[[{ view: "needs-you" }]], null]);
  });

  it("leaves Space to a text field, a checkbox and a sheet", () => {
    leaderWin(
      <>
        <textarea aria-label="Message Claude" />
        <input type="checkbox" aria-label="Viewed" />
        <div role="dialog">
          <button type="button">In the sheet</button>
        </div>
      </>,
    );
    for (const at of [
      screen.getByRole("textbox", { name: "Message Claude" }),
      screen.getByRole("checkbox", { name: "Viewed" }),
      screen.getByRole("button", { name: "In the sheet" }),
    ]) {
      expect(press(" ", at)).toBe(true);
      expect(panel()).toBeNull();
    }
  });

  it("leaves Space to an open sheet when focus has slipped out of it onto the window", () => {
    leaderWin(null);
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    document.body.append(sheet);
    expect(press(" ", screen.getByRole("main"))).toBe(true);
    sheet.remove();
    expect(panel()).toBeNull();
  });

  it("leaves Space to menus, menu items, and listboxes", () => {
    leaderWin(
      <>
        <div role="menu">
          <button type="button" role="menuitem">
            Open
          </button>
        </div>
        <div role="listbox" aria-label="Items">
          <div role="option" tabIndex={0} aria-selected="false">
            First
          </div>
        </div>
      </>,
    );
    for (const at of [screen.getByRole("menuitem", { name: "Open" }), screen.getByRole("option", { name: "First" })]) {
      expect(press(" ", at)).toBe(true);
      expect(panel()).toBeNull();
    }
  });

  it("closes when the window loses focus, so the first key back isn't the leader's", () => {
    const props = leaderWin(null);
    press(" ", screen.getByRole("main"));
    fireEvent.blur(window);
    expect(panel()).toBeNull();
    press("n");
    expect([props.go, props.onPick].map((f) => f.mock.calls.length)).toEqual([0, 0]);
  });

  it("moves focus a pane left or right with h and l, and m goes to the message box", () => {
    leaderWin(
      <>
        <div className="rail">
          <textarea className="kd-composer-box" aria-label="Message Claude" data-view-focus defaultValue="draft" />
        </div>
        <div className="pane">
          <button type="button">Split</button>
        </div>
      </>,
    );
    const leader = (key: string) => {
      press(" ");
      press(key);
    };
    // In the message box Space is typed; Esc leaves it for the view, which still counts as the chat's pane.
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    act(() => box.focus());
    expect(press(" ")).toBe(true);
    press("Escape");
    leader("l");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Split" }));
    leader("l");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Split" }));
    leader("h");
    expect(document.activeElement).toBe(box);
    press("Escape");
    leader("h");
    expect(document.activeElement?.textContent).toMatch(/^kladler/);
    leader("m");
    expect([document.activeElement, (box as HTMLTextAreaElement).selectionStart]).toEqual([box, 5]);
  });

  it("moves focus between Settings' sections and its rows with h and l", () => {
    leaderWin(
      <div className="kd-settings">
        <nav className="kd-settings-nav">
          <button type="button" aria-current="page">
            Vim
          </button>
        </nav>
        <div className="kd-settings-main">
          <button type="button">Wrap</button>
        </div>
      </div>,
      { route: moved(onSession("a"), { view: "settings" }) },
    );
    const to = (key: string) => {
      press(" ");
      press(key);
      return document.activeElement?.textContent;
    };
    expect([to("h"), to("l"), to("l"), to("h")]).toEqual(["Vim", "Wrap", "Wrap", "Vim"]);
  });

  it("asks the shown session's subagents to open, and dims the session's keys while none is shown", () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_SUBAGENTS, opened);
    leaderWin(null);
    press(" ", screen.getByRole("main"));
    press("a");
    expect(opened).toHaveBeenCalledOnce();
    cleanup();
    leaderWin(null, { route: NEEDS_YOU });
    press(" ", screen.getByRole("main"));
    press("a");
    window.removeEventListener(OPEN_SUBAGENTS, opened);
    expect(opened).toHaveBeenCalledOnce();
    press(" ", screen.getByRole("main"));
    const off = within(panel() as HTMLElement)
      .getAllByRole("listitem")
      .filter((r) => r.getAttribute("aria-disabled") === "true")
      .map((r) => r.textContent?.slice(0, 1));
    expect(off).toEqual(["r", "a", "v", "c", "m", "w", "z"]);
  });

  it("says how the pipelines do in the title bar, but not in zen mode", () => {
    const pipelines = <button type="button">2 failed</button>;
    const shown = (zen: string | null) => {
      win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        zen,
        pipelines,
      });
      const there = screen.queryByRole("button", { name: "2 failed" });
      cleanup();
      return there !== null;
    };
    expect([shown(null), shown("2 of 7")]).toEqual([true, false]);
  });

  it("asks the open pull request's review for zen mode, which hides the sidebar, and does nothing while none is open", () => {
    const zen = vi.fn();
    window.addEventListener(TOGGLE_ZEN, zen);
    onTestFinished(() => window.removeEventListener(TOGGLE_ZEN, zen));
    leaderWin(null, { route: PULLS });
    press(" ", screen.getByRole("main"));
    press("z");
    expect(zen).not.toHaveBeenCalled();
    cleanup();
    leaderWin(null, { route: PULLS, zen: false });
    expect(document.querySelector(".kd-window")?.getAttribute("data-zen")).toBe("false");
    press(" ", screen.getByRole("main"));
    expect(
      within(panel() as HTMLElement)
        .getByText("Zen mode")
        .closest("li")
        ?.hasAttribute("aria-disabled"),
    ).toBe(false);
    press("z");
    expect(zen).toHaveBeenCalledOnce();
    cleanup();
    leaderWin(null, { route: PULLS, zen: "change 1 of 2", pullsStatus: "Reviewing !1482" });
    expect(document.querySelector(".kd-window")?.getAttribute("data-zen")).toBe("true");
    // Where you are and the way out stand in the title bar, and the review's keys at the foot in the words' place.
    expect(screen.getByText("change 1 of 2")).toBeTruthy();
    expect(screen.queryByText("Reviewing !1482")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Leave zen/ }));
    expect(zen).toHaveBeenCalledTimes(2);
    cleanup();
    // What went wrong is still said.
    leaderWin(null, { route: PULLS, zen: "change 1 of 2", notice: "Couldn't save" });
    expect(screen.getByText("Couldn't save")).toBeTruthy();
  });
});

describe("hints", () => {
  // jsdom lays nothing out; hints label only what is on screen, so every element gets a box inside the window.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 40, 20));
  });
  afterEach(() => vi.restoreAllMocks());

  function hintWin(view: ReactNode, vim = VIM) {
    const onPick = vi.fn();
    const onFeedback = vi.fn();
    render(
      <Window
        pullsCrumb={null}
        zen={null}
        mac={true}
        rows={oneRowEach([entry("a", "kladler")])}
        waiting={0}
        pulls={0}
        work={0}
        workStatus=""
        workCrumb={null}
        pullsStatus={null}
        go={vi.fn()}
        onNext={vi.fn()}
        onWay={() => false}
        ways={{ back: false, forward: false }}
        onSideButton={() => () => undefined}
        onNew={vi.fn()}
        onLibrary={vi.fn()}
        onShortcuts={vi.fn()}
        onPalette={vi.fn()}
        onRename={vi.fn()}
        onMarkDone={vi.fn()}
        onArchive={vi.fn()}
        onHandOff={vi.fn()}
        onPanes={vi.fn()}
        rowActions={rowActions()}
        route={onSession("a")}
        behind={onSession("a")}
        meters={null}
        setup={null}
        scheduled={null}
        newerBuild={null}
        banner={null}
        onPick={onPick}
        onTheme={vi.fn()}
        onZoom={vi.fn()}
        onSettings={vi.fn()}
        onTour={vi.fn()}
        onSetup={vi.fn()}
        tourCrumb=""
        clear={{ count: () => 0, open: () => undefined }}
        onFeedback={onFeedback}
        onDropFolder={vi.fn()}
        notice={null}
        onNotice={vi.fn()}
        vim={vim}
        messages={[]}
      >
        {view}
      </Window>,
    );
    return { onPick, onFeedback };
  }
  const press = (key: string, at: Element = document.activeElement ?? document.body) => fireEvent.keyDown(at, { key });
  const labels = () => [...document.querySelectorAll(".kd-hint")].map((h) => h.textContent);
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;

  it("press a button in a drawing, which is SVG and has no click of its own", () => {
    vi.spyOn(SVGElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 40, 20));
    const onClick = vi.fn();
    hintWin(
      <div role="dialog" aria-label="sheet">
        <svg>
          <title>Shelves</title>
          {/* biome-ignore lint/a11y/useSemanticElements: a drawing's button is SVG */}
          <g role="button" tabIndex={0} aria-label="Shelf 4" onClick={onClick} />
        </svg>
      </div>,
    );
    press("f", screen.getByRole("main"));
    press("a");
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("labels what can be clicked in the open sheet only, says HINTS, and typing a label clicks it", () => {
    const clicks = vi.fn();
    hintWin(
      <div role="dialog" aria-label="sheet">
        <button type="button" onClick={() => clicks("one")}>
          one
        </button>
        <div hidden>
          <button type="button" onClick={() => clicks("hidden")}>
            hidden
          </button>
        </div>
        <button type="button" onClick={() => clicks("two")}>
          two
        </button>
      </div>,
    );
    press("f", screen.getByRole("main"));
    expect([labels(), mode()]).toEqual([["a", "s"], "HINTS"]);
    press("S");
    expect([clicks.mock.calls, labels(), mode()]).toEqual([[["two"]], [], "NORMAL"]);
  });

  it("leaves the key after Space to the leader while help is on", () => {
    hintWin(<p>view</p>, { ...VIM, leaderPause: 400 });
    fireEvent.click(screen.getByRole("button", { name: /help/ }));
    expect(mode()).toBe("HELP");
    press(" ", screen.getByRole("main"));
    press("Escape");
    expect(mode()).toBe("HELP");
    press("Escape");
    expect(mode()).toBe("NORMAL");
  });

  it("says HELP while the parts of a view explain themselves", () => {
    hintWin(<p>view</p>);
    act(() => toggleHelp());
    expect(mode()).toBe("HELP");
    act(() => toggleHelp());
    expect(mode()).toBe("NORMAL");
  });

  it("labels a radio button of under a pixel, as a zoomed window draws one that its label stands for", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 0.99, 0.99));
    hintWin(
      <div role="dialog" aria-label="sheet">
        <input type="radio" aria-label="approve" />
      </div>,
    );
    press("f", screen.getByRole("main"));
    expect(labels()).toEqual(["a"]);
  });

  it("skips aria-hidden controls and stays closed on defaultPrevented or when a menu is open", () => {
    hintWin(
      <div role="dialog" aria-label="sheet">
        <button type="button">visible</button>
        <div aria-hidden="true">
          <button type="button">ghost</button>
        </div>
      </div>,
    );
    const canceled = new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true });
    canceled.preventDefault();
    screen.getByRole("main").dispatchEvent(canceled);
    expect(labels()).toEqual([]);
    press("f", screen.getByRole("main"));
    expect(labels()).toEqual(["a"]);
    press("Escape");
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    press("f", screen.getByRole("main"));
    menu.remove();
    expect(labels()).toEqual([]);
  });

  it("labels the whole window without a sheet, and a session row's label picks it", () => {
    const { onPick } = hintWin(<p>stage</p>);
    press("f", screen.getByRole("main"));
    expect(labels().length).toBeGreaterThan(3);
    const row = screen.getByRole("button", { name: /kladler/ });
    const at = [...document.querySelectorAll<HTMLElement>("button:enabled, a[href]")].filter(
      (b) => !b.closest("[hidden]"),
    );
    press(labels()[at.indexOf(row)] ?? "");
    expect(onPick).toHaveBeenCalledWith("a");
  });

  it("skips the non-Mac traffic-light controls so pressing f then a never closes the window", () => {
    const onWindowControl = vi.fn();
    const onPalette = vi.fn();
    win(false, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), onPalette, vi.fn(), vi.fn(), {
      route: HOME,
      onWindowControl,
    });
    press("f", screen.getByRole("main"));
    press("a");
    expect(onWindowControl).not.toHaveBeenCalled();
    expect(onPalette).toHaveBeenCalledOnce();
  });

  it("gives two letters each past 26, narrows as you type, and Backspace takes a letter back", () => {
    const clicks = vi.fn();
    hintWin(
      <div role="dialog" aria-label="sheet">
        {Array.from({ length: 30 }, (_, i) => String(i)).map((n) => (
          <button key={n} type="button" onClick={() => clicks(Number(n))}>
            {n}
          </button>
        ))}
      </div>,
    );
    press("f", screen.getByRole("main"));
    expect(labels().slice(0, 3)).toEqual(["aa", "as", "ad"]);
    press("s");
    // Labels starting with s: the 27th to the 30th, with the typed s taken off.
    expect(labels()).toEqual(["a", "s", "d", "f"]);
    press("Backspace");
    expect(labels()).toHaveLength(30);
    press("a");
    press("s");
    expect(clicks.mock.calls).toEqual([[1]]);
  });

  it("closes on Esc, a key no label starts with or a click, without clicking", () => {
    const clicks = vi.fn();
    hintWin(
      <div role="dialog" aria-label="sheet">
        <button type="button" onClick={clicks}>
          one
        </button>
      </div>,
    );
    // The chat scrolling itself as a reply streams in leaves them; the user's own wheel closes them.
    press("f", screen.getByRole("main"));
    fireEvent.scroll(screen.getByRole("main"));
    expect(labels()).toEqual(["a"]);
    press("Escape");
    const closers = [() => press("Escape"), () => press("x"), () => fireEvent.pointerDown(document.body)];
    for (const close of [...closers, () => fireEvent.wheel(document.body)]) {
      press("f", screen.getByRole("main"));
      expect(labels()).toEqual(["a"]);
      close();
      expect(labels()).toEqual([]);
    }
    expect(clicks).not.toHaveBeenCalled();
  });

  it("leaves f to a text field and to Space f, and Space under hints is not the leader's", () => {
    const { onFeedback } = hintWin(<textarea aria-label="box" />);
    press("f", screen.getByRole("textbox", { name: "box" }));
    expect(labels()).toEqual([]);
    press(" ", screen.getByRole("main"));
    press("f");
    expect([onFeedback.mock.calls.length, labels()]).toEqual([1, []]);
    press("f", screen.getByRole("main"));
    press(" ");
    expect([labels(), screen.queryByRole("dialog", { name: "Space: what comes next" })]).toEqual([[], null]);
  });
});

describe("the command line", () => {
  const SESSIONS = [entry("c", "kladler-old"), entry("a", "kladler"), entry("b", "dotfiles")];
  function lineWin(view: ReactNode = <button type="button">elsewhere</button>, vim = VIM) {
    const props = {
      onPick: vi.fn(),
      onSettings: vi.fn(),
      onTheme: vi.fn(),
      onZoom: vi.fn(),
      onPanes: vi.fn(),
      go: vi.fn(),
    };
    const win = (sessions: SessionEntry[]) => (
      <Window
        pullsCrumb={null}
        zen={null}
        mac={true}
        rows={oneRowEach(sessions)}
        waiting={0}
        pulls={0}
        work={0}
        workStatus=""
        workCrumb={null}
        pullsStatus={null}
        onNext={vi.fn()}
        onWay={() => false}
        ways={{ back: false, forward: false }}
        onSideButton={() => () => undefined}
        onNew={vi.fn()}
        onLibrary={vi.fn()}
        onTour={vi.fn()}
        onSetup={vi.fn()}
        tourCrumb=""
        onShortcuts={vi.fn()}
        onPalette={vi.fn()}
        onRename={vi.fn()}
        onMarkDone={vi.fn()}
        onArchive={vi.fn()}
        onHandOff={vi.fn()}
        rowActions={rowActions()}
        route={onSession("a")}
        behind={onSession("a")}
        meters={null}
        setup={null}
        scheduled={null}
        newerBuild={null}
        banner={null}
        clear={{ count: () => 0, open: () => undefined }}
        onFeedback={vi.fn()}
        onDropFolder={vi.fn()}
        notice={null}
        onNotice={vi.fn()}
        vim={vim}
        messages={[]}
        {...props}
      >
        {view}
      </Window>
    );
    const { rerender } = render(win(SESSIONS));
    return { ...props, sessionsNow: (sessions: SessionEntry[]) => rerender(win(sessions)) };
  }
  const line = () => screen.queryByRole("combobox", { name: "Command" });
  const rows = () => screen.queryAllByRole("option").map((o) => o.textContent);
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;
  const typeLine = (text: string) => fireEvent.change(line() as HTMLElement, { target: { value: text } });
  const key = (k: string) => fireEvent.keyDown(line() as HTMLElement, { key: k });

  it("opens on : at the status bar, says COMMAND, lists what starts with what you type, and runs it on ↵", () => {
    const props = lineWin();
    const from = screen.getByRole("button", { name: "elsewhere" });
    from.focus();
    fireEvent.keyDown(from, { key: ":" });
    expect([document.activeElement, mode()]).toEqual([line(), "COMMAND"]);
    typeLine("se");
    expect([...document.querySelectorAll(".kd-cmd-name")].map((n) => n.textContent)).toEqual([
      ":session",
      ":settings",
      ":setup",
      ":search",
      ":send-feedback",
    ]);
    key("ArrowDown");
    key("Enter");
    expect([props.onSettings.mock.calls.length, line(), mode(), document.activeElement]).toEqual([
      1,
      null,
      "NORMAL",
      from,
    ]);
  });

  it("keeps the picked row in sight, and picked while the list changes under it, and wraps with Wrap at the ends", () => {
    const seen: string[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this.id);
    });
    const win = lineWin(undefined, { ...VIM, listWrap: true });
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    const picked = () => screen.getByRole("option", { selected: true });
    const shown = () => [
      picked().querySelector(".kd-cmd-name")?.textContent,
      line()?.getAttribute("aria-activedescendant"),
    ];
    // The list opens with its first row picked and in sight.
    expect([seen.at(-1), scrolled.mock.lastCall]).toEqual([picked().id, [{ block: "nearest" }]]);
    for (let i = 1; i < rows().length; i++) key("ArrowDown");
    const last = screen.getAllByRole("option").at(-1);
    expect([picked(), seen.at(-1), line()?.getAttribute("aria-activedescendant")]).toEqual([last, last?.id, last?.id]);
    key("ArrowDown");
    expect(picked()).toBe(screen.getAllByRole("option")[0]);
    key("ArrowUp");
    expect(picked()).toBe(screen.getAllByRole("option").at(-1));
    // Typing picks the best match, so ↵ runs what the text narrowed to.
    typeLine("session ");
    key("ArrowDown");
    expect(shown()).toEqual([":session kladler", picked().id]);
    typeLine("session k");
    expect(shown()[0]).toBe(":session kladler-old");
    key("ArrowDown");
    // A session that comes along moves the picked row down; it stays picked, and in sight.
    win.sessionsNow([entry("d", "kladler-new"), ...SESSIONS]);
    expect([shown(), seen.at(-1)]).toEqual([[":session kladler", picked().id], picked().id]);
    // Gone: the best match is picked.
    win.sessionsNow(SESSIONS.filter((s) => s.id !== "a"));
    expect(shown()[0]).toBe(":session kladler-old");
    scrolled.mockRestore();
  });

  it("stops at the ends with Wrap at the ends off", () => {
    lineWin();
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("se");
    key("ArrowUp");
    expect(screen.getByRole("option", { selected: true })).toBe(screen.getAllByRole("option")[0]);
    for (let i = 0; i < 10; i++) key("ArrowDown");
    expect(screen.getByRole("option", { selected: true })).toBe(screen.getAllByRole("option").at(-1));
  });

  it("completes with Tab, and :session goes to the session whose name holds what follows", () => {
    const props = lineWin();
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("ses");
    key("Tab");
    expect((line() as HTMLInputElement).value).toBe("session ");
    typeLine("session DOT");
    expect(rows()).toEqual([":session dotfiles"]);
    key("Enter");
    expect(props.onPick).toHaveBeenCalledWith("b");
    // A whole name wins over an earlier session that only holds it.
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("session kladler");
    key("Enter");
    expect(props.onPick).toHaveBeenLastCalledWith("a");
  });

  it("matches commands and sessions fuzzily, by runs and word starts, as the palette does", () => {
    const props = lineWin();
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("ny");
    expect(document.querySelector(".kd-cmd-name")?.textContent).toBe(":needs-you");
    typeLine("session ko");
    expect(rows()).toEqual([":session kladler-old"]);
    key("Enter");
    expect(props.onPick).toHaveBeenCalledWith("c");
  });

  it("stays closed on defaultPrevented or when a menu or dialog is open, and ViewMenu stops non-modifier keys", async () => {
    lineWin();
    const canceled = new KeyboardEvent("keydown", { key: ":", bubbles: true, cancelable: true });
    canceled.preventDefault();
    screen.getByRole("main").dispatchEvent(canceled);
    expect(line()).toBeNull();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    menu.remove();
    expect(line()).toBeNull();
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    document.body.append(sheet);
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    sheet.remove();
    expect(line()).toBeNull();

    // ViewMenu stops non-modifier keys while letting modifier shortcuts bubble.
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    const viewMenu = await screen.findByRole("menu", { name: "List view" });
    const seen = vi.fn();
    const onSeen = (e: KeyboardEvent) => seen(e.key);
    document.addEventListener("keydown", onSeen);
    fireEvent.keyDown(viewMenu, { key: "j" });
    fireEvent.keyDown(viewMenu, { key: "k", ctrlKey: true });
    document.removeEventListener("keydown", onSeen);
    expect(seen.mock.calls).toEqual([["k"]]);
  });

  it("says why on ↵ when nothing runs, and Esc closes without running", () => {
    const props = lineWin();
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("xyz");
    key("Enter");
    expect(screen.getByRole("alert").textContent).toBe('No command "xyz"');
    typeLine("session nowhere");
    key("Enter");
    expect(screen.getByRole("alert").textContent).toBe('No session named "nowhere"');
    key("Escape");
    expect([line(), props.onPick.mock.calls]).toEqual([null, []]);
  });

  it("opens on : from a view that keeps its keys from bubbling, and on a : a screen passes up to the window", () => {
    // Space : opened the line where a plain : didn't (issue 311): a listener on the way that stops the key must not
    // keep it from the line, as it can't keep it from the leader.
    lineWin(
      // biome-ignore lint/a11y/noStaticElementInteractions: a stand-in for a view that handles its own keys.
      <div onKeyDown={(e) => e.stopPropagation()}>
        <button type="button">row</button>
      </div>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "row" }), { key: ":", code: "Period", shiftKey: true });
    expect(line()).not.toBeNull();
    key("Escape");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: ":", shiftKey: true }));
    });
    expect(line()).not.toBeNull();
  });

  it("opens on a : typed with Option, as Swerty on a Mac types it, but not with ⌘ or Ctrl", () => {
    lineWin();
    const from = screen.getByRole("button", { name: "elsewhere" });
    fireEvent.keyDown(from, { key: ":", code: "Period", metaKey: true });
    fireEvent.keyDown(from, { key: ":", code: "Period", ctrlKey: true });
    expect(line()).toBeNull();
    fireEvent.keyDown(from, { key: ":", code: "Period", shiftKey: true, altKey: true });
    expect(line()).not.toBeNull();
  });

  it("leaves : to a text field, and Space : opens it", () => {
    const props = lineWin(<textarea aria-label="box" />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "box" }), { key: ":" });
    expect(line()).toBeNull();
    fireEvent.keyDown(screen.getByRole("main"), { key: " " });
    fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
    typeLine("theme");
    key("Enter");
    expect(props.onTheme).toHaveBeenCalledTimes(1);
  });

  it("runs :zoom-in, :zoom-out, :zoom-reset, :maximize-pane, :maximize-beside, :surface-pin, :surface-unpin, and :history", () => {
    const props = lineWin();
    const run = (cmd: string) => {
      fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
      typeLine(cmd);
      key("Enter");
    };
    run("zoom-in");
    run("zoom-out");
    run("zoom-reset");
    expect(props.onZoom.mock.calls).toEqual([["in"], ["out"], ["reset"]]);
    run("maximize-pane");
    run("maximize-beside");
    expect(props.onPanes.mock.calls).toEqual([[{ maximize: "pane" }], [{ maximize: "beside" }]]);
    run("history");
    expect(props.go).toHaveBeenCalledWith({ view: "history" });
    for (const cmd of ["surface-pin", "surface-unpin"]) {
      fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
      typeLine(cmd);
      expect(rows().some((r) => r?.startsWith(`:${cmd}`))).toBe(true);
      key("Escape");
    }
  });
});

/** Types `key` into `field` at `at` ms as a browser would: the key goes down, then, unless taken, its letter goes in. */
function typeAt(field: HTMLInputElement | HTMLTextAreaElement, key: string, at: number, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, "timeStamp", { value: at });
  act(() => {
    field.dispatchEvent(e);
    if (e.defaultPrevented || key.length !== 1 || init.ctrlKey) return;
    field.setRangeText(key, field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** A message box whose text lives in React state, as the composer's does. */
function MessageBox() {
  const [text, setText] = useState("");
  return (
    <>
      <textarea data-view-focus aria-label="Message Claude" value={text} onChange={(e) => setText(e.target.value)} />
      <output aria-label="Draft">{text}</output>
    </>
  );
}

describe("Settings › Vim in the window", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 40, 20));
  });
  afterEach(() => vi.restoreAllMocks());

  const withVim = (vim: Partial<typeof VIM>) =>
    win(
      true,
      [entry("a", "kladler"), entry("b", "dotfiles")],
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      {
        vim: { ...VIM, ...vim },
      },
    );
  const press = (key: string, at: Element = document.activeElement ?? document.body) => fireEvent.keyDown(at, { key });
  const rows = () => [...document.querySelectorAll<HTMLElement>(".kd-sidebar-entry, .kd-session")];
  const chip = () => screen.queryByTitle(/Keyboard mode/);
  const labels = () => [...document.querySelectorAll(".kd-hint")].map((h) => h.textContent);

  it("moves focus a pane with a bare h or l on Always, and leaves them alone After Space, in a field or to a view", () => {
    const view = (
      <>
        <div className="rail">
          <textarea className="kd-composer-box" aria-label="Message Claude" data-view-focus />
        </div>
        <div className="pane">
          <button type="button">Split</button>
        </div>
      </>
    );
    const { rerender } = render(shown(onSession("a"), view));
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    const split = screen.getByRole("button", { name: "Split" });
    act(() => split.focus());
    press("h");
    expect(document.activeElement).toBe(split);
    rerender(shown(onSession("a"), view, { ...VIM, hlPanes: "always" }));
    act(() => split.focus());
    press("h");
    expect(document.activeElement).toBe(box);
    // In the message box h is typed, not a move.
    expect(press("l")).toBe(true);
    expect(document.activeElement).toBe(box);
    press("Escape");
    press("l");
    expect(document.activeElement).toBe(split);
    // A view that uses l itself, as vc's Live pane key does, keeps it.
    const live = (e: KeyboardEvent) => e.key === "l" && e.preventDefault();
    document.addEventListener("keydown", live);
    press("h");
    press("l");
    document.removeEventListener("keydown", live);
    expect(document.activeElement).toBe(box);
    rerender(shown(onSession("a"), view, { ...VIM, hlPanes: "always", vimKeys: false }));
    act(() => split.focus());
    press("h");
    expect(document.activeElement).toBe(split);
  });

  it("opens the leader, hints and the command line on the keys the key map binds, and not on the old ones", () => {
    bindKeys({ leader: ",", hints: "T", command: ";" });
    withVim({});
    const main = screen.getByRole("main");
    for (const key of [" ", "f", ":"]) press(key, main);
    expect([screen.queryByRole("dialog"), labels(), screen.queryByRole("combobox")]).toEqual([null, [], null]);
    press(",", main);
    const panel = screen.getByRole("dialog", { name: ",: what comes next" });
    expect(within(panel).getAllByText(",").length).toBeGreaterThan(0);
    press("Escape");
    press("t", main);
    expect(labels().length).toBeGreaterThan(0);
    press("Escape");
    press(";", main);
    expect(screen.getByRole("combobox")).not.toBeNull();
  });

  it("with Vim keys off, Space, f, :, j and G do nothing, the arrows still move, and the mode chip goes", () => {
    withVim({ vimKeys: false });
    const main = screen.getByRole("main");
    for (const key of [" ", "f", ":"]) press(key, main);
    expect([screen.queryByRole("dialog"), labels(), screen.queryByRole("combobox"), chip()]).toEqual([
      null,
      [],
      null,
      null,
    ]);
    const [first, second] = rows();
    act(() => first?.focus());
    press("j");
    press("G");
    expect(document.activeElement).toBe(first);
    press("ArrowDown");
    expect(document.activeElement).toBe(second);
  });

  it("hides the mode chip on Hide while the keys still act", () => {
    withVim({ modeChip: false });
    press(" ", screen.getByRole("main"));
    expect([chip(), screen.queryByRole("dialog", { name: "Space: what comes next" }) !== null]).toEqual([null, true]);
  });

  it("hands hint letters out from the home row, or from a with Alphabet", () => {
    withVim({});
    press("f", screen.getByRole("main"));
    expect(labels().slice(0, 4)).toEqual(["a", "s", "d", "f"]);
    cleanup();
    withVim({ hintLetters: "alphabet" });
    press("f", screen.getByRole("main"));
    expect(labels().slice(0, 4)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps a Space typed while hints show from the leader after the hint letters change", () => {
    const { rerender } = render(shown(onSession("a"), null));
    rerender(shown(onSession("a"), null, { ...VIM, hintLetters: "alphabet" }));
    press("f", screen.getByRole("main"));
    expect(labels().slice(0, 2)).toEqual(["a", "b"]);
    press(" ");
    expect([labels(), screen.queryByRole("dialog", { name: "Space: what comes next" })]).toEqual([[], null]);
  });

  it("leaves a text field on jk typed quickly, taking the j back out, and types jk typed slowly", () => {
    const vim = { ...VIM, leaveField: "jk" as const };
    const { rerender } = render(shown(onSession("a"), <MessageBox />, vim));
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
    act(() => box.focus());
    typeAt(box, "o", 0);
    typeAt(box, "j", 1000);
    typeAt(box, "k", 1500);
    expect([screen.getByRole("status", { name: "Draft" }).textContent, document.activeElement]).toEqual(["ojk", box]);
    typeAt(box, "j", 3000);
    typeAt(box, "k", 3100);
    expect([screen.getByRole("status", { name: "Draft" }).textContent, document.activeElement]).toEqual([
      "ojk",
      screen.getByRole("main"),
    ]);

    rerender(shown(HISTORY, <input aria-label="Search" />, vim));
    const search = screen.getByRole<HTMLInputElement>("textbox", { name: "Search" });
    act(() => search.focus());
    typeAt(search, "a", 0);
    typeAt(search, "j", 100);
    typeAt(search, "k", 200);
    expect([search.value, document.activeElement]).toEqual(["a", screen.getByRole("main")]);
  });

  it("leaves on jj or Ctrl-[ when picked, and on Esc only by default", () => {
    const { rerender } = render(shown(HISTORY, <input aria-label="Search" />));
    const search = screen.getByRole<HTMLInputElement>("textbox", { name: "Search" });
    act(() => search.focus());
    typeAt(search, "j", 0);
    typeAt(search, "k", 50);
    typeAt(search, "[", 100, { ctrlKey: true });
    expect([search.value, document.activeElement]).toEqual(["jk", search]);

    rerender(shown(HISTORY, <input aria-label="Search" />, { ...VIM, leaveField: "jj" }));
    typeAt(search, "j", 1000);
    typeAt(search, "j", 1050);
    expect([search.value, document.activeElement]).toEqual(["jk", screen.getByRole("main")]);

    rerender(shown(HISTORY, <input aria-label="Search" />, { ...VIM, leaveField: "ctrl-[" }));
    act(() => search.focus());
    typeAt(search, "[", 2000, { ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole("main"));

    rerender(shown(HISTORY, <input aria-label="Search" />, { ...VIM, vimKeys: false, leaveField: "jk" }));
    act(() => search.focus());
    typeAt(search, "j", 3000);
    typeAt(search, "k", 3050);
    expect([search.value, document.activeElement]).toEqual(["jkjk", search]);
  });

  it("stops at a list's ends, or wraps past them with Wrap at the ends", () => {
    withVim({});
    act(() => rows()[0]?.focus());
    press("k");
    expect(document.activeElement).toBe(rows()[0]);
    cleanup();
    withVim({ listWrap: true });
    act(() => rows()[0]?.focus());
    press("k");
    expect(document.activeElement?.textContent).toBe("More");
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[0]);
  });
});

describe("a session row's status", () => {
  it("puts what needs you before a running turn", () => {
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(statusOf({ ...idle, busy: true, cards: [question] })).toEqual({ ring: "waiting", status: "Question" });
    expect(statusOf({ ...idle, busy: true, waitingSurfaces: 1 })).toEqual({ ring: "waiting", status: "Surface" });
    expect(statusOf({ ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
    expect(statusOf({ ...idle, stopped: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf({ ...idle, connected: false })).toEqual({ ring: "idle", status: "Connecting" });
    expect(statusOf({ ...idle, connected: false, unreachable: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf(idle)).toEqual({ ring: "idle", status: "Idle" });
  });

  it("says how long in the largest whole unit", () => {
    expect([59_000, 120_000, 3 * 3_600_000 + 5, 26 * 3_600_000].map(ageOf)).toEqual(["now", "2m", "3h", "1d"]);
  });

  it("says a row's conflicts with the other row's name and the first file's own name, once for a plan's phases", () => {
    const plan = { ...entry("3", "Sidebar plan"), earlierPhases: [entry("2", "phase two"), entry("1", "phase one")] };
    const rows = [entry("a", "kladler"), plan, entry("b", "dotfiles")];
    const files = ["src/renderer/needs-you/needs-you.ts", "README.md", "src/a.ts"];
    const found = new Map([
      // Every phase of the plan shares its folder, and one session was archived since git compared them.
      ["a", ["1", "2", "3", "9"].map((session) => ({ session, files, parted: "1a" }))],
      ["3", [{ session: "a", files: ["README.md"], parted: "2b" }]],
    ]);
    expect(withClashes(rows, found).map((r) => r.clashes)).toEqual([
      [{ id: "1", name: "Sidebar plan", file: "needs-you.ts", path: files[0], more: 2, parted: "1a" }],
      [{ id: "a", name: "kladler", file: "README.md", path: "README.md", more: 0, parted: "2b" }],
      undefined,
    ]);
  });

  it("names the branch a row's work lands on after the sessions, with the pull request when one is known", () => {
    const rows = [entry("a", "kladler"), entry("b", "dotfiles")];
    const found = new Map<string, WouldConflict[]>([
      [
        "a",
        [
          { session: "b", files: ["src/a.ts"], parted: "1a" },
          { branch: "main", pull: 214, files: ["docs/README.md", "src/a.ts"], parted: "2b" },
        ],
      ],
      ["b", [{ branch: "release/2", files: ["src/a.ts"], parted: "1a" }]],
    ]);
    expect(withClashes(rows, found).map((r) => r.clashes?.map((c) => `${c.name} · ${c.file} +${c.more}`))).toEqual([
      ["dotfiles · a.ts +0", "main since PR 214 · README.md +1"],
      ["release/2 · a.ts +0"],
    ]);
    expect(withClashes(rows, found)[0]?.clashes?.[1]?.path).toBe("docs/README.md");
  });

  it("names the session by the name it was given, else what it is about, else its folder", () => {
    const cwd = "/Users/snuffish/Projects/kladler";
    expect(nameOf({ cwd, title: "Payments", task: "Fix sheet height" })).toBe("Payments");
    expect(nameOf({ cwd, task: "Fix sheet height" })).toBe("Fix sheet height");
    expect(nameOf({ cwd })).toBe("kladler");
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    expect(nameOf({ cwd, item, task: "Fix sheet height" })).toBe("Email the customer");
    expect(placeOf({ cwd, item })).toBe("#9108, ~/Projects/kladler");
  });

  it("names the repository and the branch in place of a worktree's path", () => {
    const tree = {
      cwd: "/profile/worktrees/shop-web-1a2b3c4d/round-once",
      worktreeOf: { checkout: "/home/me/shop-web", folder: "/home/me/shop-web/api" },
    };
    const branch = { name: "round-once", pushed: false };
    expect(placeOf({ ...tree, branch })).toBe("shop-web @ round-once");
    // Until it is read, and on a detached HEAD.
    expect(placeOf(tree)).toBe("shop-web");
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    expect(placeOf({ ...tree, branch, item })).toBe("#9108, shop-web @ round-once");
  });

  it("names the branch of a folder that sessions share, and says that it was switched or is being rebased", () => {
    const branch = { name: "refund-emails", pushed: false };
    expect(placeOf({ cwd: "/Users/snuffish/work/shop-web", branch })).toBe("shop-web @ refund-emails");
    const switched = { from: "main", to: "refund-emails", at: 0, by: null };
    expect(branchLines({ branch, switched }, 120_000)).toEqual(["Was main until 2m ago"]);
    expect(branchLines({ branch, switched }, 1_000)).toEqual(["Was main until just now"]);
    expect(branchLines({ branch: { ...branch, rebasing: true } }, 0)).toEqual(["Rebase under way"]);
    expect(branchLines({}, 0)).toEqual([]);
  });

  it("shortens the home folder to ~", () => {
    expect(folderName("/Users/snuffish/Projects/kladler")).toBe("kladler");
    expect(shortPath("/Users/snuffish/Projects/kladler")).toBe("~/Projects/kladler");
    expect(shortPath("/home/snuffish")).toBe("~");
    expect(shortPath("/srv/app")).toBe("/srv/app");
  });
});

describe("a row from main's process state", () => {
  it("says Starting or Stopped from the process before the session's own state", () => {
    const busy = { ...idle, busy: true };
    expect(rowStatus({ state: "starting" }, busy)).toEqual({ ring: "idle", status: "Starting" });
    expect(rowStatus({ state: "stopped" }, busy)).toEqual({ ring: "idle", status: "Stopped" });
    expect(rowStatus({ state: "running" }, busy)).toEqual({ ring: "working", status: "Working" });
  });

  it("says why a session on your server hasn't begun, until it works", () => {
    const waits = { state: "running" as const, server: { name: "north", held: "others" as const } };
    expect(rowStatus(waits, idle)).toEqual({ ring: "idle", status: "Waits until another is idle" });
    expect(rowStatus(waits, { ...idle, busy: true }).status).toBe("Working");
  });

  it("counts as working while a command runs that Claude goes on after, but not under a subagent, a card or a server", () => {
    const tests = { id: "b1", kind: "shell", description: "Run the tests", startedAt: 5 };
    const done = { state: "running" as const, done: true as const, background: [tests] };
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(rowStatus(done, idle)).toEqual({ ring: "working", status: "Run the tests" });
    expect(rowStatus({ ...done, background: [tests, { ...tests, id: "b2" }] }, idle).status).toBe("2 commands run");
    expect(rowStatus(done, idle, { cut: null, drafted: false, agents: 1 }).status).toBe("1 subagent works");
    expect(rowStatus(done, { ...idle, cards: [question] }).status).toBe("Question");
    expect(rowStatus({ ...done, background: [{ ...tests, server: true }] }, idle).status).toBe("Done");
    // Main can hear of a subagent before the chat does.
    expect(rowStatus({ state: "running", background: [{ ...tests, kind: "agent" }] }, idle).status).toBe("Idle");
  });

  it("counts as working while only subagents do, also when it is marked done, but not over what asks you", () => {
    const with_ = (agents: number) => ({ cut: null, drafted: false, agents });
    const done = { state: "running" as const, done: true as const };
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(rowStatus({ state: "running" }, idle, with_(1))).toEqual({ ring: "working", status: "1 subagent works" });
    expect(rowStatus(done, idle, with_(2))).toEqual({ ring: "working", status: "2 subagents work" });
    expect(rowStatus(done, { ...idle, busy: true }, with_(1)).status).toBe("Working");
    expect(rowStatus(done, { ...idle, cards: [question] }, with_(1)).status).toBe("Question");
  });

  it("says Done for a session marked done, until a card, a surface or a turn shows instead", () => {
    const done = { state: "running" as const, done: true as const };
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(rowStatus({ state: "running" }, idle)).toEqual({ ring: "idle", status: "Idle" });
    expect(rowStatus(done, idle)).toEqual({ ring: "done", status: "Done" });
    expect(rowStatus(done, { ...idle, cards: [question] })).toEqual({ ring: "waiting", status: "Question" });
    expect(rowStatus(done, { ...idle, waitingSurfaces: 1 })).toEqual({ ring: "waiting", status: "Surface" });
    expect(rowStatus(done, { ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
    expect(rowStatus({ ...done, state: "stopped" }, idle)).toEqual({ ring: "idle", status: "Stopped" });
  });

  it("says Merged with the pull request's number in place of Done, and nothing of it on one that isn't done", () => {
    const merged = { pull: { organization: "acme", repositoryId: "r1", id: 48 }, target: "main", at: 1 };
    const done = { state: "running" as const, done: true as const, merged };
    expect(rowStatus(done, idle)).toEqual({ ring: "done", status: "Merged · !48" });
    expect(rowStatus(done, { ...idle, busy: true }).status).toBe("Working");
    expect(rowStatus({ state: "running", merged }, idle).status).toBe("Idle");
    expect([isAtRest("Merged · !48"), isAtRest("Merged · drafts not sent")]).toEqual([true, false]);
  });

  it("says that MoonVane cut a session off until it works again, not where a coordinator hears of it", () => {
    const running = { state: "running" as const };
    const cut = { cut: "quit" as const, drafted: true, agents: 0 };
    expect(rowStatus(running, idle, cut)).toEqual({ ring: "idle", status: "Stopped by quit · draft" });
    expect(rowStatus(running, idle, { cut: "crash", drafted: false, agents: 0 }).status).toBe("Stopped with MoonVane");
    expect(rowStatus(running, { ...idle, busy: true }, cut).status).toBe("Working");
    expect(rowStatus({ ...running, done: true }, idle, cut).status).toBe("Done");
    // What waited is a draft wherever it came back, also after a turn that got to its end.
    expect(rowStatus({ ...running, startedBy: "1" }, idle, cut).status).toBe("Idle · draft");
    expect(rowStatus(running, idle, { cut: null, drafted: true, agents: 0 }).status).toBe("Idle · draft");
  });

  it("says that a coordinator's session asked you, while it only waits for your reply", () => {
    const asks = { state: "running", startedBy: "1", asked: { question: "Should I add it?", at: 1 } } as const;
    expect(rowStatus(asks, idle)).toEqual({ ring: "waiting", status: "Asked you" });
    expect(rowStatus(asks, { ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
    expect(rowStatus({ ...asks, done: true }, idle)).toEqual({ ring: "done", status: "Done" });
    expect(rowStatus({ ...asks, stoppedAt: 1 }, idle)).toEqual({ ring: "idle", status: "Stopped" });
    const { startedBy: _, ...yours } = asks;
    expect(rowStatus(yours, idle)).toEqual({ ring: "idle", status: "Idle" });
  });

  it("says how a review's pull request ended, unless Claude is still answering", () => {
    const over = { state: "running" as const, done: true as const, ended: "completed" as const };
    expect(rowStatus(over, idle)).toEqual({ ring: "idle", status: "Completed · drafts not sent" });
    expect(rowStatus({ ...over, state: "stopped" }, idle).status).toBe("Completed · drafts not sent");
    expect(rowStatus(over, { ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
  });

  it("says how your own pull request ended, and what its session never pushed", () => {
    const own = { organization: "o", repositoryId: "r", id: 7, title: "Pay", repository: "web", source: "feature/pay" };
    const over = { state: "running" as const, ended: "completed" as const, own };
    expect(rowStatus({ ...over, unpushed: { commits: 0, files: 0 } }, idle).status).toBe("Completed");
    expect(rowStatus({ ...over, unpushed: { commits: 1, files: 2 } }, idle).status).toBe(
      "Completed · 1 commit not pushed, 2 changed files not committed",
    );
    expect(rowStatus({ ...over, unpushed: null }, idle).status).toBe("Completed · couldn't read what it hasn't pushed");
  });

  it("needs you for a reviewer's new comment on your own pull request, unless the session itself waits", () => {
    const own = { organization: "o", repositoryId: "r", id: 7, title: "Pay", repository: "web", source: "feature/pay" };
    const comment = (pull: number): NewComment => ({
      ...{ organization: "o", repositoryId: "r", pull, title: "Pay", thread: 3, comment: 1, author: "Jonas" },
      ...{ text: "Why?", path: null, line: null, published: "2026-12-16T10:00:00Z" },
    });
    const row = entry("1", "pay");
    expect(ownRow(row, own, [comment(8)])).toEqual({ ...row, own: true, path: "web @ feature/pay" });
    expect(ownRow({ ...row, ring: "working" }, own, [comment(7)])).toMatchObject({
      ring: "waiting",
      status: "Needs you · 1 new comment",
    });
    expect(ownRow(row, own, [comment(7), comment(7)]).status).toBe("Needs you · 2 new comments");
    const asks = { ...row, ring: "waiting" as const, status: "Approval" };
    expect(ownRow(asks, own, [comment(7)]).status).toBe("Approval");
    const asked = { ...asks, status: "Asked you" };
    expect(ownRow(asked, own, [comment(7)]).status).toBe("Needs you · 1 new comment");
  });

  it("works while Claude reads a push, then needs you until you open it, whatever the session does", () => {
    const running = { state: "running" as const };
    expect(rowStatus({ ...running, readingPush: true }, idle)).toEqual({ ring: "working", status: "Working" });
    const push = { iteration: 3, answered: 2, threads: 4, by: null, at: null };
    const says = (words: string) => ({ ring: "waiting", status: `Needs you · ${words}` });
    expect(rowStatus({ ...running, push }, { ...idle, busy: true })).toEqual(says("push 3 answers 2 of 4 threads"));
    expect(rowStatus({ state: "stopped", push }, idle)).toEqual(says("push 3 answers 2 of 4 threads"));
    const one = { ...push, answered: 1, threads: 1 };
    expect(rowStatus({ ...running, push: one }, idle)).toEqual(says("push 3 answers 1 of 1 thread"));
    expect(rowStatus({ ...running, push: { ...push, answered: 0, threads: 0 } }, idle)).toEqual(says("push 3 came"));
    const unread = { ...push, answered: null };
    expect(rowStatus({ ...running, push: unread }, idle)).toEqual(says("push 3 came, and Claude couldn't read it"));
  });
});

describe("one sidebar row per plan", () => {
  const plan = (current: number, path = "/Users/me/work/shop-web/docs/plan.md"): PlanView => ({
    file: "docs/plan.md",
    path,
    title: "Checkout rewrite",
    phases: [1, 2, 3, 4, 5].map((n) => ({ number: n, name: `Phase ${n}`, done: n < current })),
    current,
    handoffs: [],
    error: null,
  });
  const shop = (id: string, status = "Idle"): SessionEntry => ({ ...entry(id, "shop-web"), status });
  const show = (rows: SessionEntry[]) => rows.map((r) => [r.id, r.name, r.status]);

  it("replaces phase 2's row with phase 3's when phase 3 starts, named for the plan", () => {
    const phase2 = new Map([["1", plan(2)]]);
    expect(show(planRows([shop("1", "Done"), entry("2", "dotfiles")], phase2))).toEqual([
      ["1", "Checkout rewrite", "Phase 2/5 · Done"],
      ["2", "dotfiles", "Idle"],
    ]);
    const phase3 = new Map([...phase2, ["3", plan(3)]]);
    const rows = planRows([shop("1", "Done"), entry("2", "dotfiles"), shop("3", "Working")], phase3);
    expect(show(rows)).toEqual([
      ["2", "dotfiles", "Idle"],
      ["3", "Checkout rewrite", "Phase 3/5 · Working"],
    ]);
    expect(rows[1]?.earlierPhases?.map((e) => [e.id, e.status])).toEqual([["1", "Phase 2/5 · Done"]]);
  });

  it("says how far the checklist is before Working in the sidebar, and before nothing else a row says", () => {
    const works = { ...shop("1", "Working"), steps: "4 of 8" };
    const said = (row: SessionEntry | undefined) => {
      cleanup();
      win(true, row ? [row] : [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        route: onSession("1"),
      });
      return document.querySelector(".kd-sidebar .kd-session-status")?.textContent;
    };
    expect(said(works)).toBe("4 of 8 · Working · now");
    // The bar at the foot is about the session you see, whose list is in its chat.
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALWorking · now⇧F1help");
    expect(said({ ...works, status: "Idle" })).toBe("Idle · now");
    expect(said(planRows([works], new Map([["1", plan(3)]]))[0])).toBe("Phase 3/5 · Working · now");
    const pull = { organization: "o", repositoryId: "r", id: 7, title: "Pay", repository: "web", source: "pay" };
    expect(said(reviewRow(works, pull, undefined))).toBe("Reviewing");
    const comment = { ...pull, pull: 7, thread: 3, comment: 1, author: "Jonas", text: "Why?", path: null, line: null };
    expect(said(ownRow(works, pull, [{ ...comment, published: "2026-12-16T10:00:00Z" }]))).toBe(
      "Needs you · 1 new comment · now",
    );
    // A coordinator's row counts its sessions.
    expect(said({ ...works, coordinator: true, status: "3 sessions · 1 working" })).toBe(
      "3 sessions · 1 working · now",
    );
  });

  it("knows a run by its plan file's full path, whatever folder a phase runs in", () => {
    const plans = new Map([
      ["1", plan(2)],
      ["2", plan(1, "/Users/me/work/shop-api/docs/plan.md")],
      ["3", plan(3)],
    ]);
    const rows = planRows([shop("1"), shop("2"), entry("3", "elsewhere")], plans);
    expect(rows.map((r) => [r.id, r.earlierPhases?.map((e) => e.id)])).toEqual([
      ["2", []],
      ["3", ["1"]],
    ]);
  });

  it("gives a phase run twice the row of its newer session", () => {
    const plans = new Map([
      ["1", plan(2)],
      ["2", plan(2)],
    ]);
    expect(planRows([shop("1", "Question"), shop("2", "Working")], plans).map((r) => r.id)).toEqual(["2"]);
  });

  it("opens the newest phase with ⌘1 and shows it selected while an earlier phase is open", () => {
    const rows = planRows(
      [shop("1", "Done"), shop("3", "Working")],
      new Map([
        ["1", plan(2)],
        ["3", plan(3)],
      ]),
    );
    const onPick = win(true, rows, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      route: onSession("1"),
    });
    const row = screen.getByRole("button", { name: /Checkout rewrite/ });
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(row.querySelector("svg.kd-session-plan")).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALPhase 2/5 · Done · now⇧F1help");
    fireEvent.keyDown(window, { key: "1", metaKey: true });
    expect(onPick).toHaveBeenCalledWith("3");
    cleanup();
    win(true, rows, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { route: HOME });
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMAL2 sessions");
  });
});

describe("the sidebar's width", () => {
  const width = () =>
    screen.getByRole("navigation", { name: "Sessions" }).parentElement?.style.getPropertyValue("--sidebar-width");
  const divider = () => screen.getByRole("separator", { name: /Resize sidebar/ });
  const windowWidth = (px: number) => {
    window.innerWidth = px;
    fireEvent(window, new Event("resize"));
  };
  beforeEach(() => {
    localStorage.clear();
    window.innerWidth = 1440;
  });
  afterEach(() => localStorage.clear());

  it("starts at the --sidebar token", () => {
    win(true, []);
    const tokens = readFileSync("src/ui/tokens.css", "utf8");
    expect(tokens).toContain(`--sidebar: ${width()};`);
  });

  it("follows its divider between 200 and 400px, is kept for the next launch, and goes back on a double-click", () => {
    win(true, []);
    divider().setPointerCapture = vi.fn();
    fireEvent.pointerDown(divider(), { clientX: 240 });
    fireEvent.pointerMove(divider(), { clientX: 310 });
    expect(width()).toBe("310px");
    fireEvent.pointerMove(divider(), { clientX: 900 });
    expect(width()).toBe("400px");
    fireEvent.pointerMove(divider(), { clientX: 130 });
    expect(width()).toBe("200px");
    fireEvent.pointerMove(divider(), { clientX: 320 });
    fireEvent.pointerUp(divider(), { clientX: 320 });
    cleanup();
    win(true, []);
    expect(width()).toBe("320px");
    fireEvent.doubleClick(divider());
    expect(width()).toBe("240px");
  });

  it("leaves the view 720px in a narrow window, and takes its size back in a wide one", () => {
    win(true, []);
    for (let i = 0; i < 10; i++) fireEvent.keyDown(divider(), { key: "ArrowRight" });
    expect(width()).toBe("400px");
    windowWidth(1000);
    expect(width()).toBe("280px");
    expect(divider().getAttribute("aria-valuemax")).toBe("280");
    windowWidth(1440);
    expect(width()).toBe("400px");
  });

  it("takes its usual width when what was kept isn't a number", () => {
    localStorage.setItem("moonvane.size.sidebar", "wide");
    win(true, []);
    expect(width()).toBe("240px");
  });

  it.each(["settings", "tour"] as const)("sizes the list of %s with its edge too, which has no rail", (at) => {
    localStorage.setItem("moonvane.sidebar.rail", "true");
    win(true, [entry("a", "kladler")], ...USUAL, { route: moved(onSession("a"), { view: at }) });
    for (let i = 0; i < 20; i++) fireEvent.keyDown(divider(), { key: "ArrowLeft" });
    expect(width()).toBe("200px");
    fireEvent.keyDown(divider(), { key: "ArrowRight" });
    expect(width()).toBe("216px");
    expect(localStorage.getItem("moonvane.sidebar.rail")).toBe("true");
    fireEvent.doubleClick(divider());
    expect(width()).toBe("240px");
  });

  const rail = () => document.querySelector(".kd-window")?.getAttribute("data-rail") === "true";
  const drag = (from: number, ...to: number[]) => {
    divider().setPointerCapture = vi.fn();
    fireEvent.pointerDown(divider(), { clientX: from });
    for (const clientX of to) fireEvent.pointerMove(divider(), { clientX });
    fireEvent.pointerUp(divider(), { clientX: to.at(-1) });
  };

  it("snaps to the rail when its edge is dragged past the smallest width, and comes back when the rail's is dragged out", () => {
    const tokens = readFileSync("src/ui/tokens.css", "utf8");
    win(true, []);
    expect(rail()).toBe(false);
    drag(240, 180, 90);
    expect(tokens).toContain(`--sidebar-rail: ${width()};`);
    expect(rail()).toBe(true);
    drag(52, 70);
    expect(rail()).toBe(true);
    drag(52, 150, 260);
    expect([rail(), width()]).toEqual([false, "260px"]);
    fireEvent.keyDown(divider(), { key: "ArrowLeft" });
    for (let i = 0; i < 4; i++) fireEvent.keyDown(divider(), { key: "ArrowLeft" });
    expect(rail()).toBe(true);
    fireEvent.keyDown(divider(), { key: "ArrowRight" });
    expect([rail(), width()]).toEqual([false, "200px"]);
  });

  it("keeps the rail and the last full width for the next launch, and a double-click on the rail's edge brings it back", () => {
    win(true, []);
    drag(240, 320);
    drag(320, 250, 60);
    cleanup();
    win(true, []);
    expect(rail()).toBe(true);
    fireEvent.doubleClick(divider());
    expect([rail(), width()]).toEqual([false, "320px"]);
    cleanup();
    win(true, []);
    expect(width()).toBe("320px");
  });

  it("switches from More, with ⇧⌘B, Space b, the command line and the palette's command", () => {
    win(true, []);
    pickMore("Fold sidebar");
    expect(rail()).toBe(true);
    pickMore("Unfold sidebar");
    expect(rail()).toBe(false);
    pickMore("Fold sidebar");
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(rail()).toBe(false);
    // ⌘B is the file tree's, in a pull request's review.
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(rail()).toBe(false);
    const main = screen.getByRole("main");
    fireEvent.keyDown(main, { key: " " });
    fireEvent.keyDown(main, { key: "b" });
    expect(rail()).toBe(true);
    fireEvent.keyDown(main, { key: ":" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "sidebar" } });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(rail()).toBe(false);
    act(() => void window.dispatchEvent(new Event(TOGGLE_SIDEBAR)));
    expect(rail()).toBe(true);
  });

  it("is a rail in a window under 960px, says so when asked to widen, and gives back what was chosen", () => {
    const onNotice = vi.fn();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onNotice });
    drag(240, 300);
    windowWidth(959);
    expect([rail(), width()]).toEqual([true, "52px"]);
    expect(screen.queryByRole("separator")).toBeNull();
    expect(screen.queryByRole("button", { name: /old sidebar/ })).toBeNull();
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(onNotice).toHaveBeenCalledWith({ news: "The sidebar stays folded while the window is under 960px wide." });
    windowWidth(1440);
    expect([rail(), width()]).toEqual([false, "300px"]);
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    windowWidth(900);
    windowWidth(1440);
    expect(rail()).toBe(true);
  });

  it("lets go of its edge when the window gets too narrow for it mid-drag", () => {
    win(true, []);
    divider().setPointerCapture = vi.fn();
    fireEvent.pointerDown(divider(), { clientX: 240 });
    fireEvent.pointerMove(divider(), { clientX: 320 });
    expect(width()).toBe("320px");
    windowWidth(900);
    windowWidth(1440);
    expect(width()).toBe("240px");
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(rail()).toBe(true);
  });
});

describe("the sidebar's workspaces", () => {
  afterEach(() => localStorage.clear());

  const sessions = [
    { ...entry("a", "kladler"), ring: "working" as const, status: "Working" },
    { ...entry("b", "dotfiles"), ring: "waiting" as const, status: "Question" },
    entry("c", "notes"),
    entry("d", "shop"),
  ];
  /** a and b stacked in one pane, c beside d, as main would hold them after two drops. */
  function layouts(): Workspace[] {
    const newId = counter();
    const rows = sync([], ["a", "b", "c", "d"], newId);
    const paneOf = (all: readonly Workspace[], s: string) =>
      all.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(s))?.id as string;
    const group = move(rows, "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    return move(group, "d", { pane: paneOf(group, "c"), zone: "right" }, newId);
  }
  const list = () => within(screen.getByRole("navigation", { name: "Sessions" }));

  it("says in the list's head how many sessions moved since you looked, from when the earliest count began", () => {
    const at = (hour: number, minute: number, day = 23) => new Date(2026, 11, day, hour, minute).getTime();
    const time = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const since = (began: number) => ({ added: 1, removed: 0, turns: 1, at: began });
    const now = at(12, 0);
    const alone = oneRowEach([
      { ...entry("a", "kladler"), since: since(at(10, 30)) },
      entry("b", "dotfiles"),
      { ...entry("c", "notes"), since: since(at(9, 53)) },
    ]);
    expect(movedSince(alone, now)).toBe(`2 moved since ${time(at(9, 53))}`);
    // A session in a group counts as one alone does, and a count from another day says which.
    const grouped = sessions.map((s) => (s.id === "b" ? { ...s, since: since(at(17, 6, 22)) } : s));
    const rows = workspaceRows(layouts(), grouped);
    expect(movedSince(rows, now)).toBe(`1 moved since ${time(at(17, 6))} yesterday`);
    expect(movedSince(workspaceRows(layouts(), sessions), now)).toBeNull();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows,
      moved: movedSince(rows, now),
    });
    const head = () => screen.getByRole("heading", { name: "Workspaces" }).closest(".kd-sidebar-head")?.textContent;
    expect(head()).toBe(`WorkspacesNew session⌘N1 moved since ${time(at(17, 6))} yesterday`);
    cleanup();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { rows });
    expect(head()).toBe("WorkspacesNew session⌘N");
  });

  it("draws a group and a split as one row each, named for the focused session, with ⌘1–9 per row", () => {
    const onPick = win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows: workspaceRows(layouts(), sessions),
      route: onSession("b"),
    });
    const group = list().getByRole("button", { name: /dotfiles \+1/ });
    expect(group.textContent).toBe("dotfiles +1 group · 21 waits · 1 working~/Projects/dotfiles⌘1");
    expect(group.closest(".kd-workspace-row")?.getAttribute("aria-current")).toBe("true");
    expect(list().getByRole("button", { name: /shop \+1/ }).textContent).toContain("2 panes");
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    expect(onPick).toHaveBeenLastCalledWith("d");
  });

  it("puts a word of its session under each ring on the rail, for the eye only, and none beside the full sidebar's names", () => {
    const rows = workspaceRows(layouts(), sessions);
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { rows });
    const words = () => [...document.querySelectorAll(".kd-rail-word")].map((w) => w.textContent);
    expect(words()).toEqual([]);
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(words()).toEqual(rows.map((r) => r.focus.name.replace(/^./, (c) => c.toUpperCase())));
    expect(document.querySelector('.kd-rail-word:not([aria-hidden="true"])')).toBeNull();
    expect(list().getByRole("button", { name: /^shop \+1 2 panes/ })).toBeTruthy();
  });

  it("says on the rail how many wait, and gives a group's slide-out the row's key, at the session it opens", () => {
    localStorage.setItem("moonvane.sidebar.rail", "true");
    const rows = workspaceRows(layouts(), sessions);
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { rows, waiting: 1 });
    expect(screen.getByRole("button", { name: /^Needs you ?1 waits/ })).toBeTruthy();
    expect(document.querySelector(".kd-rail-count")?.textContent).toBe("1");
    const keyed = [...document.querySelectorAll(".kd-workspace-member:has(.kd-kbd)")];
    expect(
      keyed.map((m) => [m.querySelector(".kd-session-name")?.textContent, m.querySelector(".kd-kbd")?.textContent]),
    ).toEqual(rows.map((r, i) => [r.focus.name, `⌘${i + 1}`]));
    fireEvent.keyDown(window, { key: "b", metaKey: true, shiftKey: true });
    expect(document.querySelector(".kd-rail-count, .kd-workspace-member .kd-kbd")).toBeNull();
  });

  describe("a coordinator's row", () => {
    const { age: _, ...web } = entry("c", "Coordinator · shop-web");
    const led: SessionEntry[] = [
      { ...web, coordinator: true, ring: "working", status: "2 sessions · 2 working" },
      { ...entry("s1", "Date filter"), startedBy: "c", path: "shop-web @ lanes/dates", project: "~/code/shop-web" },
      { ...entry("s2", "Report export"), startedBy: "c" },
      entry("x", "Login"),
    ];
    /** The sessions as tabs of the coordinator's pane, the later one first, and s1 the one main last showed. */
    function joined(): Workspace[] {
      const newId = counter();
      const rows = join(sync([], ["c", "s1", "s2", "x"], newId), "s2", "c", newId);
      return activate(join(rows, "s1", "c", newId), "s1");
    }
    const show = (session: string, over: Partial<Parameters<typeof Window>[0]> = {}) =>
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: workspaceRows(joined(), led),
        route: onSession(session),
        ...over,
      });
    const rowsShown = () => [...document.querySelectorAll(".kd-workspace .kd-session")].map((r) => r.textContent);

    it("always lists its sessions under it, in the order they started, with one ⌘ number for them all", () => {
      const onPick = show("s1");
      expect(rowsShown()).toEqual([
        "Coordinator · shop-web⌘12 sessions · 2 working~/Projects/Coordinator · shop-web",
        "Date filterIdle · nowshop-web @ lanes/dates",
        "Report exportIdle · now~/Projects/Report export",
        "Login⌘2Idle · now~/Projects/Login",
      ]);
      expect(document.querySelector(".kd-workspace-fly")).toBeNull();
      const group = screen.getByRole("region", { name: "Coordinator · shop-web and its sessions" });
      expect(within(group).getAllByRole("button")).toHaveLength(3);
      const lit = list().getAllByRole("button", { current: true });
      expect(lit.map((b) => b.querySelector(".kd-session-name")?.textContent)).toEqual(["Date filter"]);
      fireEvent.click(within(group).getByRole("button", { name: /^Report export/ }));
      expect(onPick).toHaveBeenLastCalledWith("s2");
      fireEvent.keyDown(window, { key: "1", metaKey: true });
      expect(onPick).toHaveBeenLastCalledWith("c");
      fireEvent.keyDown(window, { key: "2", metaKey: true });
      expect(onPick).toHaveBeenLastCalledWith("x");
    });

    describe("with its sessions folded", () => {
      const [co, ...theirs] = led;
      const linked = [{ ...co, link: "a1" } as SessionEntry, ...theirs];
      const open = (session = "c", sessions = linked) => show(session, { rows: workspaceRows(joined(), sessions) });
      const names = () =>
        [...document.querySelectorAll(".kd-workspace .kd-session-name")].map((n) => n.textContent?.split(" ")[0]);
      const ALL = ["Coordinator", "Date", "Report", "Login"];
      const FOLDED = ["Coordinator", "Login"];
      const row = (name: RegExp) => list().getByRole("button", { name });
      const press = (key: string, more = {}) =>
        fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });

      it("folds them with the arrow, still says how they do, and stays folded the next time", () => {
        const onPick = open();
        const arrow = screen.getByRole("button", { name: "Fold its sessions" });
        expect(arrow.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(arrow);
        expect(names()).toEqual(FOLDED);
        expect(onPick).not.toHaveBeenCalled();
        cleanup();
        // Its id is another after a launch; its link isn't.
        open("x", [{ ...(linked[0] as SessionEntry), ring: "waiting", status: "1 needs you · 1 working" }, ...theirs]);
        expect(names()).toEqual(FOLDED);
        expect(row(/^Coordinator.*1 needs you · 1 working/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Show its sessions" }));
        expect(names()).toEqual(ALL);
      });

      it("folds only the coordinator it is about, and one without sessions has no arrow", () => {
        localStorage.setItem("moonvane.coordinatorsFolded", "b2");
        open();
        expect(names()).toEqual(ALL);
        cleanup();
        show("c", { rows: workspaceRows(sync([], ["c", "x"], counter()), linked) });
        expect(screen.queryByRole("button", { name: /its sessions$/ })).toBeNull();
      });

      it("folds with ← and shows with →, which then steps in, and ← steps back out", () => {
        open();
        row(/^Coordinator/).focus();
        press("ArrowLeft", { metaKey: true });
        expect(names()).toEqual(ALL);
        press("ArrowLeft");
        expect(names()).toEqual(FOLDED);
        press("ArrowRight");
        expect(names()).toEqual(ALL);
        press("ArrowRight");
        expect(document.activeElement).toBe(row(/^Date filter/));
        press("ArrowLeft");
        expect(document.activeElement).toBe(row(/^Coordinator/));
        press("h");
        expect(names()).toEqual(FOLDED);
        press("l");
        expect(names()).toEqual(ALL);
      });

      it("folds from its right-click menu, which its sessions' rows don't have", () => {
        open();
        fireEvent.contextMenu(row(/^Coordinator/), { button: 2 });
        fireEvent.click(screen.getByRole("menuitem", { name: /^Fold its sessions/ }));
        expect(names()).toEqual(FOLDED);
        fireEvent.contextMenu(row(/^Coordinator/), { button: 2 });
        fireEvent.click(screen.getByRole("menuitem", { name: /^Show its sessions/ }));
        fireEvent.contextMenu(row(/^Date filter/), { button: 2 });
        expect(screen.queryByRole("menuitem", { name: /its sessions/ })).toBeNull();
      });

      it("clears those under it from its right-click menu, which a row with none under it doesn't have", () => {
        const clear = vi.fn();
        const leads = linked.map((s) => (s.id === "c" ? { ...s, leads: true } : s));
        show("c", { rows: workspaceRows(joined(), leads), rowActions: rowActions({ clear }) });
        fireEvent.contextMenu(row(/^Date filter/), { button: 2 });
        expect(screen.queryByRole("menuitem", { name: "Clear sessions…" })).toBeNull();
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
        fireEvent.contextMenu(row(/^Coordinator/), { button: 2 });
        fireEvent.click(screen.getByRole("menuitem", { name: "Clear sessions…" }));
        expect(clear).toHaveBeenCalledExactlyOnceWith("c");
      });

      it("lights its row for the one shown, and ⇧⌘J and ⇧⌘K pass over the others", () => {
        localStorage.setItem("moonvane.coordinatorsFolded", "a1");
        const goes = (from: string, key: string) => {
          const onPick = open(from);
          fireEvent.keyDown(document.body, { key, metaKey: true, shiftKey: true });
          const lit = list().getAllByRole("button", { current: true });
          expect(lit).toEqual([row(from === "x" ? /^Login/ : /^Coordinator/)]);
          cleanup();
          return onPick.mock.lastCall?.[0];
        };
        expect([goes("c", "J"), goes("x", "K"), goes("s2", "J"), goes("s2", "K")]).toEqual(["x", "c", "x", "c"]);
      });
    });

    it("has one of its own once an ordinary session started another, with what that one started in the same list", () => {
      const [, first, second, other] = led;
      const top = entry("c", "Account header");
      const deeper = { ...second, startedBy: "s1" } as SessionEntry;
      const rows = workspaceRows(joined(), [{ ...top, link: "a1" }, first, deeper, other] as SessionEntry[]);
      show("x", { rows });
      const group = screen.getByRole("region", { name: "Account header and its sessions" });
      const names = () => [...group.querySelectorAll(".kd-session-name")].map((n) => n.textContent);
      expect(names()).toEqual(["Account header", "Date filter", "Report export"]);
      fireEvent.click(within(group).getByRole("button", { name: "Fold its sessions" }));
      expect(names()).toEqual(["Account header"]);
      // It is no coordinator: another session has a place beside it, and its own stay.
      const [row, login] = rows as [WorkspaceEntry, WorkspaceEntry];
      expect(whyNotIn(row, rows, "x")).toBeNull();
      expect(whyNotIn(login, rows, "s2")).toBe("It stays with the session that started it");
    });

    it("shows its pin once, and unpins from each of its rows", () => {
      const actions = rowActions();
      show("s1", {
        rows: workspaceRows(
          pin(joined(), "s1", true, () => []),
          led,
        ),
        rowActions: actions,
      });
      expect(screen.getAllByRole("img", { name: "Pinned," })).toHaveLength(1);
      fireEvent.contextMenu(screen.getByRole("button", { name: /^Report export/ }), { button: 2 });
      fireEvent.click(screen.getByRole("menuitem", { name: "Unpin workspace" }));
      expect(actions.pin).toHaveBeenCalledWith("s2", false);
    });

    it("is walked with j and k as the other rows are", () => {
      show("c");
      const names = () => document.activeElement?.querySelector(".kd-session-name")?.textContent;
      list()
        .getByRole("button", { name: /^Coordinator/ })
        .focus();
      const walked = ["j", "j", "j", "k"].map((key) => {
        fireEvent.keyDown(document.activeElement ?? document.body, { key });
        return names();
      });
      expect(walked).toEqual(["Date filter", "Report export", "Login", "Report export"]);
    });

    it("says its words in the status bar as they are, and names the repository in a session's breadcrumb", () => {
      const status = () => document.querySelector(".kd-window-status")?.textContent;
      const crumb = () => screen.getByRole("navigation", { name: "Where you are" }).textContent;
      const asks = led.map((s) =>
        s.coordinator ? { ...s, ring: "waiting" as const, status: "1 needs you · 1 working" } : s,
      );
      show("c", { rows: workspaceRows(joined(), asks) });
      expect(status()).toBe("1 needs you · 1 working");
      expect(crumb()).not.toContain("Review");
      cleanup();
      show("s1");
      expect(status()).toBe("Idle · now");
      expect(crumb()).toBe("~/code/shop-web/Date filterReview⇧⌘RApp⇧⌘L");
    });

    it("shows alone without tabs over it, and in panes once one of its sessions stands beside it", () => {
      expect(stageOf(workspaceRows(joined(), led), "c")).toBeNull();
      const newId = counter();
      const rows = joined();
      const beside = move(
        rows,
        "s1",
        { pane: panes((rows[0] as Workspace).root)[0]?.id ?? "", zone: "right" },
        () => `n${newId("p")}`,
      );
      expect(stageOf(workspaceRows(beside, led), "c")?.panes).toHaveLength(2);
    });
  });

  describe("a tree of sessions", () => {
    const all: SessionEntry[] = [
      { ...entry("a", "Account header"), link: "a1" },
      { ...entry("r1", "team-review Account header"), short: "team-review", startedBy: "a", age: "2h" },
      { ...entry("b", "Account header (2)"), startedBy: "a", age: "1h" },
      entry("x", "Login"),
      {
        ...entry("r2", "team-review Account header (2)"),
        short: "team-review",
        startedBy: "b",
        ring: "waiting" as const,
      },
      { ...entry("r3", "code-review Account header"), short: "code-review", startedBy: "a", ring: "working" as const },
    ].map((s) => ({ ...s, ...(s.ring !== "idle" && { status: s.ring === "waiting" ? "Approval" : "Working" }) }));
    const ids = all.map((s) => s.id);
    /** The sessions as main keeps them: those under a in its pane, x beside it once `beside`. */
    function kept(beside: boolean): Workspace[] {
      const newId = counter();
      const rows = ["r1", "b", "r2", "r3"].reduce((w, id) => join(w, id, "a", newId), sync([], ids, newId));
      const pane = panes((rows[0] as Workspace).root)[0]?.id as string;
      return beside ? move(rows, "x", { pane, zone: "right" }, newId) : rows;
    }
    const show = (session: string, beside = false, as = (s: SessionEntry) => s) =>
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: workspaceRows(kept(beside), all.map(as)),
        route: onSession(session),
      });
    /** Each row of the tree: how deep it is, its name, and how its one line ends. */
    const tree = () =>
      [...screen.getByRole("region", { name: /and its sessions$/ }).querySelectorAll<HTMLElement>("[data-depth]")].map(
        (row) =>
          [row.dataset.depth, row.querySelector(".kd-session-name")?.firstChild?.textContent].join(" ") +
          (row.querySelector(".kd-session-end")
            ? ` | ${row.querySelector(".kd-session-end")?.lastChild?.textContent}`
            : ""),
      );
    const DEEP = ["1 team-review | 2h", "1 Account header (2) | 1h", "2 team-review | Approval", "1 code-review | now"];
    const focused = () => document.activeElement?.querySelector(".kd-session-name")?.firstChild?.textContent;
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

    it("has each session in one line right under the one that started it, a review by its skill alone", () => {
      const onPick = show("r2");
      expect(tree()).toEqual(["0 Account header", ...DEEP]);
      const row = list().getByRole("button", { name: /^team-review.*Approval.*under Account header \(2\)$/ });
      expect(row.getAttribute("aria-current")).toBe("true");
      fireEvent.click(list().getByRole("button", { name: /^code-review.*Working/ }));
      expect(onPick).toHaveBeenLastCalledWith("r3");
    });

    it("moves its workspace to a group from the menu of any row in it", () => {
      show("a");
      for (const name of [/^Account header/, /^code-review.*Working/]) {
        const [row] = list().getAllByRole("button", { name });
        fireEvent.contextMenu(row as HTMLElement, { button: 2 });
        expect(screen.getByRole("menuitem", { name: "Move to group" })).toBeTruthy();
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      }
    });

    it("still lists one that needs you once it is folded, and ⇧⌘J stops there", () => {
      localStorage.setItem("moonvane.coordinatorsFolded", "a1");
      const onPick = show("a");
      expect(tree()).toEqual(["0 Account header", "1 team-review | Approval"]);
      fireEvent.keyDown(document.body, { key: "J", metaKey: true, shiftKey: true });
      expect(onPick).toHaveBeenLastCalledWith("r2");
      cleanup();
      show("r3");
      expect(list().getAllByRole("button", { current: true })).toEqual([
        list().getByRole("button", { name: /^Account header/ }),
      ]);
    });

    it("is walked with ← to the session over a row and → to the first under it", () => {
      show("a");
      list()
        .getByRole("button", { name: /^team-review.*Approval/ })
        .focus();
      press("ArrowLeft");
      expect(focused()).toBe("Account header (2)");
      press("ArrowRight");
      expect(focused()).toBe("team-review");
      press("ArrowRight");
      expect(focused()).toBe("team-review");
      press("h");
      press("h");
      expect(focused()).toBe("Account header");
      press("h");
      expect(tree()).toHaveLength(2);
    });

    it("lists the sessions of a split too, with those under each, and counts only its own in the row", () => {
      show("x", true);
      const deeper = DEEP.map((line) => `${Number(line[0]) + 1}${line.slice(1)}`);
      expect(tree()).toEqual(["0 Login", "1 Account header | now", ...deeper, "1 Login | now"]);
      expect(document.querySelector(".kd-workspace-main .kd-session-name")?.textContent).toBe("Login +1 2 panes");
      expect(document.querySelector(".kd-workspace-fly")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Fold its sessions" }));
      expect(tree()).toEqual(["0 Login", "1 team-review | Approval"]);
      // Its own have no row of theirs then either, also one that asks in its chat.
      cleanup();
      show("x", true, (s) => (s.id === "a" ? { ...s, asks: true } : s));
      expect(tree()).toEqual(["0 Login", "1 Account header | now", "1 team-review | Approval"]);
    });

    it("has a coordinator's own sessions say all of theirs, and what one of them started in one line", () => {
      const led = all.map((s) => (s.id === "a" ? { ...s, coordinator: true } : s));
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: workspaceRows(kept(false), led),
        route: onSession("a"),
      });
      expect(tree()).toEqual([
        ...["0 Account header", "1 team-review Account header", "1 Account header (2)", "2 team-review | Approval"],
        "1 code-review Account header",
      ]);
      // The coordinator's row counts those it started, and this isn't one.
      fireEvent.click(screen.getByRole("button", { name: "Fold its sessions" }));
      expect(tree()).toEqual(["0 Account header", "2 team-review | Approval"]);
    });

    it("says on a row what a full one would: a check that failed, a conflict, and the review's whole name once alone", () => {
      const clash = { id: "x", name: "Login", file: "a.ts", path: "src/a.ts", more: 0, parted: "abc" };
      const orphan = { ...entry("r1", "team-review Account header"), short: "team-review" };
      const said = all.map((s) => {
        if (s.id === "b") return { ...s, ring: "done" as const, status: "Done", checked: { tests: "failed" as const } };
        if (s.id === "r3") return { ...s, clashes: [clash] };
        return s.id === "x" ? { ...orphan, id: "x" } : s;
      });
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: workspaceRows(kept(true), said),
        route: onSession("a"),
      });
      expect(tree()).toContain("2 Account header (2) | tests failed");
      expect(tree().at(-1)).toBe("1 team-review Account header | now");
      expect(list().getByRole("button", { name: "Would conflict with Login · a.ts" })).toBeDefined();
    });
  });

  describe("the keys to the session above and below", () => {
    const coordinator = { ...entry("k", "Coordinator · shop-web"), coordinator: true };
    const its = [entry("s1", "Date filter"), entry("s2", "Report export")].map((s) => ({ ...s, startedBy: "k" }));
    const all = [...sessions, coordinator, ...its];
    const cloud = oneRowEach([{ ...entry("cloud:1", "In the cloud"), cloud: true }]);
    /** A cloud session, a group (a, b), a split (c, d) and a coordinator with two sessions, as the sidebar lists them. */
    function everyKind(): WorkspaceEntry[] {
      const newId = counter();
      const alone = sync([], ["k", "s1", "s2"], newId);
      const led = join(join(alone, "s1", "k", newId), "s2", "k", newId).map((w) => ({ ...w, id: `led-${w.id}` }));
      return [...cloud, ...workspaceRows([...layouts(), ...led], all)];
    }
    const ORDER = ["cloud:1", "a", "b", "c", "d", "k", "s1", "s2"];
    const at = (id: string): Route => (id === "cloud:1" ? routeTo({ view: "cloud", id }) : onSession(id));
    const show = (route: Route, over: Partial<Parameters<typeof Window>[0]> = {}) =>
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: everyKind(),
        route,
        ...over,
      });
    const press = (key: string, on: Element = document.body, more = {}) =>
      fireEvent.keyDown(on, { key, metaKey: true, shiftKey: true, ...more });
    /** Something in the shown view, which the keys reach first. */
    function inView<T extends keyof HTMLElementTagNameMap>(tag: T): HTMLElementTagNameMap[T] {
      const el = document.createElement(tag);
      screen.getByRole("main").append(el);
      return el;
    }
    /** What a key goes to from each session in turn; null where it goes nowhere. */
    const goes = (key: string, over = {}) =>
      ORDER.map((id) => {
        const onPick = show(at(id), over);
        press(key);
        cleanup();
        return onPick.mock.lastCall?.[0] ?? null;
      });

    it("go one session at a time through every kind of row, and stop at the ends", () => {
      const [down, up] = ["J", "K"];
      expect(goes(down)).toEqual([...ORDER.slice(1), null]);
      expect(goes(up)).toEqual([null, ...ORDER.slice(0, -1)]);
      const vim = { ...VIM, listWrap: true };
      expect(goes(down, { vim })).toEqual([...ORDER.slice(1), "cloud:1"]);
      expect(goes(up, { vim })).toEqual(["s2", ...ORDER.slice(0, -1)]);
    });

    it("pass over a coordinator's session that the list leaves out", () => {
      localStorage.setItem("moonvane.workspacesShow", "working");
      const works = (s: SessionEntry): SessionEntry => (s.id === "s2" ? { ...s, ring: "working" } : s);
      const rows = everyKind().map((r) => ({ ...r, sessions: r.sessions.map(works) }));
      const onPick = show(onSession("k"), { rows });
      expect(list().queryByRole("button", { name: /^Date filter/ })).toBeNull();
      press("J");
      expect(onPick.mock.calls).toEqual([["s2"]]);
    });

    it("go to the first or the last from a view that shows no session", () => {
      const onPick = show(NEEDS_YOU);
      press("J");
      press("K");
      expect(onPick.mock.calls).toEqual([["cloud:1"], ["s2"]]);
    });

    it("work while you write, and do nothing more while held down", () => {
      const onPick = show(onSession("a"));
      const box = inView("textarea");
      box.value = "a draft";
      press("J", box);
      expect([onPick.mock.calls, box.value]).toEqual([[["b"]], "a draft"]);
      for (const key of ["J", "K"]) press(key, box, { repeat: true });
      expect(onPick).toHaveBeenCalledTimes(1);
    });

    it("wait under an open sheet", () => {
      const onPick = show(onSession("a"));
      const sheet = inView("div");
      sheet.setAttribute("role", "dialog");
      for (const key of ["J", "K"]) press(key, sheet);
      expect(onPick).not.toHaveBeenCalled();
    });

    it("bring the row of the session they show into sight", () => {
      const into = vi.fn();
      const was = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (this: Element) {
        into(this.querySelector(".kd-session-name")?.textContent);
      };
      onTestFinished(() => {
        Element.prototype.scrollIntoView = was;
      });
      show(onSession("s2"));
      expect(into.mock.calls).toEqual([["Report export"]]);
    });
  });

  it("picks the session a pane shows from the split's map", () => {
    const onPick = win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows: workspaceRows(layouts(), sessions),
    });
    fireEvent.click(list().getByRole("button", { name: "Show notes" }));
    expect(onPick).toHaveBeenLastCalledWith("c");
  });

  it("lists a row's members beside it, opens one on a click, and l steps into them while focus is on the row, h back", () => {
    const onPick = win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows: workspaceRows(layouts(), sessions),
    });
    const group = list().getByRole("button", { name: /dotfiles \+1/ });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    const members = within(group.closest(".kd-workspace") as HTMLElement)
      .getAllByRole("button")
      .filter((b) => b.classList.contains("kd-workspace-member"));
    expect(members.map((m) => m.textContent)).toEqual([
      "kladlerWorking · now~/Projects/kladler",
      "dotfilesQuestion · now~/Projects/dotfiles",
    ]);
    fireEvent.click(members[0] as HTMLElement);
    expect(onPick).toHaveBeenLastCalledWith("a");
    act(() => group.focus());
    expect(group.getAttribute("aria-expanded")).toBe("true");
    // l lands on the session the row focuses, the one dropped in last.
    fireEvent.keyDown(group, { key: "l" });
    expect(document.activeElement?.textContent).toBe("dotfilesQuestion · now~/Projects/dotfiles");
    fireEvent.keyDown(document.activeElement as Element, { key: "h" });
    expect(document.activeElement).toBe(group);
  });

  it("moves through a row's members with j and k, and goes back to the row with Esc", () => {
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows: workspaceRows(layouts(), sessions),
    });
    const group = list().getByRole("button", { name: /dotfiles \+1/ });
    act(() => group.focus());
    fireEvent.keyDown(group, { key: "l" });
    fireEvent.keyDown(document.activeElement as Element, { key: "k" });
    expect(document.activeElement?.textContent).toBe("kladlerWorking · now~/Projects/kladler");
    fireEvent.keyDown(document.activeElement as Element, { key: "j" });
    expect(document.activeElement?.textContent).toBe("dotfilesQuestion · now~/Projects/dotfiles");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(document.activeElement).toBe(group);
  });

  describe("a slide-out member's right-click menu", () => {
    function groupWin() {
      const actions = rowActions();
      const onPick = win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: workspaceRows(layouts(), sessions),
        route: onSession("b"),
        rowActions: actions,
      });
      const group = list().getByRole("button", { name: /dotfiles \+1/ });
      const member = within(group.closest(".kd-workspace") as HTMLElement)
        .getByText("kladler", {
          selector: ".kd-session-name",
        })
        .closest("button") as HTMLElement;
      return { actions, onPick, group, member };
    }

    it("acts on that member's session, not the row's or the shown one, and shows nothing", () => {
      const { actions, onPick, member } = groupWin();
      fireEvent.contextMenu(member, { button: 2, clientX: 30, clientY: 40 });
      expect(screen.getByRole("menu", { name: "kladler" })).toBeTruthy();
      expect(member.hasAttribute("data-open")).toBe(true);
      fireEvent.click(screen.getByRole("menuitem", { name: /^Mark done/ }));
      expect(actions.markDone).toHaveBeenCalledExactlyOnceWith("a");
      expect(onPick).not.toHaveBeenCalled();
    });

    it("marks the member open while its menu is, and Esc closes the menu and returns focus to the member", async () => {
      const { member } = groupWin();
      fireEvent.contextMenu(member, { button: 2, clientX: 30, clientY: 40 });
      await waitFor(() => expect(screen.getByRole("menu").contains(document.activeElement)).toBe(true));
      fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
      expect(document.activeElement).toBe(member);
      expect(member.hasAttribute("data-open")).toBe(false);
    });

    it("opens the focused session's right-click menu on a multi-session workspace row without selecting it", () => {
      const { actions, onPick, group } = groupWin();
      const rowEl = group.closest(".kd-workspace-row") as HTMLElement;
      fireEvent.contextMenu(group, { button: 2, clientX: 20, clientY: 20 });
      expect(screen.getByRole("menu", { name: "dotfiles" })).toBeTruthy();
      expect(rowEl.hasAttribute("data-open")).toBe(true);
      fireEvent.click(screen.getByRole("menuitem", { name: /^Rename/ }));
      expect(actions.rename).toHaveBeenCalledExactlyOnceWith("b");
      expect(onPick).not.toHaveBeenCalled();

      // Split rows also open RowMenu for their focused session.
      const splitBtn = list().getByRole("button", { name: /shop \+1/ });
      fireEvent.contextMenu(splitBtn, { button: 2, clientX: 20, clientY: 60 });
      expect(screen.getByRole("menu", { name: "shop" })).toBeTruthy();
      fireEvent.click(screen.getByRole("menuitem", { name: /^Mark done/ }));
      expect(actions.markDone).toHaveBeenCalledExactlyOnceWith("d");
      expect(onPick).not.toHaveBeenCalled();
    });
  });

  it("steps in and out with → and ← alone while Settings' Vim keys are off", () => {
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      rows: workspaceRows(layouts(), sessions),
      vim: { ...VIM, vimKeys: false },
    });
    const group = list().getByRole("button", { name: /dotfiles \+1/ });
    act(() => group.focus());
    fireEvent.keyDown(group, { key: "l" });
    expect(document.activeElement).toBe(group);
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(document.activeElement?.classList.contains("kd-workspace-member")).toBe(true);
    fireEvent.keyDown(document.activeElement as Element, { key: "h" });
    expect(document.activeElement?.classList.contains("kd-workspace-member")).toBe(true);
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(group);
  });

  it("lays out a picked session's workspace in panes when it holds more than that one session", () => {
    const rows = workspaceRows(layouts(), sessions);
    const shape = (session: string) =>
      stageOf(rows, session)?.panes.map((p) => `${p.tabs.map((t) => t.id).join(" ")}>${p.active.id}`);
    // b was dropped in last, so main shows it; the window shows a as soon as it is picked.
    expect(shape("a")).toEqual(["a b>a"]);
    expect(shape("d")).toEqual(["c>c", "d>d"]);
    expect(stageOf(rows, "d")?.dividers.map((d) => [d.dir, d.ratio, d.x, d.w])).toEqual([["row", 0.5, 0, 1]]);
    expect(stageOf(oneRowEach(sessions), "a")).toBeNull();
    expect(stageOf(rows, null)).toBeNull();
  });

  function stage(shown: string) {
    const menu = { mac: true, vimKeys: true, actions: rowActions(), onPlace: vi.fn() };
    const on = {
      onSelect: vi.fn(),
      onOwnRow: vi.fn(),
      onResize: vi.fn(),
      onMaximize: vi.fn(),
      maximized: false,
      ...menu,
    };
    const onMove = vi.fn();
    const row = stageOf(workspaceRows(layouts(), sessions), shown);
    if (!row) throw new Error(`${shown} has no workspace laid out in panes`);
    const { container } = render(<Stage row={row} shown={shown} on={on} onMove={onMove} />);
    return { ...on, onMove, container };
  }

  describe("the panes", () => {
    it("opens a tab's session menu on a right-click, acting on that tab's session and leaving the shown one and the focused pane", () => {
      const { onSelect, actions, onPlace } = stage("d");
      const notes = screen.getByRole("tab", { name: "notes" });
      fireEvent.contextMenu(notes, { button: 2, clientX: 20, clientY: 30 });
      expect(screen.getByRole("menu", { name: "notes" })).toBeTruthy();
      expect(notes.hasAttribute("data-open")).toBe(true);
      fireEvent.click(screen.getByRole("menuitem", { name: /^Rename/ }));
      expect(actions.rename).toHaveBeenCalledExactlyOnceWith("c");
      fireEvent.contextMenu(notes, { button: 2, clientX: 20, clientY: 30 });
      fireEvent.click(screen.getByRole("menuitem", { name: /^Place in this workspace/ }));
      fireEvent.click(screen.getByRole("menuitem", { name: /^Beside/ }));
      expect(onPlace).toHaveBeenCalledExactlyOnceWith("c", "v");
      expect(onSelect).not.toHaveBeenCalled();
      expect(screen.getAllByRole("region").map((p) => p.hasAttribute("data-focused"))).toEqual([false, true]);
      expect(screen.getByRole("tab", { name: "shop" }).getAttribute("aria-selected")).toBe("true");
    });

    it("draws a tab strip per pane, outlines the shown session's pane, and shows a session from its tab", () => {
      const { onSelect, onOwnRow, container } = stage("d");
      const panes = screen.getAllByRole("region");
      expect(panes.map((p) => p.getAttribute("aria-label"))).toEqual(["notes pane", "shop pane"]);
      expect(panes.map((p) => p.hasAttribute("data-focused"))).toEqual([false, true]);
      fireEvent.click(within(panes[0] as HTMLElement).getByRole("tab", { name: "notes" }));
      expect(onSelect).toHaveBeenLastCalledWith("c");
      fireEvent.click(screen.getByRole("button", { name: "Move shop to its own row" }));
      expect(onOwnRow).toHaveBeenLastCalledWith("d");
      expect(container.querySelectorAll(".kd-workspace-pane")).toHaveLength(2);
    });

    it("outlines the pane holding an earlier phase of a plan when that phase is shown", () => {
      const split = stageOf(workspaceRows(layouts(), sessions), "d");
      if (!split) throw new Error("d has no workspace laid out in panes");
      const earlier: SessionEntry = { ...(sessions[3] as SessionEntry), id: "d0" };
      const withEarlier: WorkspaceEntry = {
        ...split,
        sessions: split.sessions.map((s) => (s.id === "d" ? { ...s, earlierPhases: [earlier] } : s)),
        panes: split.panes.map((p) => ({
          ...p,
          tabs: p.tabs.map((t) => (t.id === "d" ? { ...t, earlierPhases: [earlier] } : t)),
          active: p.active.id === "d" ? { ...p.active, earlierPhases: [earlier] } : p.active,
        })),
      };
      render(
        <Stage
          row={withEarlier}
          shown="d0"
          on={{
            onSelect: vi.fn(),
            onOwnRow: vi.fn(),
            onResize: vi.fn(),
            onMaximize: vi.fn(),
            maximized: false,
            mac: true,
            vimKeys: true,
            actions: rowActions(),
            onPlace: vi.fn(),
          }}
          onMove={vi.fn()}
        />,
      );
      const panes = screen.getAllByRole("region");
      expect(panes.map((p) => p.hasAttribute("data-focused"))).toEqual([false, true]);
    });

    it("draws a group's tabs with the shown one selected, and no outline or divider for its one pane", () => {
      stage("a");
      const tabs = screen.getAllByRole("tab");
      expect(tabs.map((t) => [t.textContent, t.getAttribute("aria-selected"), t.getAttribute("tabindex")])).toEqual([
        ["kladler", "true", "0"],
        ["dotfiles", "false", "-1"],
      ]);
      expect(screen.getByRole("region").hasAttribute("data-focused")).toBe(false);
      expect(screen.queryByRole("separator")).toBeNull();
    });

    it("moves between pane tabs with ArrowRight, ArrowLeft, Home, and End", () => {
      const { onSelect } = stage("a");
      const tabs = screen.getAllByRole("tab");
      tabs[0]?.focus();
      fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
      expect(onSelect).toHaveBeenLastCalledWith("b");
      expect(document.activeElement).toBe(tabs[1]);
      fireEvent.keyDown(tabs[0] as HTMLElement, { key: "End" });
      expect(onSelect).toHaveBeenLastCalledWith("b");
      fireEvent.keyDown(tabs[0] as HTMLElement, { key: "Home" });
      expect(onSelect).toHaveBeenLastCalledWith("a");
      fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowLeft" });
      expect(onSelect).toHaveBeenLastCalledWith("b");
    });

    it("moves a divider a twentieth with the arrow keys along its split, and only those", () => {
      const { onResize } = stage("d");
      const divider = screen.getByRole("separator", { name: /Resize panes/ });
      expect(divider.getAttribute("aria-valuenow")).toBe("50");
      fireEvent.keyDown(divider, { key: "ArrowRight" });
      expect(onResize).toHaveBeenLastCalledWith(expect.any(String), 0.55, true);
      fireEvent.keyDown(divider, { key: "ArrowLeft" });
      expect(onResize).toHaveBeenLastCalledWith(expect.any(String), 0.45, true);
      fireEvent.keyDown(divider, { key: "ArrowDown" });
      expect(onResize).toHaveBeenCalledTimes(2);
    });

    it("follows a dragged divider from where it is held, and evens it out on a double-click", () => {
      const { onResize, container } = stage("d");
      const layer = container.querySelector(".kd-workspace-panes") as HTMLElement;
      layer.getBoundingClientRect = () => ({ left: 100, top: 0, width: 1000, height: 600 }) as DOMRect;
      const divider = screen.getByRole("separator");
      divider.setPointerCapture = vi.fn();
      fireEvent.pointerDown(divider, { clientX: 603, pointerId: 1 });
      fireEvent.pointerMove(divider, { clientX: 403, pointerId: 1 });
      expect(onResize).toHaveBeenLastCalledWith(expect.any(String), 0.3, false);
      fireEvent.pointerUp(divider, { clientX: 403, pointerId: 1 });
      expect(onResize).toHaveBeenLastCalledWith(expect.any(String), 0.3, true);
      fireEvent.doubleClick(divider);
      expect(onResize).toHaveBeenLastCalledWith(expect.any(String), 0.5, true);
    });
  });

  describe("the pane keys", () => {
    /** The window on `session` in the layouts above, with e in a row of its own. */
    function paneWin(session: string, over: Partial<Parameters<typeof Window>[0]> = {}) {
      const onPanes = vi.fn();
      const rows = [...workspaceRows(layouts(), sessions), ...oneRowEach([entry("e", "spike")])];
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows,
        route: onSession(session),
        onPanes,
        ...over,
      });
      const pane = (s: string) => rows[1]?.panes.find((p) => p.tabs.some((t) => t.id === s))?.id;
      return { onPanes, rows, pane };
    }
    const leader = (...keys: (string | { key: string; shiftKey: boolean })[]) => {
      fireEvent.keyDown(screen.getByRole("main"), { key: " " });
      for (const k of keys)
        fireEvent.keyDown(document.activeElement ?? document.body, typeof k === "string" ? { key: k } : k);
    };
    const headings = (name: string) =>
      within(screen.getByRole("dialog", { name }))
        .getAllByRole("heading")
        .map((h) => h.textContent);

    it("opens Space w's panel, then Space w m's, and leaves SPACE on until the last key", () => {
      paneWin("c");
      leader("w");
      expect(headings("Space w: Panes")).toEqual(["Focus", "Move to the side", "Split", "Pane"]);
      expect(screen.getByTitle(/Keyboard mode/).textContent).toBe("SPACE");
      fireEvent.keyDown(document.body, { key: "m" });
      expect(headings("Space w m: Into which pane?")).toEqual(["Into the pane"]);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("asks for what each key after Space w does to the shown session's workspace", () => {
      const { onPanes, rows, pane } = paneWin("c");
      leader("w", "l");
      leader("w", { key: "H", shiftKey: true });
      leader("w", "m", "l");
      leader("w", "=");
      leader("w", "h");
      expect(onPanes.mock.calls).toEqual([
        [{ show: "d" }],
        [{ move: "c", to: { row: rows[1]?.id, side: "left" } }],
        [{ move: "c", to: { pane: pane("d"), zone: "centre" } }],
        [{ even: rows[1]?.id }],
        [{ say: "No pane that way" }],
      ]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("dims Space w and keeps it from acting behind the Review tab, where no panes show", () => {
      const { onPanes } = paneWin("c", { route: onSession("c", "review") });
      fireEvent.keyDown(screen.getByRole("main"), { key: " " });
      const w = within(screen.getByRole("dialog", { name: "Space: what comes next" }))
        .getAllByRole("listitem")
        .find((r) => r.textContent?.startsWith("w"));
      expect(w?.getAttribute("aria-disabled")).toBe("true");
      fireEvent.keyDown(document.body, { key: "w" });
      fireEvent.keyDown(document.body, { key: "l" });
      expect(onPanes).not.toHaveBeenCalled();
    });

    it("leaves v, s and t alone with Settings › Vim's Vim keys off, as j and k are", () => {
      const { onPanes } = paneWin("c", { vim: { ...VIM, vimKeys: false } });
      fireEvent.keyDown(list().getByRole("button", { name: /spike/ }), { key: "v" });
      expect(onPanes).not.toHaveBeenCalled();
    });

    it("places the sidebar's session with v, s and t, ahead of a view's own s", () => {
      const { onPanes, pane } = paneWin("c");
      const view = vi.fn();
      window.addEventListener("keydown", view);
      const alone = list().getByRole("button", { name: /spike/ });
      fireEvent.keyDown(alone, { key: "v" });
      fireEvent.keyDown(alone, { key: "s" });
      const group = list().getByRole("button", { name: /dotfiles \+1/ });
      fireEvent.keyDown(group, { key: "t" });
      act(() => group.focus());
      fireEvent.keyDown(group, { key: "l" });
      fireEvent.keyDown(document.activeElement as Element, { key: "t" });
      window.removeEventListener("keydown", view);
      expect(onPanes.mock.calls).toEqual([
        [{ move: "e", to: { pane: pane("c"), zone: "right" } }],
        [{ move: "e", to: { pane: pane("c"), zone: "bottom" } }],
        [{ say: "This row has several sessions: step in with l and pick one" }],
        [{ move: "b", to: { pane: pane("c"), zone: "centre" } }],
      ]);
      expect(view.mock.calls.filter(([e]) => ["v", "s", "t"].includes((e as KeyboardEvent).key))).toEqual([]);
    });

    it("shows the pane keys in the status bar while a workspace's panes show", () => {
      paneWin("c");
      expect(screen.getByRole("contentinfo").textContent).toContain(
        "SpaceWpane keysIn the list:VSTplace beside, below, as a tab",
      );
      cleanup();
      paneWin("e");
      expect(screen.getByRole("contentinfo").textContent).not.toContain("pane keys");
    });

    it("maximizes what stands beside the chat with ⇧⌘S / Ctrl+Shift+S, including INSERT mode, coordinators, and Vim keys off", () => {
      const { onPanes } = paneWin("c", { vim: { ...VIM, vimKeys: false } });
      const box = document.createElement("textarea");
      screen.getByRole("main").appendChild(box);
      box.focus();
      fireEvent.keyDown(box, { key: "S", metaKey: true, shiftKey: true });
      fireEvent.keyDown(screen.getByRole("main"), { key: "s", metaKey: true, shiftKey: true });
      fireEvent.keyDown(box, { key: "S", metaKey: true, shiftKey: true, repeat: true });
      expect(onPanes.mock.calls).toEqual([[{ maximize: "beside" }], [{ maximize: "beside" }]]);

      // Coordinator session allows ⇧⌘S; Linux uses Ctrl+Shift+S.
      cleanup();
      const onCoord = vi.fn();
      win(false, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: oneRowEach([{ ...entry("c1", "Coordinator"), coordinator: true }]),
        route: onSession("c1"),
        onPanes: onCoord,
      });
      fireEvent.keyDown(screen.getByRole("main"), { key: "S", ctrlKey: true, shiftKey: true });
      expect(onCoord.mock.calls).toEqual([[{ maximize: "beside" }]]);

      // Blocked behind Review, on a pull-request review session, or while a dialog/listbox layer is open.
      cleanup();
      const onBlocked = paneWin("c", { route: onSession("c", "review") }).onPanes;
      fireEvent.keyDown(screen.getByRole("main"), { key: "S", metaKey: true, shiftKey: true });
      expect(onBlocked).not.toHaveBeenCalled();

      cleanup();
      const onPull = vi.fn();
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows: oneRowEach([{ ...entry("p1", "PR #1"), pull: true }]),
        route: onSession("p1"),
        onPanes: onPull,
      });
      fireEvent.keyDown(screen.getByRole("main"), { key: "S", metaKey: true, shiftKey: true });
      expect(onPull).not.toHaveBeenCalled();

      cleanup();
      const onLayer = paneWin("c").onPanes;
      const listbox = document.createElement("div");
      listbox.setAttribute("role", "listbox");
      document.body.appendChild(listbox);
      fireEvent.keyDown(screen.getByRole("main"), { key: "S", metaKey: true, shiftKey: true });
      listbox.remove();
      expect(onLayer).not.toHaveBeenCalled();
    });

    it("lists and runs :maximize from the command line with its ⇧⌘S chip", () => {
      const { onPanes } = paneWin("c");
      fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
      const input = screen.getByRole("combobox", { name: "Command" });
      fireEvent.change(input, { target: { value: "maximize" } });
      expect(screen.getByRole("option", { name: /^:maximize(?!-)/ }).textContent).toContain("⇧⌘S");
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onPanes.mock.calls).toEqual([[{ maximize: "beside" }]]);

      cleanup();
      paneWin("c", { route: onSession("c", "review") });
      fireEvent.keyDown(screen.getByRole("main"), { key: ":" });
      fireEvent.change(screen.getByRole("combobox", { name: "Command" }), { target: { value: "maximize" } });
      expect(screen.queryByRole("option", { name: /^:maximize(?!-)/ })).toBeNull();
    });
  });

  describe("dragging a session", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Starts dragging `from`; the drop targets show once the browser has begun the drag. */
    function grab(from: Element) {
      fireEvent.dragStart(from, { dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
      act(() => vi.runAllTimers());
    }
    /** A drag event at a point; jsdom's events have no pointer place of their own. */
    function at(type: "dragOver" | "drop", el: Element, x = 0, y = 0) {
      const e = createEvent[type](el, { dataTransfer: { dropEffect: "" } });
      Object.defineProperties(e, { clientX: { value: x }, clientY: { value: y } });
      return fireEvent(el, e);
    }

    it("takes the pane's side its nearest edge is, within 28% of it, else its middle", () => {
      expect([zoneAt(0.1, 0.5), zoneAt(0.9, 0.4), zoneAt(0.5, 0.2), zoneAt(0.6, 0.75), zoneAt(0.5, 0.5)]).toEqual([
        "left",
        "right",
        "top",
        "bottom",
        "centre",
      ]);
      expect(zoneAt(0.29, 0.5)).toBe("centre");
    });

    it("drops a tab on a pane's side or middle, showing what a drop there does", () => {
      const { onMove, container } = stage("d");
      const shopPane = workspaceRows(layouts(), sessions).find((r) => r.panes.length > 1)?.panes[1]?.id;
      expect(container.querySelector(".kd-workspace-drop")).toBeNull();
      grab(screen.getByRole("tab", { name: "notes" }));
      const layers = container.querySelectorAll<HTMLElement>(".kd-workspace-drop");
      expect(layers).toHaveLength(2);
      const shop = layers[1] as HTMLElement;
      shop.getBoundingClientRect = () => ({ left: 500, top: 0, width: 500, height: 600 }) as DOMRect;
      expect(at("dragOver", shop, 980, 300)).toBe(false);
      expect(shop.textContent).toBe("Split right");
      at("dragOver", shop, 750, 300);
      expect(shop.textContent).toBe("Add as a tab");
      at("dragOver", shop, 750, 20);
      expect(shop.textContent).toBe("Split up");
      at("drop", shop, 750, 20);
      expect(onMove).toHaveBeenCalledWith("c", { pane: shopPane, zone: "top" });
      expect(container.querySelector(".kd-workspace-drop")).toBeNull();
    });

    it("drops a slide-out member on 'Drop here for its own row', and on no other row", () => {
      const onMove = vi.fn();
      const rows = workspaceRows(layouts(), sessions);
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        rows,
        route: onSession("d"),
        onMove,
      });
      const split = list()
        .getByRole("button", { name: /shop \+1/ })
        .closest(".kd-workspace") as HTMLElement;
      grab(list().getAllByRole("button", { name: /^kladler/ })[0] as HTMLElement);
      expect(screen.getByText("Drop on a pane's edge to split it, or in its middle to add a tab")).toBeTruthy();
      // Not taken: a drop in the list never joins two workspaces.
      expect(at("dragOver", split)).toBe(true);
      const own = screen.getByText("Drop here for its own row");
      expect(at("dragOver", own)).toBe(false);
      expect(own.hasAttribute("data-over")).toBe(true);
      at("drop", own);
      expect(onMove).toHaveBeenCalledExactlyOnceWith("a", "own");
      expect(screen.queryByText("Drop here for its own row")).toBeNull();
    });

    it("offers a coordinator and its sessions no pane of another workspace, and no other session one of theirs", () => {
      const newId = counter();
      const w = sync([], ["l", "m", "n"], newId);
      const rows = workspaceRows(join(w, "m", "l", newId), [
        { ...entry("l", "lead"), coordinator: true },
        { ...entry("m", "lane"), startedBy: "l" },
        entry("n", "other"),
      ]);
      const shows = (id: string, dragged = /^lane/) => {
        win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { rows, route: onSession(id) });
        const row = list().getByRole("button", { name: dragged }).closest(".kd-workspace") as HTMLElement;
        grab(row);
        expect(screen.queryByText("Drop here for its own row")).toBeNull();
      };
      shows("n");
      expect(screen.getByText("It stays with its coordinator")).toBeTruthy();
      cleanup();
      shows("l");
      expect(screen.getByText("Drop on a pane's edge to split it, or in its middle to add a tab")).toBeTruthy();
      cleanup();
      shows("l", /^other/);
      expect(screen.getByText("Only sessions a coordinator started go beside it")).toBeTruthy();
      cleanup();
      shows("n", /^lead/);
      expect(screen.getByText("Only sessions a coordinator started go beside it")).toBeTruthy();
    });

    it("drags a row with several sessions as one, which no pane takes", () => {
      const rows = [...workspaceRows(layouts(), sessions), ...oneRowEach([entry("e", "notes2")])];
      const hint = "Drop on a pane's edge to split it, or in its middle to add a tab";
      win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { rows });
      const row = list()
        .getByRole("button", { name: /shop \+1/ })
        .closest(".kd-workspace") as HTMLElement;
      const sidebar = row.parentElement as HTMLElement;
      grab(row.querySelector(".kd-workspace-row") as HTMLElement);
      expect(screen.queryByText(hint)).toBeNull();
      expect(screen.queryByText("Drop here for its own row")).toBeNull();
      expect(row.dataset.dragged).toBe("away");
      expect(at("dragOver", sidebar)).toBe(false);
      expect(row.dataset.dragged).toBe("gap");
      fireEvent.dragEnd(row);
      expect(row.dataset.dragged).toBeUndefined();
      // A session alone in its row is its workspace, and a pane takes it too. It has a row of its own already.
      grab(
        list()
          .getByRole("button", { name: /^notes2/ })
          .closest(".kd-workspace") as HTMLElement,
      );
      expect(screen.getByText(hint)).toBeTruthy();
      expect(screen.queryByText("Drop here for its own row")).toBeNull();
    });

    it("ends a drag let go anywhere else, as the browser's Esc does", () => {
      const onMove = vi.fn();
      win(true, [entry("x", "one"), entry("y", "two")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
        onMove,
      });
      const row = list().getByRole("button", { name: /^one/ }).closest(".kd-workspace") as HTMLElement;
      // The window says so for as long as the drag lasts: the slide-outs let drops through by it.
      const dragging = () => row.closest(".kd-window")?.getAttribute("data-dragging");
      expect(dragging()).toBe("false");
      grab(row);
      expect(screen.getByText(/^Drop on a pane's edge/)).toBeTruthy();
      expect(dragging()).toBe("true");
      fireEvent.dragEnd(row);
      expect(screen.queryByText(/^Drop on a pane's edge/)).toBeNull();
      expect(dragging()).toBe("false");
      // Cancelled before the drop targets showed: they never do.
      fireEvent.dragStart(row, { dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
      fireEvent.dragEnd(row);
      act(() => vi.runAllTimers());
      expect(screen.queryByText(/^Drop on a pane's edge/)).toBeNull();
      // The page's own dragend ends it too, as when the dragged row left mid-drag.
      grab(row);
      fireEvent.dragEnd(window);
      expect(screen.queryByText(/^Drop on a pane's edge/)).toBeNull();
      expect(onMove).not.toHaveBeenCalled();
    });
  });

  it("leaves out a session with no row of its own, and a pane or row left with none", () => {
    const rows = workspaceRows(
      layouts(),
      sessions.filter((s) => s.id !== "c" && s.id !== "a"),
    );
    expect(rows.map((r) => r.sessions.map((s) => s.id))).toEqual([["b"], ["d"]]);
    expect(rows[1]?.panes).toHaveLength(1);
  });

  it("keeps the rail's icons visible while clipping only text labels and key chips", () => {
    const css = readFileSync("src/renderer/window/window.css", "utf8");
    const narrow = /\.kd-window\[data-rail="true"\] \{([\s\S]*?)\n\}/.exec(css)?.[1];
    expect(narrow).toMatch(/\.kd-sidebar-words,\s*\.kd-session-words,[^{]*\{[^}]*clip-path: inset\(50%\)/);
    win(true, []);
    const entries = [...document.querySelectorAll<HTMLElement>(".kd-sidebar-entry")];
    expect(entries.length).toBeGreaterThanOrEqual(4);
    for (const entry of entries) {
      expect(entry.querySelector(":scope > .kd-ring, :scope > .kd-sidebar-plus")).not.toBeNull();
      expect(entry.querySelector(":scope > .kd-sidebar-words > .kd-sidebar-entry-name")).not.toBeNull();
    }
  });
});

describe("window-wide folder drop", () => {
  function wrappedWindow(opts: {
    sessions: SessionEntry[];
    onDropFolder?: (folder: File) => void;
    disabled?: boolean;
    children?: ReactNode;
  }) {
    const onDropFolder = opts.onDropFolder ?? vi.fn();
    render(
      <FolderDrop disabled={opts.disabled ?? false} onDropFolder={onDropFolder}>
        <Window
          pullsCrumb={null}
          zen={null}
          mac={true}
          rows={oneRowEach(opts.sessions)}
          waiting={0}
          pulls={0}
          work={0}
          workStatus=""
          workCrumb={null}
          pullsStatus={null}
          go={vi.fn()}
          onNext={vi.fn()}
          onWay={() => false}
          ways={{ back: false, forward: false }}
          onSideButton={() => () => undefined}
          onNew={vi.fn()}
          onLibrary={vi.fn()}
          onShortcuts={vi.fn()}
          onPalette={vi.fn()}
          onRename={vi.fn()}
          onMarkDone={vi.fn()}
          onArchive={vi.fn()}
          onHandOff={vi.fn()}
          onPanes={vi.fn()}
          rowActions={rowActions()}
          route={opts.sessions[0] ? onSession(opts.sessions[0].id) : HOME}
          behind={opts.sessions[0] ? onSession(opts.sessions[0].id) : HOME}
          meters={null}
          setup={null}
          scheduled={null}
          newerBuild={null}
          banner={null}
          onPick={vi.fn()}
          onTheme={vi.fn()}
          onZoom={vi.fn()}
          onSettings={vi.fn()}
          onTour={vi.fn()}
          onSetup={vi.fn()}
          tourCrumb=""
          clear={{ count: () => 0, open: () => undefined }}
          onFeedback={vi.fn()}
          onDropFolder={onDropFolder}
          notice={null}
          onNotice={vi.fn()}
          vim={VIM}
          messages={[]}
        >
          {opts.children ?? <p>active session stage</p>}
        </Window>
      </FolderDrop>,
    );
    return onDropFolder;
  }

  it("shows the drop overlay and hands on the folder when one is dropped while a session is already active", () => {
    const onDropFolder = wrappedWindow({
      sessions: [entry("a", "kladler"), entry("b", "dotfiles")],
    });
    const stage = screen.getByText("active session stage");
    const folder = new File([], "new-repo");

    fireEvent.dragEnter(stage, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(screen.getByText("Drop folder to start a new session")).toBeTruthy();

    fireEvent.dragOver(stage, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(screen.getByText("Drop folder to start a new session")).toBeTruthy();

    fireEvent.drop(stage, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(screen.queryByText("Drop folder to start a new session")).toBeNull();
    expect(onDropFolder).toHaveBeenCalledExactlyOnceWith(folder);
  });

  it("hides the overlay on dragLeave and ignores image-only or disabled internal session drags", () => {
    const onDropFolder = wrappedWindow({
      sessions: [entry("a", "kladler")],
    });
    const stage = screen.getByText("active session stage");
    const folder = new File([], "new-repo");
    const image = new File(["png"], "shot.png", { type: "image/png" });

    fireEvent.dragEnter(stage, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(screen.getByText("Drop folder to start a new session")).toBeTruthy();
    fireEvent.dragLeave(stage, { relatedTarget: null });
    expect(screen.queryByText("Drop folder to start a new session")).toBeNull();

    // Image-only drags stay for the chat composer, not folder drop.
    fireEvent.dragOver(stage, {
      dataTransfer: { types: ["Files"], items: [{ kind: "file", type: "image/png" }], files: [image] },
    });
    expect(screen.queryByText("Drop folder to start a new session")).toBeNull();
    fireEvent.drop(stage, { dataTransfer: { types: ["Files"], files: [image] } });
    expect(onDropFolder).not.toHaveBeenCalled();

    cleanup();
    const disabledDrop = wrappedWindow({
      sessions: [entry("a", "kladler")],
      disabled: true,
    });
    const stage2 = screen.getByText("active session stage");
    fireEvent.dragOver(stage2, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(screen.queryByText("Drop folder to start a new session")).toBeNull();
    fireEvent.drop(stage2, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(disabledDrop).not.toHaveBeenCalled();
  });

  it("does not duplicate handling when the empty sidebar target handles a drop", () => {
    const onDropFolder = wrappedWindow({ sessions: [] });
    const folder = new File([], "shop");
    const empty = screen.getByRole("region", { name: "No sessions yet" });
    fireEvent.drop(empty, { dataTransfer: { types: ["Files"], files: [folder] } });
    expect(onDropFolder).toHaveBeenCalledExactlyOnceWith(folder);
  });
});

describe("a review session's row", () => {
  const pull = {
    organization: "contoso",
    repositoryId: "r1",
    id: 1482,
    title: "Retry",
    repository: "web",
    source: "x",
  };
  const files = { viewed: 12, all: 40 };
  const said = { key: "a/b/1482", id: 1482, title: "Retry", drafts: 3, comments: 2, files, landed: null, zen: null };

  it("is named after the pull request, and says how many files are viewed and how many drafts wait", () => {
    expect(nameOf({ cwd: "/clones/r1-pr-1482", task: "Reads the pull request", pull })).toBe("!1482 Retry");
    const row = entry("a", nameOf({ cwd: "/", pull }));
    expect(reviewRow(row, pull, said)).toMatchObject({
      pull: true,
      status: "Reviewing · 12 of 40 files · 3 drafts",
      path: "web @ x",
    });
    expect(reviewRow(row, pull, { ...said, drafts: 1, files: null }).status).toBe("Reviewing · 1 draft");
    expect(reviewRow({ ...row, status: "Working" }, pull, undefined).status).toBe("Reviewing");
    expect(reviewRow({ ...row, status: "Done" }, pull, said).status).toBe("Done · 3 drafts");
    expect(reviewRow({ ...row, status: "Done" }, pull, { ...said, drafts: 0 }).status).toBe("Done");
    for (const status of ["Stopped", "Starting"]) expect(reviewRow({ ...row, status }, pull, said).status).toBe(status);
    const waits = { ...row, ring: "waiting" as const, status: "Needs you · push 3 came" };
    expect(reviewRow(waits, pull, said)).toMatchObject({ ring: "waiting", status: "Needs you · push 3 came" });
  });

  it("takes Mark done and Archive, and no key that renames it or opens its folder in another session", () => {
    const acts = {
      go: vi.fn(),
      onRename: vi.fn(),
      onHandOff: vi.fn(),
      onMarkDone: vi.fn(),
      onArchive: vi.fn(),
      rowActions: rowActions(),
    };
    const row = reviewRow(entry("a", "!1482 Retry"), pull, said);
    win(true, [row], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      ...acts,
      pullsStatus: "Reviewing !1482 · 3 comments drafted",
    });
    const press = (key: string, more = {}) => fireEvent.keyDown(document.body, { key, metaKey: true, ...more });
    press("r");
    press("r", { shiftKey: true });
    press("h", { shiftKey: true });
    press("e", { shiftKey: true });
    fireEvent.keyDown(document.body, { key: "n", code: "KeyN", metaKey: true, altKey: true });
    for (const act of [acts.onRename, acts.go, acts.onHandOff, acts.rowActions.newIn, acts.rowActions.backToCli])
      expect(act).not.toHaveBeenCalled();
    press("d");
    press("Backspace");
    expect(acts.onMarkDone).toHaveBeenCalledOnce();
    expect(acts.onArchive).toHaveBeenCalledOnce();
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe("Azure DevOps/!1482 Retry");
    expect(screen.getByText("Reviewing !1482 · 3 comments drafted")).toBeTruthy();
    fireEvent.contextMenu(screen.getByRole("button", { name: /!1482 Retry/ }), { button: 2, clientX: 30, clientY: 40 });
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent?.replace(/[⌘⌫D›]+$/, ""));
    expect(items).toEqual([
      ...[
        "Mark done",
        "Place in this workspace",
        "Move to group",
        "Pin workspace",
        "Move up⌥↑",
        "Move down⌥↓",
        "Archive",
      ],
    ]);
  });
});
