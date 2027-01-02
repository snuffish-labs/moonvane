import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import type { ProviderId } from "@moonvane/core/protocol";
import {
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LandsOn } from "../../main/sessions/sessions.js";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { Way, WindowControlAction } from "../../shared/ipc.js";
import { systemText } from "../../shared/key-map.js";
import type { Place } from "../../shared/place.js";
import type { VimSettings, Zoom } from "../../shared/settings.js";
import type { Checked } from "../../shared/test-runs.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { Ahead, Clash, Since, WorkLeft } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen, sheetOpen } from "../../ui/sheet-open.js";
import { boundKeys, type Chips, isKey, isMenuKey, useKeys, wayOf } from "../bound-keys.js";
import { OPEN_SUBAGENTS } from "../chat/open-subagents.js";
import { ranked } from "../fuzzy.js";
import { ChatHelpKeys, HelpInBar } from "../help/HelpInBar.js";
import { useHelp } from "../help/helping.js";
import { modKey, pressed, WAY_KEYS, windowKey } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { hasMultipleProviders } from "../parts/provider-badge.js";
import { PlaceSwitch } from "../places/PlaceSwitch.js";
import type { Choice } from "../places/places.js";
import { CursorPlace } from "../review/CursorPlace.js";
import { TOGGLE_ZEN } from "../review/toggle-zen.js";
import { partOfSettings } from "../settings/place.js";
import { dispatchSurfaceCommand } from "../surface/surface-commands.js";
import { CommandLine, type LineCommand, useCommandLine } from "./command-line.js";
import type { SessionDrag } from "./drag.js";
import { focusMessageBox, focusPane, keepFocus, moveBy, normalKey, useKeyMode, useViewFocus } from "./focus.js";
import { isShown, listed, useFolded } from "./folded.js";
import type { Groups } from "./groups.js";
import { HintLayer, useHints } from "./hints.js";
import { useLeader } from "./leader.js";
import { MoreMenu } from "./MoreMenu.js";
import { uncoverChat } from "./maximize.js";
import { MessagesList, type News, type StatusMessage, useMessagesList } from "./messages.js";
import { PlaceMenu } from "./PlaceMenu.js";
import { type PaneIntent, paneKeys, placeKey } from "./pane-keys.js";
import { useRailWords } from "./rail-words.js";
import {
  backFrom,
  type Go,
  isCover,
  overOf,
  type Route,
  rowOf,
  type SessionAt,
  sessionOf,
  type View,
} from "./route.js";
import type { RowActions } from "./row-menu.js";
import type { RowOrder } from "./row-order.js";
import { canLeave, stageOf, waitsAloud, whyNotIn } from "./sessions.js";
import { useSidebar } from "./sidebar.js";
import { type Clear, OnlySome, ViewMenu } from "./ViewMenu.js";
import { Ways } from "./Ways.js";
import { WorkspaceList } from "./WorkspaceList.js";
import { WorkspaceRow } from "./WorkspaceRow.js";

const LeaderPanel = lazyView(async () => (await import("./LeaderPanel.js")).LeaderPanel);

/** One row of the sidebar's SESSIONS list. */
export interface SessionEntry {
  id: string;
  name: string;
  /** Which provider runs this session; absent for Claude. */
  provider?: ProviderId;
  ring: RingState;
  status: string;
  /** How long its status has read so; absent where the status says all there is, as a coordinator's on its sessions. */
  age?: string;
  /** How far its checklist is while Claude works on it, "4 of 8", which its row says before the status. */
  steps?: string | undefined;
  path: string;
  /**
   * The repository its folder is in, or that folder outside git, and the branch there unless it is the default one,
   * which the list groups by; absent until they are known. `elsewhere`: it works in a folder that is on another branch, so
   * what isn't committed there isn't this one's.
   */
  at?: { repository: Place; folder: string; branch?: string; elsewhere?: true } | undefined;
  /** What its row says in place of `path` under a heading, which says the rest; "" when that is all of it. */
  where?: string;
  /** Its whole folder, on hover, where `path` names a repository and branch in its place. */
  folder?: string;
  /** The folder the breadcrumb names in place of the path: where the coordinator that started it works. */
  project?: string;
  /** When a turn in it last started or ended, which Recent activity sorts by. */
  activeAt?: number;
  /** Whether Claude asked you something in its chat, which its status doesn't say. */
  asks?: boolean;
  /** What its folder holds that isn't committed or pushed; null when that couldn't be read, absent for nothing. */
  workLeft?: WorkLeft;
  /** Its pull request ended with something in it that never went out, which its status says in place of `workLeft`. */
  unsent?: boolean;
  /** It stopped by itself or couldn't start, which its ring says only under a coordinator. */
  failed?: boolean;
  /** What changed in its folder since you looked at it, and when that count began; absent for nothing. */
  since?: Since & { at: number };
  /** The sessions its work would conflict with if merged now; absent for none. */
  clashes?: readonly Clash[];
  /** Where its branch lands, for its menu; absent when there is nothing to choose. */
  landsOn?: LandsOn;
  /** What happens to its folder's branch, a line each. */
  branch?: readonly string[];
  /** How its work was checked, on a row that says Done. */
  checked?: Checked;
  /** Marked done, so its menu offers Mark not done. */
  done?: boolean;
  /** Its process isn't running, so its menu's Back to CLI is off. */
  stopped?: boolean;
  /** Its view shows the starting state, so its menu's Hand off is off. */
  starting?: boolean;
  /** Claude can't change files in it, so its menu's Run as phases is off. */
  readOnly?: boolean;
  /** A coordinator (decision 0071): it changes no file, so it has no Review tab and is neither handed off nor run as phases. */
  coordinator?: boolean;
  /** What it is called right under the session that started it, whose name then needs no saying again; absent for `name`. */
  short?: string;
  /** What it is known by across launches, as its `id` isn't: what its fold is kept under. */
  link?: string;
  /** The session it stands under and whose row it stays in: the coordinator that started it, or the one it was started from. */
  startedBy?: string;
  /** Others stand under it. */
  leads?: boolean;
  /** A review of another session's changes whose findings you sent or discarded, or that found none. */
  dealtWith?: boolean;
  /** No message was sent in it. */
  unused?: boolean;
  /** Archiving it would lose or stop something: what you wrote, a review's findings, a server, work on its way out. */
  keeps?: boolean;
  /** It waits to start (plan CO10): with no folder yet it has no Review tab, and can't be marked done or run as phases. */
  queued?: boolean;
  /** It is on your own server, by its name: what acts on a folder or a terminal of this computer is off. */
  server?: string;
  /** What comes along when it is brought home from there: `the chat and 2 commits`. Absent while it can't be. */
  brings?: string;
  /** The work item it was started from. */
  item?: WorkItemKey;
  /** A review session (RS2): its row starts with the pull request's icon, and it isn't renamed or handed off. */
  pull?: boolean;
  /** It started on a schedule: its row starts with a clock. */
  scheduled?: boolean;
  /** Where its pull request is, as the breadcrumb names it. */
  host?: string;
  /** The session of your own pull request, whose state can need a second line. */
  own?: true;
  /** A cloud session (decision 1546): claude.ai runs it, so it is in no pane and has only its row to remove. */
  cloud?: true;
  /** A cloud session with work to bring home: it pushed, and that wasn't merged. */
  bringsHome?: true;
  /** What a cloud session that is done pushed, for a line under its status. */
  pushed?: Ahead;
  /** When a cloud session was brought home, for a line under that. */
  home?: string;
  /** On a plan's row (plan HO3a): its earlier phases' sessions, which have no row of their own. */
  earlierPhases?: readonly SessionEntry[];
}

/** One pane of a workspace, for the row's pane map: its place as shares of the whole, its tabs and the one shown. */
export interface PaneEntry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tabs: readonly SessionEntry[];
  active: SessionEntry;
}

/** A divider between a split's two sides: the split, its share, and the space both sides take as shares of the whole. */
export interface DividerEntry {
  split: string;
  dir: "row" | "col";
  ratio: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * One row of the sidebar's WORKSPACES (decision 0026): its sessions pane by pane, its panes and dividers, and the
 * session it opens.
 */
export interface WorkspaceEntry {
  id: string;
  sessions: readonly SessionEntry[];
  panes: readonly PaneEntry[];
  dividers: readonly DividerEntry[];
  focus: SessionEntry;
  /** Its place among the pinned ones, lowest first; absent while it isn't pinned. */
  pinned?: number;
  /** The id of the group of yours it is in. */
  group?: string;
  /** The row of the cloud session it goes on from, which it stands right under, and what it is called there. */
  under?: { row: string; name: string };
}

interface WindowProps {
  /** macOS: the title bar leaves room for the traffic lights, and ⌘ is the shortcut key (Ctrl elsewhere). */
  mac: boolean;
  /** The user's default provider from Settings; defaults to Claude. */
  defaultProvider?: ProviderId;
  /** In the order shown, which ⌘1–9 go by. */
  rows: readonly WorkspaceEntry[];
  /** How the rows are grouped and sorted, which of them show, and what holds them still. */
  order: Omit<RowOrder, "rows" | "onPin">;
  /** Clear sessions, and how many it has ticked when it opens, counted only when asked. */
  clear: Clear;
  /** Your groups over the rows, and the one you are naming. */
  groups: Groups;
  /** "4 moved since 09:53", beside the list's heading; absent while no row counts changes. */
  moved?: string | null;
  /** How many cards wait in Needs you. */
  waiting: number;
  /** How many pull requests want something from you. */
  pulls: number;
  /** Whether Pull requests lists GitHub's too, so that no one place names it. */
  pullsFromBoth?: boolean;
  /** Your open work items in Azure DevOps, counted in the sidebar, and the status bar's words on them. */
  work: number;
  workStatus: string;
  /** The status bar's words on home for a work item (board start): "from" and its number. */
  homeStatus?: string | null;
  /** The breadcrumb's words while a work item is open in Work (board item): its number and title. */
  workCrumb: string | null;
  /** The places the shown list can be narrowed to; null for a view that is no such list. */
  places?: readonly Choice[] | null;
  /** The status bar's words while Pull requests shows, once the inbox has synced, or while a review session does. */
  pullsStatus: string | null;
  /** The breadcrumb's words while a teammate's pull request is open in Pull requests (board V-PR): "!1482 Title". */
  pullsCrumb: string | null;
  /** The place its breadcrumb names: where the open pull request is. */
  pullsHost?: string | undefined;
  /** Where the open review is in zen mode, which hides the sidebar; false out of it, null with none open. */
  zen: string | false | null;
  /** The breadcrumb's words while a session's Review is in zen mode (board ZS-change): "Review · Whole session". */
  zenCrumb?: string | null;
  /** Where the window is, which its sidebar and title bar mark, and what takes it to another view. */
  route: Route;
  /** What Settings and the Tour go back to; the same as `route` in every other view. */
  behind: Route;
  go: Go;
  /** Shows a session: a click on its row, ⌘1–9 or its name on the command line. */
  onPick: (session: string) => void;
  /** ⌘J: the next card that waits. */
  onNext: () => void;
  /** Goes back or forward through where the window was; false at the end. */
  onWay: (way: Way) => boolean;
  /** Whether there is a step to take, each way. */
  ways: Record<Way, boolean>;
  /** Calls `fn` for the mouse's side buttons. Returns its unsubscribe. */
  onSideButton: (fn: (way: Way) => void) => () => void;
  /** ⌘N and ⇧⌘N: home, where a session starts. */
  onNew: () => void;
  /** ⇧⌘Y: the Library, or from the session that makes a template's draft, the view of that draft there. */
  onLibrary: () => void;
  /** A folder dropped on the sidebar's "No sessions yet": home opens on it. */
  onDropFolder: (folder: File) => void;
  /** `?`: the shortcuts sheet. */
  onShortcuts: () => void;
  /** ⌘K: the palette. */
  onPalette: () => void;
  /** The title bar's light or dark switch. */
  onTheme: () => void;
  /** Zooms every window, as ⌘+ and ⌘− do (:zoom-in, :zoom-out, :zoom-reset). */
  onZoom: (zoom: Zoom) => void;
  /** The title bar's traffic-light controls off macOS (close, minimise, maximise). */
  onWindowControl?: (action: WindowControlAction) => void;
  /** ⌘, and Space ,: Settings. */
  onSettings: () => void;
  /** The sidebar's Tour and :tour. F1 is the application menu's. */
  onTour: () => void;
  /** :setup, the guided start again. */
  onSetup: () => void;
  /** The feature the Tour shows, by its name; empty until its list has loaded. */
  tourCrumb: string;
  /** Settings › Vim: whether the Vim-style keys act, the mode chip shows, the hints' letters, lists that wrap. */
  vim: VimSettings;
  /** Space f: Send feedback, as ⇧⌘F does. */
  onFeedback: () => void;
  /** ⌘R: rename the selected session. */
  onRename: () => void;
  /** ⌘D: mark the selected session done, or not done. */
  onMarkDone: () => void;
  /** ⌘⌫: archive the selected session. */
  onArchive: () => void;
  /** ⇧⌘H: the handoff sheet for the selected session. */
  onHandOff: () => void;
  /** A pane key: Space w and a key, or v, s or t on a sidebar row (plan M8 WS5). */
  onPanes: (intent: PaneIntent) => void;
  /** Said at the status bar's left end in place of what the shown session is doing, such as an error. */
  notice: string | null;
  /** Says something of the window's own at the status bar, as `notice`. */
  onNotice: (said: News) => void;
  /** What the status bar said before, newest first: a click on it, Space e or :messages lists them. */
  messages: readonly StatusMessage[];
  /** The usage meters, at the sidebar's foot. */
  meters: ReactNode;
  /** What MoonVane uses of the computer, over the meters. */
  performance?: ReactNode;
  /** Home's setup checks, above the meters; null on every other view. */
  setup: ReactNode;
  /** The sessions that start on a schedule, under the workspaces; null while there is none. */
  scheduled: ReactNode;
  /** A newer build of MoonVane, over the meters; null while there is none. */
  newerBuild: ReactNode;
  /** A banner across the window under the title bar, such as the plan's limit; usually nothing. */
  banner: ReactNode;
  /** How the pipelines do, in the title bar; nothing while none has run. */
  pipelines?: ReactNode;
  /** The shown session's menu (model · effort · ctx), at the status bar's right end; nothing outside a session. */
  sessionMenu?: ReactNode;
  /** What is dragged (WS4): a row up or down the list, or a session onto a pane or "Drop here for its own row". */
  drag: SessionDrag;
  /** What a session row's right-click menu does to the row's session, shown or not. */
  rowActions: RowActions;
  /** The selected session's view. */
  children: ReactNode;
}

/** Whether a key went to a sheet or popover, or any dialog is open over the window. */
const inDialog = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role="dialog"]') !== null;
const underDialog = (target: EventTarget | null) => inDialog(target) || sheetOpen();
// The palette's key still opens it once focus has left an open sheet; other shortcuts wait for it to close.
const skipsKey = (e: KeyboardEvent, mac: boolean) =>
  inDialog(e.target) || (sheetOpen() && !isKey(e, "window.palette", mac));
const onMainTab = (main: HTMLElement | null) => {
  const active = document.activeElement;
  return active instanceof Element && main?.contains(active) === true && active.closest('[role="tab"]') !== null;
};
/** Keeps focus on the tablist when switching Coordinator tabs by click or arrow keys. */
function useRouteFocus(main: RefObject<HTMLElement | null>, viewKey: string, tabKey: string): void {
  const at = useRef({ viewKey, tabKey, n: 0 });
  if (at.current.viewKey !== viewKey) {
    at.current = { viewKey, tabKey, n: at.current.n + 1 };
  } else if (at.current.tabKey !== tabKey) {
    at.current = { viewKey, tabKey, n: onMainTab(main.current) ? at.current.n : at.current.n + 1 };
  }
  useViewFocus(main, String(at.current.n));
}

/**
 * Back and forward, by their keys and the mouse's side buttons, but not from under a sheet. `onGone` once there was a
 * step to take, since the view that then shows gets the focus.
 */
function useWays(
  { onWay, onSideButton }: Pick<WindowProps, "onWay" | "onSideButton">,
  mac: boolean,
  onGone: () => void,
): (way: Way) => boolean {
  const gone = useRef(onGone);
  gone.current = onGone;
  const go = useCallback(
    (way: Way) => {
      const isGone = !sheetOpen() && onWay(way);
      if (isGone) gone.current();
      return isGone;
    },
    [onWay],
  );
  useEffect(() => onSideButton((way) => void go(way)), [onSideButton, go]);
  useEffect(() => {
    // Before what has the focus: a row of tabs goes to the next one on any arrow, and a text's cursor moves.
    const onKey = (e: KeyboardEvent) => {
      const way = wayOf(e, mac);
      if (way === null || sheetOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      // Held down, it would go all the way.
      if (!e.repeat) go(way);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, mac]);
  return go;
}

type Over = SessionAt["over"];

/** The shown session, null while another view shows, and what stands over its chat. */
type OnShown = { session: string | null; over: Over; onOver: (over: Over) => void };

type KeyProps = OnShown &
  Pick<
    WindowProps,
    | "rows"
    | "go"
    | "onPick"
    | "onNext"
    | "onNew"
    | "onLibrary"
    | "onPalette"
    | "onRename"
    | "onMarkDone"
    | "onArchive"
    | "onHandOff"
    | "onPanes"
    | "onSettings"
    | "onTour"
    | "onSetup"
    | "onFeedback"
    | "onShortcuts"
  > & {
    /** The selected session reviews a pull request (RS2), so only Mark done and Archive act on it. */
    pull: boolean;
    /** The selected session is a coordinator or queued, so Review and Hand off don't act on it. */
    coordinator: boolean;
    /** The selected session is on your own server. */
    server: boolean;
    /** The selected session waits to start, so Mark done doesn't act on it. */
    queued: boolean;
    /** Removes the shown cloud session row on ⌘⌫; null outside a cloud view. */
    onRemoveCloud: (() => void) | null;
    /** ⇧⌘B: the sidebar's rail, or its full width. */
    onSidebar: () => void;
    /** The row of the sidebar that shows, by its session's id; null in the other views. */
    at: string | null;
    /** Settings › Vim's Wrap at the ends. */
    wrap: boolean;
    /** The rows that no folded heading hides, which the keys go by. */
    listed: readonly WorkspaceEntry[];
    /** Whether the sessions a row lists under its first are folded. */
    folded: (row: WorkspaceEntry) => boolean;
    /** Keeps the rows still, since you step through them. */
    onStep: () => void;
  };

/** The shortcuts that act on the selected session. */
const SESSION_KEYS = [
  "session.review",
  "session.app",
  "session.templates",
  "session.shell",
  "session.maximize",
  "session.rename",
  "session.done",
  "session.archive",
  "session.handoff",
] as const satisfies readonly ShortcutId[];
type SessionKey = (typeof SESSION_KEYS)[number];

/** What a coordinator has none of. */
const NOT_A_COORDINATORS: readonly SessionKey[] = [
  "session.review",
  "session.app",
  "session.templates",
  "session.shell",
  "session.handoff",
];
/** What one on your own server has: the rest acts on a folder, a terminal or the record of this computer. */
const ON_A_SERVER: readonly SessionKey[] = ["session.review", "session.archive", "session.maximize"];
/** Held down, they would go on to archive the session shown next, or do and undo what they do in turn. */
const NOT_HELD: readonly SessionKey[] = [
  "session.archive",
  "session.maximize",
  "session.app",
  "session.templates",
  "session.shell",
];

const blockedSessionKey = (id: SessionKey, p: KeyProps) =>
  (p.pull && id !== "session.done" && id !== "session.archive") ||
  (p.coordinator && NOT_A_COORDINATORS.includes(id)) ||
  (p.server && !ON_A_SERVER.includes(id)) ||
  (p.queued && id === "session.done") ||
  (p.over !== null && id === "session.maximize");

/** What one of them does; undefined when it can't act on what is selected. */
function sessionAct(id: SessionKey, p: KeyProps): (() => void) | undefined {
  if (p.session === null) return id === "session.archive" && p.onRemoveCloud ? p.onRemoveCloud : undefined;
  if (blockedSessionKey(id, p)) return undefined;
  // There the key sets Waiting for Reviewer.
  if (id === "session.review") return p.over === "pull" ? undefined : () => p.onOver(p.over ? null : "review");
  const { session } = p;
  const acts = {
    "session.app": () => {
      // Review stands in the session's place.
      if (p.over) p.onOver(null);
      dispatchSurfaceCommand({ kind: p.over ? "show-app" : "toggle-app" }, session);
    },
    "session.templates": () => {
      if (p.over) p.onOver(null);
      dispatchSurfaceCommand({ kind: p.over ? "show-templates" : "toggle-templates" }, session);
    },
    "session.shell": () => {
      if (p.over) p.onOver(null);
      dispatchSurfaceCommand({ kind: p.over ? "show-terminal" : "toggle-terminal" }, session);
    },
    "session.maximize": () => p.onPanes({ maximize: "beside" }),
    "session.rename": p.onRename,
    "session.done": p.onMarkDone,
    "session.archive": p.onArchive,
    "session.handoff": p.onHandOff,
  };
  return acts[id];
}

/**
 * Shows the session below the shown one (1) or above it (-1), of all that the sidebar lists: those under another unless
 * they are folded, a group's and a split's one by one. From a view that shows none, the first or the last.
 */
function stepSession(by: -1 | 1, p: KeyProps): void {
  // The one shown counts where it is folded away too, so the next is the one after it.
  const all = p.rows.flatMap((row) => {
    const there = p.listed.find((r) => r.id === row.id);
    return there ? listed([there], p.folded, p.at) : row.sessions.filter((s) => isShown(s, p.at));
  });
  const from = all.findIndex((s) => isShown(s, p.at));
  const to = from === -1 ? all.at(by === 1 ? 0 : -1) : all[moveBy(by, from, all.length, p.wrap)];
  p.onStep();
  if (to && to !== all[from]) p.onPick(to.id);
}

/** What each of the window's own shortcuts does. */
const WINDOW_ACTS = {
  "window.palette": (p) => p.onPalette(),
  "window.needsYou": (p) => p.go({ view: "needs-you" }),
  "window.nextCard": (p) => p.onNext(),
  "window.newSession": (p) => p.onNew(),
  "window.home": (p) => p.onNew(),
  "window.pulls": (p) => p.go({ view: "pulls" }),
  "window.devops": (p) => p.go({ view: "devops" }),
  "window.history": (p) => p.go({ view: "history" }),
  "window.library": (p) => p.onLibrary(),
  "window.sessionBelow": (p) => stepSession(1, p),
  "window.sessionAbove": (p) => stepSession(-1, p),
  "window.sidebar": (p) => p.onSidebar(),
  "window.settings": (p) => p.onSettings(),
  "window.tour": (p) => p.onTour(),
  "window.feedback": (p) => p.onFeedback(),
  "window.shortcuts": (p) => p.onShortcuts(),
} satisfies Partial<Record<ShortcutId, (p: KeyProps) => void>>;
type WindowKey = keyof typeof WINDOW_ACTS;
const WINDOW_KEYS = Object.keys(WINDOW_ACTS) as WindowKey[];

/** The application menu has these too. */
const IN_MENU: readonly WindowKey[] = ["window.settings", "window.tour", "window.feedback"];

const windowShortcut = (e: KeyboardEvent, mac: boolean): WindowKey | undefined =>
  WINDOW_KEYS.find((id) => (IN_MENU.includes(id) ? isMenuKey(e, id, mac) : isKey(e, id, mac)));

/** What ⌘1–9 does, by its digit: shows that row of the sidebar. */
function workspaceAct(digit: string | null, p: KeyProps): (() => void) | undefined {
  const row = digit && /^[1-9]$/.test(digit) ? p.listed[Number(digit) - 1] : undefined;
  return row && (() => p.onPick(row.focus.id));
}

/** What a press does in the window. */
function keyAction(e: KeyboardEvent, mac: boolean, p: KeyProps): (() => void) | undefined {
  const id = windowShortcut(e, mac);
  // Held down, it would open every session on the way.
  if (e.repeat && (id === "window.sessionBelow" || id === "window.sessionAbove")) return undefined;
  if (id) return () => WINDOW_ACTS[id](p);
  const own = SESSION_KEYS.find((one) => isKey(e, one, mac));
  if (!own) return workspaceAct(windowKey(e, mac), p);
  if (e.repeat && NOT_HELD.includes(own)) return undefined;
  // An open menu or list keeps its place over what it was opened from.
  if (own === "session.maximize" && layerOpen()) return undefined;
  return sessionAct(own, p);
}

type LeaderProps = KeyProps &
  Pick<WindowProps, "mac" | "onTheme" | "onZoom" | "onPanes" | "onWay" | "zen"> & {
    onCommandLine: () => void;
    onMessages: () => void;
  };

/** What each key after Space does (board *Space leader*); nothing for one that has nothing to act on. */
const SPACE_ACTS = {
  "space.needsYou": WINDOW_ACTS["window.needsYou"],
  "space.nextCard": WINDOW_ACTS["window.nextCard"],
  "space.pulls": WINDOW_ACTS["window.pulls"],
  "space.devops": WINDOW_ACTS["window.devops"],
  "space.history": WINDOW_ACTS["window.history"],
  "space.home": WINDOW_ACTS["window.home"],
  "space.newSession": WINDOW_ACTS["window.newSession"],
  "space.review": (p) => sessionAct("session.review", p)?.(),
  "space.subagents": (p) => {
    if (p.session !== null && !p.pull && !p.coordinator) window.dispatchEvent(new Event(OPEN_SUBAGENTS));
  },
  "space.app": (p) => sessionAct("session.app", p)?.(),
  "space.shell": (p) => sessionAct("session.shell", p)?.(),
  "space.message": (_, main) => {
    uncoverChat();
    focusMessageBox(main);
  },
  "space.paneLeft": (_, main) => focusPane(main, -1),
  "space.paneRight": (_, main) => focusPane(main, 1),
  "space.zen": (p) => {
    if (p.zen !== null) window.dispatchEvent(new Event(TOGGLE_ZEN));
  },
  "space.sidebar": WINDOW_ACTS["window.sidebar"],
  "space.theme": (p) => p.onTheme(),
  "space.settings": WINDOW_ACTS["window.settings"],
  "space.command": (p) => p.onCommandLine(),
  "space.earlier": (p) => p.onMessages(),
  "space.feedback": WINDOW_ACTS["window.feedback"],
  "space.shortcuts": WINDOW_ACTS["window.shortcuts"],
} satisfies Partial<Record<ShortcutId, (p: LeaderProps, main: HTMLElement) => void>>;
const SPACE_KEYS = Object.keys(SPACE_ACTS) as (keyof typeof SPACE_ACTS)[];

/** The shortcut that a key after Space is, also with ⇧ or ⌘ still down when no other key after Space is that. */
const spaceShortcut = (e: KeyboardEvent, mac: boolean) =>
  SPACE_KEYS.find((id) => isKey(e, id, mac)) ?? SPACE_KEYS.find((id) => boundKeys()[id] === e.key.toUpperCase());

/** What the first key after Space does; true for w, which leads on to the pane keys of `shown`. */
function firstAfterLeader(e: KeyboardEvent, p: LeaderProps, shown: string | null, main: HTMLElement | null): boolean {
  const id = spaceShortcut(e, p.mac);
  if (id && main) SPACE_ACTS[id](p, main);
  else workspaceAct(e.key, p)?.();
  return !id && pressed(e, "w") && shown !== null;
}

/**
 * A key typed after Space and the keys `typed` since: Space w and Space w m lead on to the pane keys (true), for
 * `shown`, the session they act on; any other key acts, if it is one, and closes the panel. Shift picks H over h after
 * Space w.
 */
function afterLeader(
  typed: string,
  key: string,
  p: LeaderProps,
  shown: string,
  onPanes: (intent: PaneIntent) => void,
): boolean {
  const keys = typed.slice(1) + key;
  if (keys === "m") return true;
  const intent = paneKeys(keys, p.rows, shown);
  if (intent) onPanes(intent);
  return false;
}

/**
 * The sessions with a place in a row; `all`, with plans' earlier phases, which have no row of their own; and the one
 * shown: a review session (`pull`), or an `ordinary` one, with a message box and a folder to start in, and a Review tab
 * unless it is a `coordinator`, queued or on your own `server`.
 */
function sessionsIn(rows: readonly WorkspaceEntry[], route: Route) {
  const sessions = rows.flatMap((r) => r.sessions);
  const all = sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]);
  const shown = all.find((s) => s.id === rowOf(route));
  const pull = shown?.pull === true;
  const coordinator = shown?.coordinator === true || shown?.queued === true;
  const queued = shown?.queued === true;
  const server = shown?.server !== undefined;
  const ordinary = sessionOf(route) !== null && !pull;
  const messageReady = route.view === "home" || (ordinary && !queued);
  return {
    sessions,
    all,
    shown,
    pull,
    coordinator,
    queued,
    server,
    ordinary,
    reviewable: ordinary && !coordinator,
    messageReady,
    chat: ordinary && !queued && overOf(route) === null && route.session.page.tab === "Conversation",
  };
}

/** The views in the sidebar's place, by name. */
const COVERS = { settings: "Settings", tour: "Tour" };

/** What has the sidebar's place, as a sentence names it; false while it is the sidebar's own. */
const inItsPlace = (view: View) => (view === "tour" ? "the Tour" : view === "settings" && "Settings");

/** The part of Settings or the Tour that shows, for the title bar. */
const partShown = ({ route, tourCrumb }: WindowProps) =>
  route.view === "tour" ? tourCrumb : partOfSettings(route.settings);

/** What Esc in Settings and the Tour goes back to: the session by its name, or the view. */
function nameOfBack(p: WindowProps, all: readonly SessionEntry[]): string {
  const { behind } = p;
  const { view } = backFrom(p.route);
  if (isCover(view)) return COVERS[view];
  const session = all.find((s) => s.id === rowOf(behind));
  return session?.name ?? ownView(behind.view, p.pullsCrumb, p.workCrumb) ?? "New session";
}

/** The status bar's words for a view that says its own: Settings, the Tour, the item home starts from, your work, the inbox, or the open review. */
const viewWordsOf = (p: WindowProps, shown: SessionEntry | undefined, all: readonly SessionEntry[]) => {
  const { view } = p.route;
  if (isCover(view)) return `Esc goes back to ${nameOfBack(p, all)}`;
  if (view === "home") return p.homeStatus ?? null;
  if (view === "devops") return p.workStatus;
  return view === "pulls" || shown?.pull || overOf(p.route) === "pull" ? p.pullsStatus : null;
};

/** What the command line runs (board *Command line*): the palette's commands, by name, and `session <name>`. */
export function lineCommands(p: LeaderProps, chips: Chips): LineCommand[] {
  const { session: sessionId, over, mac } = p;
  const sessions = p.rows.flatMap((r) => r.sessions);
  const done = (act: () => void) => (): undefined => void act();
  const session = (name: string): string | undefined => {
    // The completion puts a whole name on the line, so a session of exactly that name wins over the best match.
    const found =
      sessions.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? ranked(sessions, name, (s) => s.name)[0];
    if (name && found) return void p.onPick(found.id);
    return name ? `No session named "${name}"` : "Name a session, as :session and part of its name";
  };
  const hist = {
    detail: "History, by title and transcript",
    keys: chips("window.history"),
    run: done(() => p.go({ view: "history" })),
  };
  const cmd = (name: string, detail: string, run: () => void, keys?: string): LineCommand => ({
    name,
    detail,
    ...(keys ? { keys } : {}),
    run: done(run),
  });
  const way = (to: Way) => systemText(WAY_KEYS[to], mac);
  const beside = () => p.onPanes({ maximize: "beside" });
  const besideCmds: LineCommand[] =
    p.pull || over !== null
      ? []
      : ["maximize-beside", "maximize"].map((name) =>
          cmd(name, "Maximize or restore the stage or the plan", beside, chips("session.maximize")),
        );
  const maximizeCmds: LineCommand[] =
    sessionId === null
      ? []
      : [cmd("maximize-pane", "Maximize or restore the pane", () => p.onPanes({ maximize: "pane" })), ...besideCmds];
  const folderCmds: LineCommand[] =
    sessionId === null || p.pull || p.coordinator || p.server
      ? []
      : [
          cmd(
            "app",
            "Show the running app, or put it away",
            () => sessionAct("session.app", p)?.(),
            chips("session.app"),
          ),
          cmd(
            "templates",
            "Show the Templates tab on the stage, or put it away",
            () => sessionAct("session.templates", p)?.(),
            chips("session.templates"),
          ),
          cmd(
            "terminal",
            "Open the terminal under the conversation, or fold it",
            () => sessionAct("session.shell", p)?.(),
            chips("session.shell"),
          ),
        ];
  const surfaceCmds: LineCommand[] =
    sessionId === null || p.pull || p.coordinator
      ? []
      : [
          cmd(
            "review",
            "Show the Review tab or the session",
            () => p.onOver(over === "review" ? null : "review"),
            chips("session.review"),
          ),
          ...folderCmds,
          cmd("stage", "Show or hide the surface stage", () =>
            dispatchSurfaceCommand({ kind: "toggle-stage" }, sessionId),
          ),
          cmd("surface-next", "Switch to the next open surface", () =>
            dispatchSurfaceCommand({ kind: "next-surface" }, sessionId),
          ),
          cmd("surface-pin", "Pin the active surface", () => dispatchSurfaceCommand({ kind: "pin" }, sessionId)),
          cmd("surface-unpin", "Unpin the pinned surface", () => dispatchSurfaceCommand({ kind: "unpin" }, sessionId)),
          cmd("surface-comment", "Toggle comment mode on the active surface", () =>
            dispatchSurfaceCommand({ kind: "toggle-comment" }, sessionId),
          ),
          cmd("surface-diff", "Switch between Previous, Current and Diff surface views", () =>
            dispatchSurfaceCommand({ kind: "cycle-rev-view" }, sessionId),
          ),
          cmd(
            "surface-accept",
            "Accept the recommended surface option",
            () => dispatchSurfaceCommand({ kind: "accept-recommended" }, sessionId),
            chips("question.recommended"),
          ),
          cmd("surface-copy", "Copy the current surface reply DSL", () =>
            dispatchSurfaceCommand({ kind: "copy-reply" }, sessionId),
          ),
        ];
  return [
    { name: "session", detail: sessions.map((s) => s.name).join(", "), keys: modKey(mac, "1–9"), run: session },
    { name: "settings", detail: "Open Settings", keys: chips("window.settings"), run: done(p.onSettings) },
    { name: "tour", detail: "Every feature, and where to find it", keys: chips("window.tour"), run: done(p.onTour) },
    { name: "setup", detail: "Sign in to Claude, GitHub and Azure DevOps, step by step", run: done(p.onSetup) },
    { name: "search", ...hist },
    { name: "history", ...hist },
    {
      name: "library",
      detail: "Your surface templates",
      keys: chips("window.library"),
      run: done(() => p.go({ view: "library" })),
    },
    {
      name: "performance",
      detail: "What MoonVane and its sessions use",
      run: done(() => p.go({ view: "performance" })),
    },
    {
      name: "send-feedback",
      detail: "Mark the window and file an issue",
      keys: chips("window.feedback"),
      run: done(p.onFeedback),
    },
    { name: "theme", detail: "Light or dark", run: done(p.onTheme) },
    { name: "zoom-in", detail: "Zoom in", keys: modKey(mac, "+"), run: done(() => p.onZoom("in")) },
    { name: "zoom-out", detail: "Zoom out", keys: modKey(mac, "−"), run: done(() => p.onZoom("out")) },
    { name: "zoom-reset", detail: "Zoom to actual size", run: done(() => p.onZoom("reset")) },
    {
      name: "sidebar",
      detail: "Fold the sidebar to a rail, or unfold it",
      keys: chips("window.sidebar"),
      run: done(p.onSidebar),
    },
    { name: "messages", detail: "What the status bar said before", run: done(p.onMessages) },
    {
      name: "needs-you",
      detail: "Show Needs you",
      keys: chips("window.needsYou"),
      run: done(() => p.go({ view: "needs-you" })),
    },
    { name: "back", detail: "Go back to where you were", keys: way("back"), run: done(() => p.onWay("back")) },
    { name: "forward", detail: "Go forward again", keys: way("forward"), run: done(() => p.onWay("forward")) },
    { name: "next", detail: "Go to the next card that waits", keys: chips("window.nextCard"), run: done(p.onNext) },
    { name: "new", detail: "Start a session", keys: chips("window.newSession"), run: done(p.onNew) },
    {
      name: "pulls",
      detail: "Show Pull requests",
      keys: chips("window.pulls"),
      run: done(() => p.go({ view: "pulls" })),
    },
    { name: "devops", detail: "Show Work", keys: chips("window.devops"), run: done(() => p.go({ view: "devops" })) },
    { name: "home", detail: "Show home", keys: chips("window.home"), run: done(p.onNew) },
    ...maximizeCmds,
    ...surfaceCmds,
    { name: "shortcuts", detail: "Show keyboard shortcuts", keys: chips("window.shortcuts"), run: done(p.onShortcuts) },
  ];
}

/** The status bar's mode chip, unless Settings › Vim turns it or the Vim keys off. */
function ModeChip({ chip, vim }: { chip: string; vim: VimSettings }) {
  const helping = useHelp() !== null;
  const mode = helping && chip === "normal" ? "help" : chip;
  if (!vim.vimKeys || !vim.modeChip) return null;
  return (
    <span
      className="kd-mode"
      data-mode={mode}
      title="Keyboard mode: INSERT while you type, NORMAL where keys act, VISUAL while code is selected, SPACE while the leader waits for a key, HINTS while labels show, HELP while each part has a ?, COMMAND on the command line"
    >
      {mode.toUpperCase()}
    </span>
  );
}

/**
 * The status bar after the mode chip: the shown session's ring and words, or a notice, then the session menu. A click
 * on the words opens or closes the earlier messages.
 */
function StatusWords(p: {
  /** Shared with the open review in zen mode, whose keys take the words' place, but for a notice or the messages. */
  foot: "one" | undefined;
  /** A session's chat shows, which has no foot of its own to say how to get help. */
  chat: boolean;
  shown: SessionEntry | undefined;
  count: number;
  /** The inbox's or the open review's words, said instead while Pull requests or a review session shows. */
  pulls: string | null;
  notice: string | null;
  sessionMenu: ReactNode;
  /** The pane keys' chips, between the words and the session menu, while a workspace's panes show. */
  hint: ReactNode;
  messages: readonly StatusMessage[];
  listing: boolean;
  onMessages: () => void;
}) {
  if (p.foot && p.notice === null && !p.listing) return null;
  const words = (
    <>
      {p.notice === null && p.shown && <StatusRing state={p.shown.ring} size={12} />}
      <button type="button" className="kd-window-status" title="Earlier messages" onClick={p.onMessages}>
        {p.notice ?? p.pulls ?? statusWords(p.shown, p.count)}
      </button>
      {p.hint}
    </>
  );
  const end = (
    <>
      {p.sessionMenu}
      <CursorPlace />
    </>
  );
  return (
    <>
      {p.listing && <MessagesList messages={p.messages} />}
      {p.chat ? (
        <HelpInBar words={words} says={p.notice !== null}>
          {end}
        </HelpInBar>
      ) : (
        <>
          {words}
          {end}
        </>
      )}
    </>
  );
}

/**
 * The pane keys at the status bar (board *Workspace · A*): Space w, and v, s and t in the sidebar, while `shown`'s
 * workspace shows its panes and the Vim keys are on.
 */
function PaneHint(props: { mac: boolean; vim: VimSettings; rows: readonly WorkspaceEntry[]; shown: string | null }) {
  const { mac, vim, rows, shown } = props;
  const chips = useKeys(mac);
  if (!vim.vimKeys || !stageOf(rows, shown)) return null;
  return (
    <span className="kd-window-hint">
      <Kbd keys={chips("leader")} />
      <Kbd keys="W" />
      <span>pane keys</span>
      <span className="kd-window-hint-list">In the list:</span>
      <Kbd keys="V" />
      <Kbd keys="S" />
      <Kbd keys="T" />
      <span>place beside, below, as a tab</span>
    </span>
  );
}

/**
 * The status bar's words: what the shown session is doing (`Waiting on you · Question · 11m`), else how many run. One
 * that `Asked you` says itself that it waits for you.
 */
function statusWords(shown: SessionEntry | undefined, count: number): string {
  if (!shown) return count === 0 ? "No sessions running" : count === 1 ? "1 session" : `${count} sessions`;
  if (shown.age === undefined) return shown.status;
  return [waitsAloud(shown) ? "Waiting on you" : null, shown.status, shown.age].filter(Boolean).join(" · ");
}

/** While a session that shares its workspace is dragged (WS4), under the rows: a drop here gives it a row of its own. */
function OwnRow({ drag, rows }: { drag: SessionDrag; rows: readonly WorkspaceEntry[] }) {
  const row = rows.find((r) => r.sessions.some((s) => s.id === drag.session));
  if (!drag.session || !row || !canLeave(row, drag.session)) return null;
  return (
    <div
      className="kd-sidebar-own"
      data-over={drag.over === "own" || undefined}
      {...drag.target(
        () => "own",
        () => "own",
      )}
    >
      Drop here for its own row
    </div>
  );
}

/** While a session is dragged (WS4), the title bar says where it can go, or why no pane of the `shown` one's row takes it. */
function DragHint({ drag, rows, shown }: { drag: SessionDrag; rows: readonly WorkspaceEntry[]; shown: string | null }) {
  if (!drag.session) return null;
  const row = rows.find((r) => r.sessions.some((s) => s.id === shown));
  const why = row ? whyNotIn(row, rows, drag.session) : null;
  return (
    <span className="kd-titlebar-drag">
      {why ?? "Drop on a pane's edge to split it, or in its middle to add a tab"}
    </span>
  );
}

/** Mac-style traffic lights drawn inside the title bar off macOS, where the OS frame is hidden. */
function TrafficLights({
  mac,
  onControl,
}: {
  mac: boolean;
  onControl?: ((action: WindowControlAction) => void) | undefined;
}) {
  const [focused, setFocused] = useState(() => (typeof document === "undefined" ? true : document.hasFocus()));
  useEffect(() => {
    if (mac) return;
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [mac]);
  if (mac) return null;
  return (
    <fieldset
      className="kd-traffic"
      aria-label="Window controls"
      data-no-hints=""
      data-unfocused={!focused || undefined}
    >
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-close"
        aria-label="Close window"
        onClick={() => onControl?.("close")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M3 3l4 4M7 3 3 7" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-minimize"
        aria-label="Minimize window"
        onClick={() => onControl?.("minimize")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 5h5" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-maximize"
        aria-label="Maximize window"
        onClick={() => onControl?.("maximize")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 4.2v3.3h3.3zM7.5 5.8V2.5H4.2z" fill="currentColor" />
        </svg>
      </button>
    </fieldset>
  );
}

/** The sidebar's SESSIONS while there are none (board First): where a dropped folder starts one. */
function NoSessions({ onDropFolder }: { onDropFolder: (folder: File) => void }) {
  const [over, setOver] = useState(false);
  const hover = (e: DragEvent) => {
    e.preventDefault();
    setOver(true);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const folder = e.dataTransfer.files[0];
    if (folder) onDropFolder(folder);
  };
  return (
    <section
      className="kd-sidebar-empty"
      aria-label="No sessions yet"
      data-over={over || undefined}
      onDragOver={hover}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <EmptyPicture scene="sessions" />
      <span className="kd-sidebar-empty-title">No sessions yet</span>
      <span>Drop a folder here to start one.</span>
    </section>
  );
}

/** The breadcrumb's name for a view without a session. Pull requests and Work say what is open in them; home has none. */
function ownView(view: View, pull: string | null, item: string | null): string | null {
  const names = {
    "needs-you": "Needs you",
    pulls: pull ?? "Pull requests",
    devops: item ?? "My work",
    history: "History",
    library: "Library",
    performance: "Performance",
  };
  return view === "session" || view === "home" || view === "cloud" || isCover(view) ? null : names[view];
}

const ALL = "all projects";

/** Where the breadcrumb says the shown session or view is. */
function placeOf(view: View, shown: SessionEntry | undefined, host: string | undefined): string {
  if (view === "devops") return "Work";
  if (isCover(view)) return COVERS[view];
  if (view === "pulls") return host ?? "Azure DevOps";
  return shown?.host ?? shown?.project ?? shown?.path ?? ALL;
}

/** What can stand over a session's chat, as the breadcrumb names it. */
const OVER = { review: "Review", pull: "Pull request" };

/** What your own pull request's session can show, in the order it always stands in. */
const OWN_TABS = [
  [null, "Chat"],
  ["pull", OVER.pull],
  ["review", OVER.review],
] as const;

/**
 * The breadcrumb's end: what stands over the shown session's chat, and the buttons to what else can. The session of your
 * own pull request has three such places, which keep their order, so the same spot always leads to the same one.
 */
function CrumbTabs({ mac, shown, over, onOver }: Omit<OnShown, "session"> & { mac: boolean; shown: SessionEntry }) {
  const chips = useKeys(mac);
  const app = (
    <Button
      variant="quiet"
      data-opens="app"
      kbd={chips("session.app")}
      onClick={() => {
        // What stands over the chat stands over the app too.
        if (over) onOver(null);
        dispatchSurfaceCommand({ kind: over ? "show-app" : "toggle-app" }, shown.id);
      }}
    >
      App
    </Button>
  );
  if (shown.own)
    return (
      <>
        <span className="kd-crumb-places">
          {OWN_TABS.map(([place, name]) => (
            <button
              key={name}
              type="button"
              className="kd-crumb-tab"
              aria-current={place === over ? "page" : undefined}
              onClick={() => onOver(place)}
            >
              {name}
            </button>
          ))}
        </span>
        {app}
      </>
    );
  return (
    <>
      {over && (
        <>
          <span aria-hidden="true">/</span>
          <span className="kd-crumb-title">{OVER[over]}</span>
        </>
      )}
      {over === null && !shown.pull && !shown.coordinator && !shown.queued && !shown.cloud && (
        <>
          <Button variant="quiet" kbd={chips("session.review")} onClick={() => onOver("review")}>
            Review
          </Button>
          {!shown.server && app}
        </>
      )}
    </>
  );
}

/** The menu of a session that can come home from your server. */
function placeMenu(
  shown: SessionEntry | undefined,
  place: string,
  mac: boolean,
  onHome: (id: string) => void,
): ReactNode {
  const { id, server, brings } = shown ?? {};
  if (id === undefined || server === undefined || brings === undefined) return undefined;
  return <PlaceMenu {...{ server, place, brings, mac }} onHome={() => onHome(id)} />;
}

/** Where it is, before its name. The place switch says "all projects" itself, so beside that it is hidden. */
const CrumbPath = (props: { place: string; own: boolean; folder: string | undefined; menu: ReactNode }) => (
  <span className="kd-crumb-path" data-all={props.place === ALL || undefined}>
    {props.menu ?? (
      <span className="kd-crumb-place" data-own={props.own || undefined} title={props.folder}>
        {props.place}
      </span>
    )}
    <span aria-hidden="true">/</span>
  </span>
);

/**
 * Where the window is: the shown session's ring, folder and name, then its Review (⇧⌘R) to open, or Review while it
 * shows, and likewise your own pull request it works on; or one of the window's own views across all projects. Home has
 * none.
 */
function Breadcrumb(
  props: Omit<OnShown, "session"> & {
    mac: boolean;
    view: View;
    shown: SessionEntry | undefined;
    waiting: number;
    /** The teammate's pull request open in Pull requests, named in its place. */
    pull: string | null;
    /** Where it is. */
    host: string | undefined;
    fromBoth: boolean | undefined;
    /** The work item open in Work, named in its place. */
    item: string | null;
    /** What a session's Review in zen mode shows, said after the session. */
    zen: string | null | undefined;
    /** The part of Settings or the Tour that shows. */
    part: string;
    places: WindowProps["places"];
    onHome: (id: string) => void;
  },
) {
  const { mac, view, shown, waiting, over, onOver, onHome } = props;
  const own = isCover(view) ? props.part : ownView(view, props.pull, props.item);
  if (!shown && own === null) return <div className="kd-crumb" />;
  if (shown && props.zen)
    return (
      <nav className="kd-crumb" aria-label="Where you are" data-zen>
        <span className="kd-crumb-place" title={shown.folder}>
          {placeOf(view, shown, props.host)}
        </span>
        <span className="kd-crumb-title">{shown.name}</span>
        <span className="kd-crumb-place">{props.zen}</span>
      </nav>
    );
  const placed = !(view === "pulls" && props.fromBoth && props.pull === null);
  const place = placeOf(view, shown, props.host);
  return (
    <nav className="kd-crumb" aria-label="Where you are">
      <PlaceSwitch places={props.places} mac={mac} />
      {shown && <StatusRing state={shown.ring} size={14} />}
      {view === "needs-you" && <StatusRing state={waiting > 0 ? "waiting" : "done"} size={14} />}
      {placed && (
        <CrumbPath
          {...{ place }}
          own={own !== null}
          folder={shown?.folder}
          menu={placeMenu(shown, place, mac, onHome)}
        />
      )}
      {over && !shown?.own ? (
        <button type="button" className="kd-crumb-back" onClick={() => onOver(null)}>
          {shown?.name}
        </button>
      ) : (
        <span className="kd-crumb-title">{own ?? shown?.name}</span>
      )}
      {shown && <CrumbTabs {...{ mac, shown, over, onOver }} />}
    </nav>
  );
}

/** What zen mode takes away with its keys, not only out of sight. */
const OutsideZen = ({ zen, children }: Pick<WindowProps, "zen"> & { children: ReactNode }) => (zen ? null : children);

/** The title bar's end in zen mode (board ZM-change): how far through the changes you are, and the way out. */
function ZenEnd({ zen, mac }: Pick<WindowProps, "zen" | "mac">) {
  const chips = useKeys(mac);
  if (!zen) return null;
  return (
    <>
      <span className="kd-titlebar-zen">{zen}</span>
      <Button variant="quiet" kbd={chips("pull.zen")} onClick={() => window.dispatchEvent(new Event(TOGGLE_ZEN))}>
        Leave zen
      </Button>
    </>
  );
}

/** Whether the window and the review share one row at the foot: in zen mode, unless panes stand beside the review. */
const isOneFoot = ({ zen, rows, route }: WindowProps) => (zen && !stageOf(rows, sessionOf(route)) ? "one" : undefined);

/** A sidebar entry's name, count and key, after its icon. On the rail they are its card, where a count in words has a line. */
function EntryWords({ name, count, keys }: { name: string; count?: number | string; keys?: string }) {
  return (
    <span className="kd-sidebar-words">
      <span className="kd-sidebar-entry-name">{name}</span>
      {count !== undefined && (
        <span className="kd-sidebar-count" data-line={typeof count === "string" || undefined}>
          {count}
        </span>
      )}
      {keys && <Kbd keys={keys} />}
    </span>
  );
}

/** The sidebar's Needs you. On the rail how many wait also stands beside its ring, for the eye. */
function NeedsYouEntry(props: { waiting: number; rail: boolean; view: View; mac: boolean; go: Go }) {
  const { waiting, rail, view, mac, go } = props;
  const keys = useKeys(mac)("window.needsYou");
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      title={rail ? undefined : `Needs you (${keys})`}
      aria-current={view === "needs-you" || undefined}
      onClick={() => go({ view: "needs-you" })}
    >
      <StatusRing state={waiting > 0 ? "waiting" : "idle"} size={14} />
      {rail && waiting > 0 && (
        <span className="kd-rail-count" aria-hidden="true">
          {waiting}
        </span>
      )}
      <EntryWords
        name="Needs you"
        count={rail ? `${waiting} ${waiting === 1 ? "waits" : "wait"}` : waiting}
        keys={keys}
      />
    </button>
  );
}

/** The + at the list's heading that starts a session, marked while home shows. On the rail it is an entry like the others. */
function NewSessionEntry(props: { shown: boolean; rail: boolean; mac: boolean; onNew: () => void }) {
  const { shown, rail, mac, onNew } = props;
  return (
    <button
      type="button"
      className="kd-sidebar-entry kd-sidebar-new"
      title={rail ? undefined : "New session"}
      aria-current={shown || undefined}
      onClick={onNew}
    >
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <path d="M7 2v10M2 7h10" />
      </svg>
      <EntryWords name="New session" keys={useKeys(mac)("window.newSession")} />
    </button>
  );
}

/** The list's heading, its view and New session, with how many sessions moved since you looked under them. */
function ListHead(
  props: { moved: string | null | undefined; children: ReactNode } & Pick<WindowProps, "order" | "clear">,
) {
  const { moved, order, clear, children } = props;
  return (
    <div className="kd-sidebar-head">
      <div className="kd-sidebar-title">
        <h2 className="kd-sidebar-caps">Workspaces</h2>
        <ViewMenu {...order} clear={clear} />
      </div>
      {children}
      {moved && <p className="kd-sidebar-caps kd-sidebar-moved">{moved}</p>}
    </div>
  );
}

/** The sidebar's Pull requests entry, shortened to Pulls in the full sidebar's 2×2 grid. */
function PullsEntry({
  view,
  pulls,
  rail,
  mac,
  go,
}: {
  view: View;
  pulls: number;
  rail: boolean;
  mac: boolean;
  go: Go;
}) {
  const keys = useKeys(mac)("window.pulls");
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      title={rail ? undefined : `Pull requests (${keys})`}
      aria-current={view === "pulls" || undefined}
      onClick={() => go({ view: "pulls" })}
    >
      {/* A branch and its merge, in the same 14px box as Needs you's ring. */}
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <circle cx="3.5" cy="3" r="1.5" fill="none" />
        <circle cx="3.5" cy="11" r="1.5" fill="none" />
        <circle cx="10.5" cy="11" r="1.5" fill="none" />
        <path d="M3.5 4.5v5M10.5 9.5V6a1.5 1.5 0 0 0-1.5-1.5H6.5" fill="none" />
      </svg>
      <EntryWords name={rail ? "Pull requests" : "Pulls"} {...(pulls > 0 && { count: pulls })} keys={keys} />
    </button>
  );
}

/** The sidebar's Work entry, with how many work items are yours. */
function DevOpsEntry({ view, work, rail, mac, go }: { view: View; work: number; rail: boolean; mac: boolean; go: Go }) {
  const keys = useKeys(mac)("window.devops");
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      title={rail ? undefined : `Work (${keys})`}
      aria-current={view === "devops" || undefined}
      onClick={() => go({ view: "devops" })}
    >
      {/* A board and its columns, in the same 14px box as Needs you's ring. */}
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" fill="none" />
        <path d="M4.5 4v4M7 4v2.500M9.500 4v5.500" fill="none" />
      </svg>
      <EntryWords name="Work" {...(work > 0 && { count: work })} keys={keys} />
    </button>
  );
}

/** The sidebar's Library entry: the surface templates of your projects and your own. */
function LibraryEntry({ view, rail, mac, go }: { view: View; rail: boolean; mac: boolean; go: Go }) {
  const keys = useKeys(mac)("window.library");
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      title={rail ? undefined : `Library (${keys})`}
      aria-current={view === "library" || undefined}
      onClick={() => go({ view: "library" })}
    >
      {/* A bookmark, in the same 14px box as Needs you's ring. */}
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <path d="M3.5 1.500h7v11L7 10l-3.500 2.500z" fill="none" strokeLinejoin="round" />
      </svg>
      <EntryWords name="Library" keys={keys} />
    </button>
  );
}

type Sidebar = ReturnType<typeof useSidebar>;

/** The sidebar's edge, or (`inView`) that of the list in its place, which is part of the view. */
const SidebarEdge = ({ divider, view, inView }: Pick<Sidebar, "divider"> & { view: View; inView: boolean }) =>
  divider &&
  !!inItsPlace(view) === inView && (
    <Divider {...divider} className="kd-sidebar-divider" what="sidebar" dir="row" step={16} />
  );

/**
 * MoonVane's window (plan step 2b, layout concept Queue; board App flows queue and session): the title bar with
 * the breadcrumb, the ⌘K search, the waiting pill and the light or dark switch; the sidebar of sessions, or its rail, with
 * ⌘1–9 and the usage at its foot; the selected session beside it, over the status bar.
 */
export function Window(props: WindowProps) {
  const {
    mac,
    rows,
    order,
    groups,
    waiting,
    pulls,
    work,
    route,
    go: goRoute,
    onPick,
    onNext,
    onNew,
    onLibrary,
    onShortcuts,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onTheme,
    onZoom,
    onSettings,
    onTour,
    onSetup,
    onFeedback,
    vim,
    onPanes,
    notice,
    meters,
    setup,
    banner,
    drag,
    rowActions,
    children,
  } = props;
  const main = useRef<HTMLElement>(null);
  const bar = useRef<HTMLElement>(null);
  const keys = useRef({ lastG: { at: 0 }, typed: { at: 0, field: null as HTMLElement | null } });
  const mode = useKeyMode();
  const [command, openCommand, closeCommand] = useCommandLine(vim.vimKeys, mac);
  const [listing, openMessages, toggleMessages] = useMessagesList();
  const { view } = route;
  const [visit, setVisit] = useState(0);
  const go: Go = useCallback(
    (to) => {
      const next = typeof to === "function" ? to(route) : to;
      if (next && next.view === route.view && next.view !== "session") setVisit((n) => n + 1);
      goRoute(to);
    },
    [goRoute, route],
  );
  const onWay = useWays(props, mac, () => setVisit((n) => n + 1));
  const session = sessionOf(route);
  const cloud = route.view === "cloud" ? route.cloud.id : null;
  const onRemoveCloud = useMemo(() => (cloud === null ? null : () => rowActions.archive(cloud)), [cloud, rowActions]);
  const over = overOf(route);
  const at = rowOf(route);
  const folded = useFolded();
  // A key can go to a session whose row a long list has out of sight.
  useEffect(() => {
    if (at !== null)
      document.querySelector('.kd-sidebar-list [aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [at]);
  const onOver = useCallback(
    (to: Over) => session !== null && go({ view: "session", id: session, over: to }),
    [session, go],
  );
  const { sessions, all, shown, pull, coordinator, queued, server, ordinary, reviewable, messageReady, chat } =
    sessionsIn(rows, route);
  const sidebar = useSidebar(props.onNotice, inItsPlace(view));
  const onSidebar = sidebar.toggle;
  const words = useRailWords(sidebar.rail, sessions);
  const chips = useKeys(mac);
  const acts: LeaderProps = {
    mac,
    pull,
    coordinator,
    queued,
    server,
    onRemoveCloud,
    ...{ session, over, onOver, rows, go, onPick },
    onNext,
    onNew,
    onLibrary,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onTheme,
    onZoom,
    onSettings,
    onTour,
    onSetup,
    onFeedback,
    onShortcuts,
    onSidebar,
    ...{ at, wrap: vim.listWrap, folded, onStep: order.onStep, listed: order.listed },
    onPanes,
    onWay,
    zen: props.zen,
    onCommandLine: openCommand,
    onMessages: openMessages,
  };
  // Before the leader, so its key listener comes first: a key spelling a label is never the leader's.
  const { hints, typed } = useHints(vim.vimKeys, vim.hintLetters, mac);
  const hinting = hints !== null;
  const { onHints, onStep, listed } = order;
  useEffect(() => onHints(hinting), [onHints, hinting]);
  // The session the pane keys act on: the one shown, while its view (not its Review tab or its pull request) is.
  const paneSession = over === null ? session : null;
  const [leader, leaderPanel, closeLeader, leaderTyped] = useLeader(
    main,
    (typed, key, press) =>
      typed === "" || paneSession === null
        ? firstAfterLeader(press, acts, paneSession, main.current)
        : afterLeader(typed, key, acts, paneSession, onPanes),
    vim.vimKeys,
    vim.leaderPause,
    mac,
  );
  const typedKeys = leaderTyped.toLowerCase();
  useRouteFocus(main, `${view}:${rowOf(route)}:${over}:${visit}`, route.session.page.tab);
  useEffect(keepFocus, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (normalKey(e, main.current, keys.current, vim)) return;
      if (skipsKey(e, mac)) return;
      const act = keyAction(e, mac, {
        pull,
        coordinator,
        queued,
        server,
        onRemoveCloud,
        ...{ session, over, onOver, rows, go, onPick },
        onNext,
        onNew,
        onLibrary,
        onPalette,
        onRename,
        onMarkDone,
        onArchive,
        onHandOff,
        onSettings,
        onTour,
        onSetup,
        onFeedback,
        onShortcuts,
        onSidebar,
        ...{ at, wrap: vim.listWrap, folded, onStep, listed },
        onPanes,
      });
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    pull,
    coordinator,
    queued,
    server,
    onRemoveCloud,
    mac,
    rows,
    session,
    over,
    onOver,
    go,
    onPick,
    onNext,
    onNew,
    onLibrary,
    onShortcuts,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onSettings,
    onTour,
    onSetup,
    onFeedback,
    onSidebar,
    at,
    folded,
    onStep,
    listed,
    onPanes,
    vim,
  ]);
  // The row menu's keys for the shown session: a session in its folder, and Back to CLI, which ends it here, so never from
  // under a sheet or on a coordinator.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (underDialog(e.target)) return;
      // Held down, it would go on to end the session shown next.
      const back = isKey(e, "session.terminal", mac) && !e.repeat && !coordinator;
      if (!(back || isKey(e, "window.sessionHere", mac)) || !ordinary || server || session === null) return;
      e.preventDefault();
      if (back) rowActions.backToCli(session);
      else rowActions.newIn(session);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, ordinary, coordinator, server, session, rowActions]);

  const oneFoot = isOneFoot(props);
  const chip = [command && "command", leader && "space", hints && "hints"].find(Boolean) || mode;
  return (
    <div
      className="kd-window"
      data-zen={Boolean(props.zen)}
      data-foot={oneFoot}
      data-rail={sidebar.rail}
      data-dragging={drag.session !== null}
      style={{ "--sidebar-width": `${sidebar.width}px` } as CSSProperties}
    >
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <TrafficLights mac={mac} onControl={props.onWindowControl} />
        <div className="kd-titlebar-start">
          <span className="kd-titlebar-name">MoonVane</span>
          <Ways ways={props.ways} onWay={onWay} mac={mac} />
        </div>
        <Breadcrumb
          {...{ mac, view, shown, waiting, over, onOver }}
          pull={props.pullsCrumb}
          host={props.pullsHost}
          fromBoth={props.pullsFromBoth}
          item={props.workCrumb}
          zen={props.zenCrumb}
          part={partShown(props)}
          places={props.places}
          onHome={rowActions.bringHome}
        />
        <button type="button" className="kd-titlebar-search" onClick={onPalette}>
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" />
          </svg>
          <span>Search sessions, surfaces, commands</span>
          <Kbd keys={chips("window.palette")} />
        </button>
        <div className="kd-titlebar-end">
          <DragHint drag={drag} rows={rows} shown={paneSession} />
          <OutsideZen zen={props.zen}>{props.pipelines}</OutsideZen>
          {waiting > 0 && (
            <button type="button" className="kd-titlebar-waiting" onClick={() => go({ view: "needs-you" })}>
              <StatusRing state="waiting" size={12} />
              {`waiting ${waiting}`}
            </button>
          )}
          <button type="button" className="kd-titlebar-theme" aria-label="Switch light or dark" onClick={onTheme}>
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" />
            </svg>
          </button>
          <ZenEnd mac={mac} zen={props.zen} />
        </div>
      </header>
      {banner}
      <nav
        className="kd-sidebar"
        aria-label="Sessions"
        data-nav-list=".kd-sidebar-entry, .kd-workspace > .kd-session, .kd-workspace-main, .kd-headed-head"
      >
        <div className="kd-sidebar-nav">
          <NeedsYouEntry {...{ waiting, view, mac, go }} rail={sidebar.rail} />
          <PullsEntry {...{ view, pulls, mac, go }} rail={sidebar.rail} />
          <DevOpsEntry {...{ view, work, mac, go }} rail={sidebar.rail} />
          <LibraryEntry {...{ view, mac, go }} rail={sidebar.rail} />
        </div>
        <ListHead moved={props.moved} order={order} clear={props.clear}>
          <NewSessionEntry shown={view === "home"} rail={sidebar.rail} mac={mac} onNew={onNew} />
        </ListHead>
        <OnlySome {...order} />
        <div className="kd-sidebar-list" {...order.hold}>
          {rows.length === 0 && <NoSessions onDropFolder={props.onDropFolder} />}
          <WorkspaceList
            {...{ order, groups, mac, drag }}
            shown={rowOf(route)}
            rail={sidebar.rail}
            vimKeys={vim.vimKeys}
            draw={(row, n) => (
              <WorkspaceRow
                key={row.id}
                row={row}
                selected={rowOf(route)}
                words={words}
                {...(n < 9 ? { kbd: modKey(mac, String(n + 1)) } : {})}
                mixedProviders={hasMultipleProviders(rows.flatMap((r) => r.sessions).map((s) => s.provider))}
                defaultProvider={props.defaultProvider ?? "claude"}
                vimKeys={vim.vimKeys}
                mac={mac}
                actions={rowActions}
                onSelect={onPick}
                drag={drag}
                groups={groups.list}
                lands={order.lands}
                nudge={order.nudge(row.id)}
                onPlace={(session, key) => onPanes(placeKey(key, session, rows, paneSession))}
              />
            )}
          />
          <OwnRow drag={drag} rows={rows} />
          {props.scheduled}
        </div>
        {setup}
        {props.newerBuild}
        {props.performance}
        <div className="kd-sidebar-foot">
          {meters}
          <MoreMenu
            {...{ mac, onSettings, onTour }}
            view={view}
            onHistory={() => go({ view: "history" })}
            onPerformance={() => go({ view: "performance" })}
            onFold={sidebar.divider && sidebar.toggle}
            rail={sidebar.rail}
          />
        </div>
      </nav>
      <SidebarEdge divider={sidebar.divider} view={view} inView={false} />
      {/* tabIndex -1: focus rests on the view itself while it has nothing better, so its keys reach it. */}
      <main ref={main} className="kd-window-main" tabIndex={-1}>
        {children}
        <SidebarEdge divider={sidebar.divider} view={view} inView />
      </main>
      {hints && <HintLayer hints={hints} typed={typed} />}
      {leaderPanel && (
        <Suspense fallback={null}>
          <LeaderPanel
            mac={mac}
            typed={typedKeys}
            has={{
              session: reviewable,
              panes: paneSession !== null,
              review: props.zen !== null,
              message: messageReady,
            }}
            onClose={closeLeader}
          />
        </Suspense>
      )}
      <footer ref={bar} className="kd-window-footer">
        <ModeChip chip={chip} vim={vim} />
        <ChatHelpKeys chat={chat} bar={bar} />
        {command ? (
          <CommandLine
            commands={lineCommands(acts, chips)}
            sessions={sessions.map((s) => s.name)}
            wrap={vim.listWrap}
            onClose={closeCommand}
          />
        ) : (
          <StatusWords
            foot={oneFoot}
            chat={chat}
            shown={shown}
            count={all.length}
            pulls={viewWordsOf(props, shown, all)}
            notice={notice}
            sessionMenu={props.sessionMenu}
            hint={<PaneHint mac={mac} vim={vim} rows={rows} shown={paneSession} />}
            messages={props.messages}
            listing={listing}
            onMessages={toggleMessages}
          />
        )}
      </footer>
    </div>
  );
}
