// MoonVane's own settings (plan M2, Settings): one settings.json in its profile. Claude Code's settings stay in Claude
// Code's files; this holds only what MoonVane itself decides. No Electron import, so tests read and write real files.

import type { Team } from "@moonvane/azure-devops/protocol";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { isProviderId, PROVIDER_IDS, type ProviderId } from "@moonvane/core/protocol";
import {
  ACCENTS,
  type Accent,
  CODE_FONTS,
  type CodeFont,
  DENSITIES,
  type Density,
  REDUCE_MOTIONS,
  type ReduceMotion,
  TEXT_PERCENT,
  TEXT_SIZES,
  type TextSize,
  THEMES,
  type Theme,
  zoomFactor,
} from "./look.js";

import { SWITCHES, type Switch } from "./switches.js";

export * from "./look.js";

export const ZOOMS = ["in", "out", "reset"] as const;
/** What the zoom keys, the View menu and the palette ask of the text size. */
export type Zoom = (typeof ZOOMS)[number];
/** Percentage points one Zoom in or out takes. */
const ZOOM_STEP = 10;

export const DOCK_ICONS = ["auto", "mocha", "latte"] as const;
export type DockIcon = (typeof DOCK_ICONS)[number];
/** Settings › Appearance › Working spinner: how the Crescent Vane moves while a session works (DESIGN.md). */
export const WORKING_SPINNERS = ["orbit", "turn", "twinkle", "arc", "still"] as const;
export type WorkingSpinner = (typeof WORKING_SPINNERS)[number];

export const DOCK_BOUNCES = ["never", "once", "until-seen"] as const;
export type DockBounce = (typeof DOCK_BOUNCES)[number];

/** What the window shows at launch: home, the session shown last before quitting, or Needs you. */
export const OPEN_AT = ["home", "last", "needs-you"] as const;
export type OpenAt = (typeof OPEN_AT)[number];

/** How Needs you sorts: least sure first, then oldest (the README's order), or oldest first. */
export const QUEUE_ORDERS = ["least-sure", "oldest"] as const;
export type QueueOrder = (typeof QUEUE_ORDERS)[number];

/** Settings' Sound: a soft chime when a card starts waiting, or none. */
export const SOUNDS = ["off", "chime"] as const;
export type Sound = (typeof SOUNDS)[number];

/** The spans Settings › Needs you & alerts' Quiet hours offers, as "HH:MM-HH:MM" in local time; each crosses midnight. */
export const QUIET_HOURS = ["off", "21:00-07:00", "22:00-08:00", "23:00-07:00"] as const;
export type QuietHours = (typeof QUIET_HOURS)[number];

/** How long an answer waits before it leaves, in seconds, so Undo can take it back; 0 sends at once. */
/** Settings › Sessions' At the end of a phase (HO4a): start the next on its own, ask each time, or nothing. */
export const PHASE_ENDS = ["auto", "ask", "off"] as const;
export type PhaseEnd = (typeof PHASE_ENDS)[number];
/** Settings › Sessions' Suggest a handoff at: how full a plan session's context is, in percent. */
export const HANDOFF_ATS = [50, 60, 70] as const;
export type HandoffAt = (typeof HANDOFF_ATS)[number];
/** Which surface templates a new session's prompt lists: all of them, all but `untoldTemplates`, or none. */
export const TEMPLATES_TOLD = ["all", "chosen", "none"] as const;
export type TemplatesTold = (typeof TEMPLATES_TOLD)[number];
/** The most templates a new session's prompt lists, for both shelves together. */
export const TEMPLATES_TOLD_MOST = [10, 20, 40] as const;
export type TemplatesToldMost = (typeof TEMPLATES_TOLD_MOST)[number];
export const UNDO_WINDOWS = [0, 5, 8, 15] as const;
export type UndoWindow = (typeof UNDO_WINDOWS)[number];

/** The order hints hand letters out in: the home row first, or a to z. */
export const HINT_LETTERS = ["home-row", "alphabet"] as const;
export type HintLetters = (typeof HINT_LETTERS)[number];

/** The second way out of a text field besides Esc: none, a letter pair typed quickly, or Ctrl-[. */
export const LEAVE_FIELDS = ["esc", "jk", "jj", "ctrl-["] as const;
export type LeaveField = (typeof LEAVE_FIELDS)[number];

/** How long the Space leader waits, in ms, before its panel shows what comes next; 0 shows it at once. */
export const LEADER_PAUSES = [0, 200, 400] as const;
export type LeaderPause = (typeof LEADER_PAUSES)[number];

/** Where a bare h or l moves focus a pane left or right: only after Space, or always where keys act. */
export const HL_PANES = ["after-space", "always"] as const;
export type HlPanes = (typeof HL_PANES)[number];

/** Settings › Code and diffs: how a review opens, how large its code is in px, and how many columns a tab takes. */
export const DIFF_LAYOUTS = ["unified", "split"] as const;
export type DiffLayout = (typeof DIFF_LAYOUTS)[number];
export const CODE_SIZES = [12, 13, 14, 16] as const;
export type CodeSize = (typeof CODE_SIZES)[number];
export const TAB_WIDTHS = [2, 4, 8] as const;
export type TabWidth = (typeof TAB_WIDTHS)[number];

/** Settings › Sessions' Sessions at a time, of those a coordinator started. */
export const COORDINATOR_SESSIONS = [1, 2, 3, 4, 5, 6] as const;
export type CoordinatorSessions = (typeof COORDINATOR_SESSIONS)[number];
/** Settings › Sessions' Turns per session: after how many a coordinator can't write to one of those any more. */
export const COORDINATOR_TURNS = [20, 40, 60, 80, 100] as const;
export type CoordinatorTurns = (typeof COORDINATOR_TURNS)[number];
/** Settings › Sessions' Dollars per day, at API prices, of a coordinator with its sessions. */
export const COORDINATOR_DOLLARS = [10, 20, 30, 50, 100] as const;
export type CoordinatorDollars = (typeof COORDINATOR_DOLLARS)[number];
/** Settings › Sessions' share of the 5-hour window, in percent, past which none of those starts. */
export const COORDINATOR_SHARES = [50, 60, 70, 80, 90] as const;
export type CoordinatorShare = (typeof COORDINATOR_SHARES)[number];
/** The usage percentages the footer's meters can warn at; the Settings row offers these and Off. */
export const USAGE_WARNINGS = [50, 80, 90] as const;

/** What a sprint's items are grouped by; progress is what stands still, moves and is done. */
export const SPRINT_GROUPS = ["progress", "person", "epic", "type"] as const;
export type SprintGroup = (typeof SPRINT_GROUPS)[number];
/** The current sprint as a list of its items, or as the team's taskboard. */
export const SPRINT_MODES = ["items", "board"] as const;
export const BOARD_GROUPS = ["item", "person", "nothing"] as const;
export type BoardGroup = (typeof BOARD_GROUPS)[number];
/** How a team's sprints show: Work's View menu and its Items or Board. */
export type SprintLook = {
  mode: (typeof SPRINT_MODES)[number];
  group: SprintGroup;
  boardGroup: BoardGroup;
  mine: boolean;
  done: boolean;
  bugsOnly: boolean;
};

export type Settings = {
  /** System follows the OS; Mocha and Latte pin the whole app, its panes and surfaces included. */
  theme: Theme;
  /** Scales every window, its chat, panes and surfaces with it (Settings › Appearance). */
  textSize: TextSize;
  /** The Dock icon's look: Auto matches the theme showing, Mocha and Latte pin it. */
  dockIcon: DockIcon;
  /** How a working session's Spark moves in the window. */
  workingSpinner: WorkingSpinner;
  reduceMotion: ReduceMotion;
  density: Density;
  codeFont: CodeFont;
  accent: Accent;
  diffLayout: DiffLayout;
  codeSize: CodeSize;
  tabWidth: TabWidth;
  /** Settings › General's Open at launch. */
  openAt: OpenAt;
  /** How the Dock bounces when Needs you fills while the window is out of sight: once, or until the app is seen. */
  dockBounce: DockBounce;
  /**
   * Folders whose project settings the user trusted for good, by the fingerprint of those settings then (core's
   * `trustFingerprint`), or two of them with a space between where MoonVane saved the first template since; a session asks
   * again once they change. Written from the trust card and with that template, never by the window's own word.
   */
  trustedFolders: Record<string, string>;
  /** The use of a plan window, in percent, at which its meter turns amber; null warns only when the plan does. */
  usageWarning: number | null;
  /** Settings › Needs you & alerts' Sound. */
  sound: Sound;
  /** Settings › Needs you & alerts' Quiet hours: a new card only updates the badge then. */
  quietHours: QuietHours;
  /** Settings › Needs you & alerts' Order. */
  queueOrder: QueueOrder;
  /** Settings › Needs you & alerts' Undo window: seconds an answer from the window waits in main's outbox. */
  undoWindow: UndoWindow;
  /** Settings › Accounts' Default provider: which AI provider new sessions and background reads start with. */
  defaultProvider: ProviderId;
  /** Settings › Sessions' At the end of a phase (plan HO4a). */
  phaseEnd: PhaseEnd;
  /** Settings › Sessions' Suggest a handoff at, in percent of the context (plan HO4a). */
  handoffAt: HandoffAt;
  /** Settings › Sessions' Sessions at a time (decision 0087): how many of a coordinator's sessions run at once. */
  coordinatorSessions: CoordinatorSessions;
  /** Settings › Sessions' Turns per session (decision 0087). */
  coordinatorTurns: CoordinatorTurns;
  /** Settings › Sessions' Dollars per day (decision 0087). */
  coordinatorDollars: CoordinatorDollars;
  /** Settings › Sessions' No new sessions past this share of the 5-hour window (decision 0087), in percent. */
  coordinatorShare: CoordinatorShare;
  /**
   * Settings › Accounts' Per-repo opt out: Azure DevOps repositories Claude never reads, by "organization/repository
   * id", each with its name as the inbox showed it when added.
   */
  neverRead: Record<string, string>;
  /** The GitHub repositories you track (decision 2057), by GitHub's id for each, with its `owner/name` when you ticked it. */
  trackedRepositories: Record<string, string>;
  /**
   * Settings › Accounts' Local checkouts (issue 543, decision 0025): local checkout folder for each Azure DevOps
   * repository, by "organization/repository id", so pull request file paths open in Antigravity.
   */
  repoCheckouts: Record<string, string>;
  /** The folder that sessions from a project's work items start in (plan DO10), by "organization/project". */
  itemFolders: Record<string, string>;
  /** Settings › Projects' Always start in a new worktree (decision 1601): the folders of the repositories it is on for. */
  newWorktreeIn: string[];
  /** The Azure DevOps team whose sprint you follow (plan DO3); null until you pick one in Settings › Accounts. */
  team: Team | null;
  /** How each team's sprints show (plan DO6), by "organization/team id"; a team without one shows as at first. */
  sprintLooks: Record<string, SprintLook>;
  /** The old work items you said are still yours (plan DO21), by "organization/id", with when each had last changed. */
  keptItems: Record<string, string>;
  /** Your own server (plan SV6), as you write it after `ssh`: `sam@north.example.com`, or a name from your SSH settings. */
  serverAddress: string | null;
  /** Claude Code sessions archived in History (plan M2 H2): it hides them until restored; their transcripts stay. */
  archivedSessions: string[];
  /**
   * The surface templates Claude isn't told of, each by its file's path: in the repository's `.moonvane/surfaces/`, or in
   * the profile's `library` for one of your own. A template that isn't here is listed in a session's prompt.
   */
  untoldTemplates: string[];
  templatesTold: TemplatesTold;
  templatesToldMost: TemplatesToldMost;
  /** Settings › Vim's Hint letters. */
  hintLetters: HintLetters;
  /** Settings › Vim's Leave a text field. */
  leaveField: LeaveField;
  /** Settings › Vim's Show what comes next after. */
  leaderPause: LeaderPause;
  /** Settings › Vim's h and l between panes. */
  hlPanes: HlPanes;
} & Record<Switch, boolean>;

/** The settings the main window's Vim-style keys read (Settings › Vim). */
export type VimSettings = Pick<
  Settings,
  "vimKeys" | "modeChip" | "leaveField" | "leaderPause" | "hintLetters" | "listWrap" | "hlPanes"
>;

export const vimOf = ({
  vimKeys,
  modeChip,
  leaveField,
  leaderPause,
  hintLetters,
  listWrap,
  hlPanes,
}: Settings): VimSettings => ({
  vimKeys,
  modeChip,
  leaveField,
  leaderPause,
  hintLetters,
  listWrap,
  hlPanes,
});

/** What the main window's diffs read (Settings › Code and diffs). */
export type CodeLook = Pick<Settings, "diffLayout" | "codeSize" | "wrapLines" | "tabWidth">;

export const codeLookOf = ({ diffLayout, codeSize, wrapLines, tabWidth }: Settings): CodeLook => ({
  ...{ diffLayout, codeSize, wrapLines, tabWidth },
});

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  textSize: "default",
  dockIcon: "auto",
  workingSpinner: "orbit",
  reduceMotion: "system",
  density: "comfortable",
  codeFont: "jetbrains-mono",
  accent: "mauve",
  diffLayout: "unified",
  codeSize: 13,
  tabWidth: 8,
  openAt: "last",
  dockBounce: "once",
  trustedFolders: {},
  neverRead: {},
  trackedRepositories: {},
  repoCheckouts: {},
  itemFolders: {},
  newWorktreeIn: [],
  team: null,
  sprintLooks: {},
  keptItems: {},
  serverAddress: null,
  systemJump: true,
  notifications: true,
  dockBadge: true,
  statusRing: true,
  countScreens: true,
  countComments: true,
  countMentions: true,
  countBuilds: true,
  finishNotices: false,
  wrapLines: true,
  readCode: true,
  readDiscussions: true,
  codeDrawings: false,
  followPulls: true,
  phone: false,
  phoneAwake: false,
  vimKeys: true,
  modeChip: true,
  listWrap: false,
  tourMarks: true,
  gitHub: false,
  claudeLogin: false,
  offerToSaveTemplate: true,
  templatesOnNewSession: true,
  queueOrder: "least-sure",
  sound: "off",
  quietHours: "off",
  usageWarning: 80,
  undoWindow: 8,
  defaultProvider: "claude",
  phaseEnd: "auto",
  handoffAt: 60,
  coordinatorSessions: 3,
  coordinatorTurns: 40,
  coordinatorDollars: 30,
  coordinatorShare: 80,
  archivedSessions: [],
  untoldTemplates: [],
  templatesTold: "chosen",
  templatesToldMost: 20,
  hintLetters: "home-row",
  leaveField: "esc",
  leaderPause: 400,
  hlPanes: "after-space",
};

/** The settings, with the default for any not set yet. Throws on a file that isn't MoonVane's settings. */
export async function readSettings(file: string): Promise<Settings> {
  const data = await readJsonFile(file);
  if (data === undefined) return { ...DEFAULT_SETTINGS };
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  const read = data;
  const {
    theme = DEFAULT_SETTINGS.theme,
    textSize = DEFAULT_SETTINGS.textSize,
    dockIcon = DEFAULT_SETTINGS.dockIcon,
    workingSpinner = DEFAULT_SETTINGS.workingSpinner,
    reduceMotion = DEFAULT_SETTINGS.reduceMotion,
    density = DEFAULT_SETTINGS.density,
    codeFont = DEFAULT_SETTINGS.codeFont,
    accent = DEFAULT_SETTINGS.accent,
    diffLayout = DEFAULT_SETTINGS.diffLayout,
    codeSize = DEFAULT_SETTINGS.codeSize,
    tabWidth = DEFAULT_SETTINGS.tabWidth,
    dockBounce = DEFAULT_SETTINGS.dockBounce,
    openAt = DEFAULT_SETTINGS.openAt,
    queueOrder = DEFAULT_SETTINGS.queueOrder,
    sound = DEFAULT_SETTINGS.sound,
    quietHours = DEFAULT_SETTINGS.quietHours,
    trustedFolders = {},
    neverRead = {},
    trackedRepositories = {},
    repoCheckouts = {},
    itemFolders = {},
    newWorktreeIn = [],
    team = null,
    sprintLooks = {},
    keptItems = {},
    serverAddress = null,
    usageWarning = DEFAULT_SETTINGS.usageWarning,
    undoWindow = DEFAULT_SETTINGS.undoWindow,
    defaultProvider = DEFAULT_SETTINGS.defaultProvider,
    phaseEnd = DEFAULT_SETTINGS.phaseEnd,
    handoffAt = DEFAULT_SETTINGS.handoffAt,
    coordinatorSessions = DEFAULT_SETTINGS.coordinatorSessions,
    coordinatorTurns = DEFAULT_SETTINGS.coordinatorTurns,
    coordinatorDollars = DEFAULT_SETTINGS.coordinatorDollars,
    coordinatorShare = DEFAULT_SETTINGS.coordinatorShare,
    archivedSessions = [],
    untoldTemplates = [],
    templatesTold = DEFAULT_SETTINGS.templatesTold,
    templatesToldMost = DEFAULT_SETTINGS.templatesToldMost,
    hintLetters = DEFAULT_SETTINGS.hintLetters,
    leaveField = DEFAULT_SETTINGS.leaveField,
    leaderPause = DEFAULT_SETTINGS.leaderPause,
    hlPanes = DEFAULT_SETTINGS.hlPanes,
  } = read;
  const switches = { ...DEFAULT_SETTINGS };
  for (const key of SWITCHES) {
    const value = read[key] ?? DEFAULT_SETTINGS[key];
    if (typeof value !== "boolean") throw new Error(`${file}: "${key}" is not true or false`);
    switches[key] = value;
  }
  return {
    ...switches,
    theme: themeOf(theme),
    textSize: textSizeOf(textSize),
    dockIcon: dockIconOf(dockIcon),
    workingSpinner: workingSpinnerOf(workingSpinner),
    reduceMotion: reduceMotionOf(reduceMotion),
    density: densityOf(density),
    codeFont: codeFontOf(codeFont),
    accent: accentOf(accent),
    diffLayout: diffLayoutOf(diffLayout),
    codeSize: codeSizeOf(codeSize),
    tabWidth: tabWidthOf(tabWidth),
    dockBounce: dockBounceOf(dockBounce),
    openAt: openAtOf(openAt),
    queueOrder: queueOrderOf(queueOrder),
    sound: soundOf(sound),
    quietHours: quietHoursOf(quietHours),
    trustedFolders: trustedFoldersOf(trustedFolders, file),
    neverRead: neverReadOf(neverRead, file),
    trackedRepositories: trackedRepositoriesOf(trackedRepositories, file),
    repoCheckouts: repoCheckoutsOf(repoCheckouts, file),
    itemFolders: itemFoldersOf(itemFolders, file),
    newWorktreeIn: newWorktreeInOf(newWorktreeIn, file),
    team: team === null ? null : teamOf(team),
    sprintLooks: sprintLooksOf(sprintLooks, file),
    keptItems: keptItemsOf(keptItems, file),
    serverAddress: serverAddressOf(serverAddress),
    usageWarning: usageWarningOf(usageWarning),
    undoWindow: undoWindowOf(undoWindow),
    defaultProvider: defaultProviderOf(defaultProvider),
    phaseEnd: phaseEndOf(phaseEnd),
    handoffAt: handoffAtOf(handoffAt),
    coordinatorSessions: coordinatorSessionsOf(coordinatorSessions),
    coordinatorTurns: coordinatorTurnsOf(coordinatorTurns),
    coordinatorDollars: coordinatorDollarsOf(coordinatorDollars),
    coordinatorShare: coordinatorShareOf(coordinatorShare),
    archivedSessions: archivedOf(archivedSessions, file),
    untoldTemplates: untoldTemplatesOf(untoldTemplates, file),
    templatesTold: templatesToldOf(templatesTold),
    templatesToldMost: templatesToldMostOf(templatesToldMost),
    hintLetters: hintLettersOf(hintLetters),
    leaveField: leaveFieldOf(leaveField),
    leaderPause: leaderPauseOf(leaderPause),
    hlPanes: hlPanesOf(hlPanes),
  };
}

/** Archives the Claude Code session `id` in History, or restores it; each id is kept once. */
export function archiveChange(id: string, archived: boolean, now: Settings): Pick<Settings, "archivedSessions"> {
  const rest = now.archivedSessions.filter((a) => a !== id);
  return { archivedSessions: archived ? [...rest, id] : rest };
}

/** Replaces the file in one step, so a crash mid-write leaves the old settings, not half a file. */
export async function writeSettings(file: string, settings: Settings): Promise<void> {
  await writeJsonAtomic(file, settings);
}

/**
 * One change from Settings, checked where it enters main against the settings now. The window can forget
 * a trusted folder but never add one.
 */
export function changeOf(key: unknown, value: unknown, now: Settings): Partial<Settings> {
  const picked = pickOf(key, value);
  if (picked) return picked;
  // The window's rows pick strings; the file keeps a boolean.
  const on = SWITCHES.find((s) => s === key);
  if (on) {
    if (value !== "on" && value !== "off") throw new Error(`${on} must be on or off, not ${String(value)}`);
    return { [on]: value === "on" };
  }
  const numbered = numberOf(key, value);
  if (numbered) return numbered;
  const devOps = devOpsOf(key, value, now);
  if (devOps) return devOps;
  if (key === "phaseEnd") return { phaseEnd: phaseEndOf(value) };
  if (key === "serverAddress") return { serverAddress: serverAddressOf(value) };
  if (key === "zoom") return { textSize: zoomed(value, now.textSize) };
  const tracked = trackingOf(key, value, now);
  if (tracked) return tracked;
  const removed = removalOf(key, value, now);
  if (removed) return removed;
  throw new Error(`There is no setting "${String(key)}"`);
}

/** What Work remembers: the team you follow, how its sprints show and the old items you kept; null for any other key. */
function devOpsOf(key: unknown, value: unknown, now: Settings): Partial<Settings> | null {
  if (key === "team") return { team: teamOf(value) };
  if (key === "sprintLook") {
    const { team, look } = isObject(value) ? value : {};
    if (typeof team !== "string") throw new Error("How a sprint shows needs its team");
    return { sprintLooks: { ...now.sprintLooks, [team]: sprintLookOf(look) } };
  }
  if (key === "keepItem") {
    const { organization, id, changed } = isObject(value) ? value : {};
    if (typeof organization !== "string" || !Number.isSafeInteger(id) || typeof changed !== "string")
      throw new Error("Keeping a work item needs its organization, its number and when it last changed");
    return { keptItems: { ...now.keptItems, [`${organization}/${id}`]: changed } };
  }
  return null;
}

/** Starting to track a GitHub repository, by GitHub's number for it, or stopping; null for any other key. */
function trackingOf(key: unknown, value: unknown, now: Settings): Partial<Settings> | null {
  if (key === "track") {
    const { id, name } = isObject(value) ? value : {};
    if (typeof id !== "string" || !/^\d+$/.test(id) || typeof name !== "string")
      throw new Error("Tracking a repository needs its id and its name");
    return { trackedRepositories: { ...now.trackedRepositories, [id]: name } };
  }
  if (key === "stopTracking") {
    if (typeof value !== "string" || !Object.hasOwn(now.trackedRepositories, value))
      throw new Error(`${String(value)} is not a repository you track`);
    const { [value]: _stopped, ...rest } = now.trackedRepositories;
    return { trackedRepositories: rest };
  }
  return null;
}

/** Taking a trusted folder or an opted-out repository off its list, or null for any other key. */
function removalOf(key: unknown, value: unknown, now: Settings): Partial<Settings> | null {
  if (key === "forgetFolder") {
    if (typeof value !== "string" || !(value in now.trustedFolders)) {
      throw new Error(`${String(value)} is not a remembered folder`);
    }
    const { [value]: _forgotten, ...rest } = now.trustedFolders;
    return { trustedFolders: rest };
  }
  if (key === "readAgain") {
    if (typeof value !== "string" || !(value in now.neverRead)) throw new Error(`${String(value)} is not opted out`);
    const { [value]: _again, ...rest } = now.neverRead;
    return { neverRead: rest };
  }
  if (key === "clearRepoCheckout") {
    if (typeof value !== "string" || !Object.hasOwn(now.repoCheckouts, value)) {
      throw new Error(`${String(value)} has no local checkout`);
    }
    const { [value]: _cleared, ...rest } = now.repoCheckouts;
    return { repoCheckouts: rest };
  }
  return null;
}

/** A change to a number the Settings rows pick as text, "off" or a figure; null for any other key. */
function numberOf(key: unknown, value: unknown): Partial<Settings> | null {
  if (key === "usageWarning") return { usageWarning: usageWarningOf(value === "off" ? null : Number(value)) };
  if (key === "undoWindow") return { undoWindow: undoWindowOf(value === "off" ? 0 : Number(value)) };
  if (key === "handoffAt") return { handoffAt: handoffAtOf(Number(value)) };
  if (key === "coordinatorSessions") return { coordinatorSessions: coordinatorSessionsOf(Number(value)) };
  if (key === "coordinatorTurns") return { coordinatorTurns: coordinatorTurnsOf(Number(value)) };
  if (key === "coordinatorDollars") return { coordinatorDollars: coordinatorDollarsOf(Number(value)) };
  if (key === "coordinatorShare") return { coordinatorShare: coordinatorShareOf(Number(value)) };
  if (key === "leaderPause") return { leaderPause: leaderPauseOf(value === "off" ? 0 : Number(value)) };
  return null;
}

/** A change to one of the rows that pick from a list, or null for any other key. */
function pickOf(key: unknown, value: unknown): Partial<Settings> | null {
  if (key === "theme") return { theme: themeOf(value) };
  if (key === "textSize") return { textSize: textSizeOf(value) };
  if (key === "dockIcon") return { dockIcon: dockIconOf(value) };
  if (key === "workingSpinner") return { workingSpinner: workingSpinnerOf(value) };
  if (key === "reduceMotion") return { reduceMotion: reduceMotionOf(value) };
  if (key === "density") return { density: densityOf(value) };
  if (key === "codeFont") return { codeFont: codeFontOf(value) };
  if (key === "accent") return { accent: accentOf(value) };
  if (key === "dockBounce") return { dockBounce: dockBounceOf(value) };
  if (key === "openAt") return { openAt: openAtOf(value) };
  if (key === "queueOrder") return { queueOrder: queueOrderOf(value) };
  if (key === "sound") return { sound: soundOf(value) };
  if (key === "quietHours") return { quietHours: quietHoursOf(value) };
  if (key === "defaultProvider") return { defaultProvider: defaultProviderOf(value) };
  return codePickOf(key, value) ?? vimPickOf(key, value) ?? templatePickOf(key, value);
}

/** A change to which templates a session's prompt lists, or how many, or null for any other key. */
function templatePickOf(key: unknown, value: unknown): Partial<Settings> | null {
  if (key === "templatesTold") return { templatesTold: templatesToldOf(value) };
  if (key === "templatesToldMost") return { templatesToldMost: templatesToldMostOf(Number(value)) };
  return null;
}

/** A change to one of Settings › Code and diffs' rows that pick from a list, or null for any other key. */
function codePickOf(key: unknown, value: unknown): Partial<Settings> | null {
  if (key === "diffLayout") return { diffLayout: diffLayoutOf(value) };
  if (key === "codeSize") return { codeSize: codeSizeOf(Number(value)) };
  if (key === "tabWidth") return { tabWidth: tabWidthOf(Number(value)) };
  return null;
}

/** A change to one of Settings › Vim's rows that pick from a list, or null for any other key. */
function vimPickOf(key: unknown, value: unknown): Partial<Settings> | null {
  if (key === "hintLetters") return { hintLetters: hintLettersOf(value) };
  if (key === "leaveField") return { leaveField: leaveFieldOf(value) };
  if (key === "hlPanes") return { hlPanes: hlPanesOf(value) };
  return null;
}

/** The title bar's switch: the theme that isn't showing, whether the one showing was picked or the system's. */
export const otherTheme = (dark: boolean): Theme => (dark ? "latte" : "mocha");

/** The text size one zoom step from `size`: a named size where one has that percent, so Settings shows it picked. */
function zoomed(value: unknown, size: TextSize): TextSize {
  const zoom = ZOOMS.find((z) => z === value);
  if (!zoom) throw new Error(`Zoom must be one of ${ZOOMS.join(", ")}`);
  if (zoom === "reset") return "default";
  const step = zoom === "in" ? ZOOM_STEP : -ZOOM_STEP;
  const percent = Math.round(zoomFactor(size) * 100) + step;
  const next = Math.min(TEXT_PERCENT.max, Math.max(TEXT_PERCENT.min, percent));
  return TEXT_SIZES.find((t) => zoomFactor(t) === next / 100) ?? next;
}

function trustedFoldersOf(value: unknown, file: string): Record<string, string> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string");
  if (!ok) throw new Error(`${file}: "trustedFolders" is not a map of folder to fingerprint`);
  return value as Record<string, string>;
}

function neverReadOf(value: unknown, file: string): Record<string, string> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string");
  if (!ok) throw new Error(`${file}: "neverRead" is not a map of repository to its name`);
  return value as Record<string, string>;
}

function trackedRepositoriesOf(value: unknown, file: string): Record<string, string> {
  if (!isObject(value) || !Object.values(value).every((v) => typeof v === "string"))
    throw new Error(`${file}: "trackedRepositories" is not a map of repository to its name`);
  return value as Record<string, string>;
}

function itemFoldersOf(value: unknown, file: string): Record<string, string> {
  if (!isObject(value) || !Object.values(value).every((v) => typeof v === "string"))
    throw new Error(`${file}: "itemFolders" is not a map of project to folder`);
  return value as Record<string, string>;
}

function newWorktreeInOf(value: unknown, file: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string"))
    throw new Error(`${file}: "newWorktreeIn" is not a list of folders`);
  return value;
}

function untoldTemplatesOf(value: unknown, file: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string"))
    throw new Error(`${file}: "untoldTemplates" is not a list of files`);
  return value;
}

function teamOf(value: unknown): Team {
  const { organization, projectId, project, id, name } = isObject(value) ? value : {};
  if (
    typeof organization !== "string" ||
    typeof projectId !== "string" ||
    typeof project !== "string" ||
    typeof id !== "string" ||
    typeof name !== "string"
  ) {
    throw new Error("A team must have its organization, project, id and name");
  }
  return { organization, projectId, project, id, name };
}

/** One word that SSH can't take for an option, since it is what `ssh` gets as where to go. */
function serverAddressOf(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !/^[^\s-]\S*$/.test(value))
    throw new Error("A server's address is one word, as you write it after ssh: sam@north.example.com");
  return value;
}

function sprintLookOf(value: unknown): SprintLook {
  // One kept before the board came has no mode, nor what the board is grouped by.
  const { mode = "items", group, boardGroup = "item", mine, done, bugsOnly } = isObject(value) ? value : {};
  const shown = SPRINT_MODES.find((m) => m === mode);
  const known = SPRINT_GROUPS.find((g) => g === group);
  const board = BOARD_GROUPS.find((g) => g === boardGroup);
  if (!shown || !known || !board)
    throw new Error("How a sprint shows must have its mode and what its items and its board are grouped by");
  if (typeof mine !== "boolean" || typeof done !== "boolean" || typeof bugsOnly !== "boolean")
    throw new Error("How a sprint shows must have mine, done and bugsOnly as true or false");
  return { mode: shown, group: known, boardGroup: board, mine, done, bugsOnly };
}

function sprintLooksOf(value: unknown, file: string): Record<string, SprintLook> {
  if (!isObject(value)) throw new Error(`${file}: "sprintLooks" is not a map of team to how its sprints show`);
  return Object.fromEntries(Object.entries(value).map(([team, look]) => [team, sprintLookOf(look)]));
}

function keptItemsOf(value: unknown, file: string): Record<string, string> {
  if (!isObject(value) || !Object.values(value).every((v) => typeof v === "string"))
    throw new Error(`${file}: "keptItems" is not a map of work item to when it last changed`);
  return value as Record<string, string>;
}

function repoCheckoutsOf(value: unknown, file: string): Record<string, string> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string" && v.trim() !== "");
  if (!ok) throw new Error(`${file}: "repoCheckouts" is not a map of repository to checkout folder`);
  return value as Record<string, string>;
}

function archivedOf(value: unknown, file: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw new Error(`${file}: "archivedSessions" is not a list of session ids`);
  }
  return value;
}

function leaveFieldOf(value: unknown): LeaveField {
  const known = LEAVE_FIELDS.find((l) => l === value);
  if (!known) throw new Error(`Leave a text field must be one of ${LEAVE_FIELDS.join(", ")}`);
  return known;
}

function hlPanesOf(value: unknown): HlPanes {
  const known = HL_PANES.find((h) => h === value);
  if (!known) throw new Error(`h and l between panes must be one of ${HL_PANES.join(", ")}`);
  return known;
}

function leaderPauseOf(value: unknown): LeaderPause {
  const known = LEADER_PAUSES.find((p) => p === value);
  if (known === undefined) throw new Error(`Show what comes next after must be one of ${LEADER_PAUSES.join(", ")} ms`);
  return known;
}

function hintLettersOf(value: unknown): HintLetters {
  const known = HINT_LETTERS.find((h) => h === value);
  if (!known) throw new Error(`Hint letters must be one of ${HINT_LETTERS.join(", ")}`);
  return known;
}

function soundOf(value: unknown): Sound {
  const known = SOUNDS.find((s) => s === value);
  if (!known) throw new Error(`The sound must be one of ${SOUNDS.join(", ")}`);
  return known;
}

function quietHoursOf(value: unknown): QuietHours {
  const known = QUIET_HOURS.find((q) => q === value);
  if (!known) throw new Error(`Quiet hours must be one of ${QUIET_HOURS.join(", ")}`);
  return known;
}

function templatesToldOf(value: unknown): TemplatesTold {
  const known = TEMPLATES_TOLD.find((t) => t === value);
  if (!known) throw new Error(`The templates Claude is told of must be one of ${TEMPLATES_TOLD.join(", ")}`);
  return known;
}

function templatesToldMostOf(value: unknown): TemplatesToldMost {
  const known = TEMPLATES_TOLD_MOST.find((n) => n === value);
  if (!known) throw new Error(`The most templates Claude is told of must be one of ${TEMPLATES_TOLD_MOST.join(", ")}`);
  return known;
}

function queueOrderOf(value: unknown): QueueOrder {
  const known = QUEUE_ORDERS.find((o) => o === value);
  if (!known) throw new Error(`The order must be one of ${QUEUE_ORDERS.join(", ")}`);
  return known;
}

function phaseEndOf(value: unknown): PhaseEnd {
  const known = PHASE_ENDS.find((p) => p === value);
  if (!known) throw new Error(`At the end of a phase must be one of ${PHASE_ENDS.join(", ")}`);
  return known;
}

function handoffAtOf(value: unknown): HandoffAt {
  const known = HANDOFF_ATS.find((n) => n === value);
  if (known === undefined) throw new Error(`Suggest a handoff at must be one of ${HANDOFF_ATS.join(", ")}%`);
  return known;
}

function coordinatorSessionsOf(value: unknown): CoordinatorSessions {
  const known = COORDINATOR_SESSIONS.find((n) => n === value);
  if (known === undefined) throw new Error(`Sessions at a time must be one of ${COORDINATOR_SESSIONS.join(", ")}`);
  return known;
}

function coordinatorTurnsOf(value: unknown): CoordinatorTurns {
  const known = COORDINATOR_TURNS.find((n) => n === value);
  if (known === undefined) throw new Error(`Turns per session must be one of ${COORDINATOR_TURNS.join(", ")}`);
  return known;
}

function coordinatorDollarsOf(value: unknown): CoordinatorDollars {
  const known = COORDINATOR_DOLLARS.find((n) => n === value);
  if (known === undefined) throw new Error(`Dollars per day must be one of ${COORDINATOR_DOLLARS.join(", ")}`);
  return known;
}

function coordinatorShareOf(value: unknown): CoordinatorShare {
  const known = COORDINATOR_SHARES.find((n) => n === value);
  if (known === undefined)
    throw new Error(`The share of the 5-hour window must be one of ${COORDINATOR_SHARES.join(", ")}%`);
  return known;
}

function undoWindowOf(value: unknown): UndoWindow {
  const known = UNDO_WINDOWS.find((s) => s === value);
  if (known === undefined) throw new Error(`The undo window must be one of ${UNDO_WINDOWS.join(", ")} seconds`);
  return known;
}

function themeOf(value: unknown): Theme {
  const known = THEMES.find((t) => t === value);
  if (!known) throw new Error(`The theme must be one of ${THEMES.join(", ")}`);
  return known;
}

/** A named size, or a whole percent: a number from settings.json, or its digits from Settings. */
function textSizeOf(value: unknown): TextSize {
  const known = TEXT_SIZES.find((t) => t === value);
  if (known) return known;
  const percent = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (Number.isInteger(percent) && Number(percent) >= TEXT_PERCENT.min && Number(percent) <= TEXT_PERCENT.max) {
    return Number(percent);
  }
  throw new Error(
    `The text size must be one of ${TEXT_SIZES.join(", ")}, or a whole percent from ${TEXT_PERCENT.min} to ${TEXT_PERCENT.max}`,
  );
}

function accentOf(value: unknown): Accent {
  const known = ACCENTS.find((a) => a === value);
  if (!known) throw new Error(`Accent must be one of ${ACCENTS.join(", ")}`);
  return known;
}

function diffLayoutOf(value: unknown): DiffLayout {
  const known = DIFF_LAYOUTS.find((l) => l === value);
  if (!known) throw new Error(`Layout must be one of ${DIFF_LAYOUTS.join(", ")}`);
  return known;
}

function codeSizeOf(value: unknown): CodeSize {
  const known = CODE_SIZES.find((s) => s === value);
  if (!known) throw new Error(`Code size must be one of ${CODE_SIZES.join(", ")}`);
  return known;
}

function tabWidthOf(value: unknown): TabWidth {
  const known = TAB_WIDTHS.find((w) => w === value);
  if (!known) throw new Error(`Tab width must be one of ${TAB_WIDTHS.join(", ")}`);
  return known;
}

function codeFontOf(value: unknown): CodeFont {
  const known = CODE_FONTS.find((f) => f === value);
  if (!known) throw new Error(`Code font must be one of ${CODE_FONTS.join(", ")}`);
  return known;
}

function densityOf(value: unknown): Density {
  const known = DENSITIES.find((d) => d === value);
  if (!known) throw new Error(`Density must be one of ${DENSITIES.join(", ")}`);
  return known;
}

function reduceMotionOf(value: unknown): ReduceMotion {
  const known = REDUCE_MOTIONS.find((m) => m === value);
  if (!known) throw new Error(`Reduce motion must be one of ${REDUCE_MOTIONS.join(", ")}`);
  return known;
}

function dockIconOf(value: unknown): DockIcon {
  const known = DOCK_ICONS.find((i) => i === value);
  if (!known) throw new Error(`The Dock icon must be one of ${DOCK_ICONS.join(", ")}`);
  return known;
}

function workingSpinnerOf(value: unknown): WorkingSpinner {
  const known = WORKING_SPINNERS.find((w) => w === value);
  if (!known) throw new Error(`The working spinner must be one of ${WORKING_SPINNERS.join(", ")}`);
  return known;
}

function dockBounceOf(value: unknown): DockBounce {
  const known = DOCK_BOUNCES.find((b) => b === value);
  if (!known) throw new Error(`The Dock bounce must be one of ${DOCK_BOUNCES.join(", ")}`);
  return known;
}

function openAtOf(value: unknown): OpenAt {
  const known = OPEN_AT.find((o) => o === value);
  if (!known) throw new Error(`Open at launch must be one of ${OPEN_AT.join(", ")}`);
  return known;
}

function usageWarningOf(value: unknown): number | null {
  if (value === null) return null;
  const known = USAGE_WARNINGS.find((n) => n === value);
  if (known === undefined) throw new Error(`The usage warning must be off or one of ${USAGE_WARNINGS.join(", ")}%`);
  return known;
}

function defaultProviderOf(value: unknown): ProviderId {
  if (!isProviderId(value)) throw new Error(`Default provider must be one of ${PROVIDER_IDS.join(", ")}`);
  return value;
}
