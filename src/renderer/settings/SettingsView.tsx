// The Settings window (plan M2): sections on the left with one search over every row, the chosen section's rows on
// the right. Saved as you change; there is no Apply.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ProjectOverrides, RuleList } from "../../claude-settings.js";
import type { Project, SettingKey, SettingsSnapshot } from "../../ipc.js";
import { KEY_ROWS, type KeyRow } from "../../key-map.js";
import { LEADER_PAUSES, UNDO_WINDOWS, USAGE_WARNINGS } from "../../settings.js";
import { SWITCHES, type Switch } from "../../switches.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark, type Spinner } from "../../ui/components/Spark.js";
import { fuzzyMatches } from "../fuzzy.js";
import { findShortcuts, type ShortcutGroup, shortcutGroups } from "../keys.js";
import { ageOf, shortPath } from "../window/sessions.js";
import { ACCENT_OPTIONS, AccentSwatches } from "./AccentSwatches.js";
import { HowItIsSent, type OptOut } from "./Accounts.js";
import { TextSizeControl } from "./TextSizeControl.js";
import { VcPreferences, vcRows } from "./VcPreferences.js";

/** `null` is "not set": Claude Code's own default. */
/** `claude`: the row lives in Claude Code's own settings file, not Klådler's, and says so beside its label. */
type Row = {
  key: SettingKey;
  label: string;
  note: string;
  options: { value: string | null; label: string }[];
  claude?: true;
};
/**
 * `claude`: the section's rows live in Claude Code's own settings file, not Klådler's. `rules`: the section lists
 * Claude Code's permission rules after its rows. `keys`: the section lists the window's shortcuts after its rows.
 * `advanced`: the section shows the troubleshooting actions.
 * `accounts`: the section is the Azure DevOps sign-in. `projects`: the section lists the folders Claude Code worked in.
 * `vc`: the section is Visual Companion's own screen preferences, which vc keeps. `keyMap`: the section ends with Your
 * key map's Open and Reset to defaults.
 */
type Section = {
  id: string;
  title: string;
  claude?: boolean;
  rules?: boolean;
  keys?: boolean;
  advanced?: boolean;
  accounts?: boolean;
  projects?: boolean;
  vc?: boolean;
  keyMap?: boolean;
  groups: { title: string; rows: Row[] }[];
};

const RULE_GROUPS: { list: RuleList; title: string; empty: string }[] = [
  { list: "allow", title: "Allowed without asking", empty: "No tool runs without asking." },
  { list: "ask", title: "Always ask", empty: "No rule asks every time." },
  { list: "deny", title: "Never allowed", empty: "No tool is refused by a rule." },
];

const CLAUDE_FILE = "~/.claude/settings.json";

const ON_OFF = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

/** Advanced's actions: each one a button that does something now, not a setting. */
type Action = "revealLogs" | "copyDiagnostics" | "openKeyMap" | "resetKeyMap";
const ACTIONS: { action: Action; label: string; note: string; button: string }[] = [
  {
    action: "revealLogs",
    label: "Logs",
    note: "Klådler's log and each session's, in your file manager. An error's id points into them.",
    button: "Reveal logs",
  },
  {
    action: "copyDiagnostics",
    label: "Diagnostics",
    note: "Versions, the sessions and how they ended, and the end of the log, on the clipboard for a bug report.",
    button: "Copy diagnostics",
  },
];

const actionsFor = (query: string) => ACTIONS.filter((a) => fuzzyMatches(query, `${a.label} ${a.note} ${a.button}`));

/** Every section and row, in order; the palette lists the rows too (plan M2 P2). */
export const SECTIONS: Section[] = [
  {
    id: "general",
    title: "General",
    groups: [
      {
        title: "Start",
        rows: [
          {
            key: "openAt",
            label: "Open at launch",
            note: "What the window shows when Klådler starts.",
            options: [
              { value: "home", label: "Home" },
              { value: "last", label: "Last session" },
              { value: "needs-you", label: "Needs you" },
            ],
          },
          { key: "launchAtLogin", label: "Launch at login", note: "Opens Klådler when you log in.", options: ON_OFF },
        ],
      },
    ],
  },
  {
    id: "appearance",
    title: "Appearance",
    groups: [
      {
        title: "Theme",
        rows: [
          {
            key: "theme",
            label: "Theme",
            note: "Follows your system unless you pick one. Mocha is dark, Latte is light.",
            options: [
              { value: "system", label: "System" },
              { value: "mocha", label: "Mocha" },
              { value: "latte", label: "Latte" },
            ],
          },
          {
            key: "accent",
            label: "Accent",
            note: "Buttons, picks and the Spark. Waiting stays peach in every accent.",
            options: ACCENT_OPTIONS,
          },
          {
            key: "density",
            label: "Density",
            note: "Compact fits more session rows; touch targets stay 28px.",
            options: [
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ],
          },
        ],
      },
      {
        title: "Type",
        rows: [
          {
            key: "textSize",
            label: "Text size",
            note: "Scales the whole window, chat and panes.",
            options: [
              { value: "small", label: "Small" },
              { value: "default", label: "Default" },
              { value: "large", label: "Large" },
            ],
          },
          {
            key: "codeFont",
            label: "Code font",
            note: "Used for paths, keys and tool lines.",
            options: [
              { value: "jetbrains-mono", label: "JetBrains Mono" },
              { value: "system", label: "System" },
            ],
          },
        ],
      },
      {
        title: "Icon and motion",
        rows: [
          {
            key: "dockIcon",
            label: "Dock icon",
            note: "Auto matches the theme. Macs only.",
            options: [
              { value: "auto", label: "Auto" },
              { value: "mocha", label: "Mocha" },
              { value: "latte", label: "Latte" },
            ],
          },
          {
            key: "workingSpinner",
            label: "Working spinner",
            note: "How the Spark moves while a session works.",
            options: [
              { value: "turn", label: "Turn" },
              { value: "twinkle", label: "Twinkle" },
              { value: "arc", label: "Arc" },
              { value: "orbit", label: "Orbit" },
              { value: "still", label: "Still" },
            ],
          },
          {
            key: "reduceMotion",
            label: "Reduce motion",
            note: "Still Spark, no sheen. System follows your computer's setting; On stills every window.",
            options: [
              { value: "system", label: "System" },
              { value: "on", label: "On" },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "sessions",
    title: "Sessions",
    groups: [
      {
        title: "Defaults for new sessions",
        rows: [
          {
            key: "model",
            label: "Model",
            note: "The model a session starts with. Claude Code and the CLI share it.",
            claude: true,
            options: [
              { value: null, label: "Claude Code's default" },
              { value: "opus", label: "Opus" },
              { value: "sonnet", label: "Sonnet" },
              { value: "haiku", label: "Haiku" },
            ],
          },
          {
            key: "defaultMode",
            label: "Permission mode",
            note: "What a session may do without an approval card, unless you pick another mode when you start it.",
            claude: true,
            options: [
              { value: null, label: "Claude Code's default" },
              { value: "default", label: "Ask first" },
              { value: "acceptEdits", label: "Accept edits" },
              { value: "plan", label: "Plan only" },
              { value: "auto", label: "Auto" },
            ],
          },
        ],
      },
      {
        title: "Handoffs between phases",
        rows: [
          {
            key: "phaseEnd",
            label: "At the end of a phase",
            note: "What happens when a plan's phase is done. Handoffs are saved in the repository's docs/handoffs/, which git ignores.",
            options: [
              { value: "auto", label: "Start the next on its own" },
              { value: "ask", label: "Ask" },
              { value: "off", label: "Off" },
            ],
          },
          {
            key: "handoffAt",
            label: "Suggest a handoff at",
            note: "How full a plan session's context gets before the meter turns peach and Klådler suggests handing off.",
            options: [
              { value: "50", label: "50%" },
              { value: "60", label: "60%" },
              { value: "70", label: "70%" },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "needs-you",
    title: "Needs you & alerts",
    groups: [
      {
        title: "What counts",
        rows: [
          {
            key: "countScreens",
            label: "Screens to review",
            note: "When Claude puts a screen up and waits for a pick. Questions and approvals always count.",
            options: ON_OFF,
          },
          {
            key: "queueOrder",
            label: "Order",
            note: "How the queue sorts.",
            options: [
              { value: "least-sure", label: "Least sure first, then oldest" },
              { value: "oldest", label: "Oldest first" },
            ],
          },
        ],
      },
      {
        title: "When something arrives",
        rows: [
          {
            key: "dockBadge",
            label: "Badge on the app icon",
            note: "How many cards wait, on Klådler's icon.",
            options: ON_OFF,
          },
          {
            key: "dockBounce",
            label: "Bounce the Dock",
            note: "When the first card opens while you're away, never for working. Macs only.",
            options: [
              { value: "never", label: "Never" },
              { value: "once", label: "Once" },
              { value: "until-seen", label: "Until seen" },
            ],
          },
          {
            key: "notifications",
            label: "Notifications",
            note: "A card that opens while Klådler is out of sight shows as a notification, its answers as buttons.",
            options: ON_OFF,
          },
          {
            key: "sound",
            label: "Sound",
            note: "A soft chime for waiting items only, while Klådler is out of sight.",
            options: [
              { value: "off", label: "Off" },
              { value: "chime", label: "Chime" },
            ],
          },
          {
            key: "quietHours",
            label: "Quiet hours",
            note: "Badge only: no bounce, notification or sound.",
            options: [
              { value: "off", label: "Off" },
              { value: "21:00-07:00", label: "21–07" },
              { value: "22:00-08:00", label: "22–08" },
              { value: "23:00-07:00", label: "23–07" },
            ],
          },
        ],
      },
      {
        title: "Answering",
        rows: [
          {
            key: "statusRing",
            label: "Status ring in the menu bar",
            note: "The Spark with the waiting count, a menu to answer cards and the answer panel.",
            options: ON_OFF,
          },
          {
            key: "undoWindow",
            label: "Undo window",
            note: "An answer from Needs you waits this long before it is sent, so U can take it back.",
            options: [
              { value: "off", label: "Off" },
              ...UNDO_WINDOWS.filter((n) => n > 0).map((n) => ({ value: String(n), label: `${n}s` })),
            ],
          },
        ],
      },
      {
        title: "Usage",
        rows: [
          {
            key: "usageWarning",
            label: "Warn about usage at",
            note: "The footer's 5-hour and weekly meters turn amber past this. Your plan's own warning shows either way.",
            options: [
              { value: "off", label: "Off" },
              ...USAGE_WARNINGS.map((n) => ({ value: String(n), label: `${n}%` })),
            ],
          },
        ],
      },
    ],
  },
  { id: "permissions", title: "Permissions", claude: true, rules: true, groups: [] },
  {
    id: "accounts",
    title: "Accounts",
    accounts: true,
    groups: [
      {
        title: "What Claude can read",
        rows: [
          {
            key: "readCode",
            label: "Code in PRs and branches",
            note: "Needed for Claude's first read of the pull requests that wait on you. Off: Klådler doesn't clone or read them, and forgets the reads it kept.",
            options: ON_OFF,
          },
        ],
      },
    ],
  },
  { id: "projects", title: "Projects", projects: true, groups: [] },
  {
    id: "keyboard",
    title: "Keyboard",
    keys: true,
    groups: [
      {
        title: "System-wide",
        rows: [
          {
            key: "systemJump",
            label: "Next waiting card from any app",
            note: "Brings Klådler forward on the next card that waits, even from another app. Off leaves the key to other apps.",
            options: ON_OFF,
          },
        ],
      },
    ],
  },
  {
    id: "vim",
    title: "Vim",
    keyMap: true,
    groups: [
      {
        title: "Vim keys",
        rows: [
          {
            key: "vimKeys",
            label: "Vim keys",
            note: "Space, f, :, j/k and gg/G where you aren't typing. Off leaves the ⌘ keys, the arrows and Esc.",
            options: ON_OFF,
          },
          {
            key: "modeChip",
            label: "Mode chip",
            note: "NORMAL, INSERT, SPACE, HINTS or COMMAND at the status bar's left.",
            options: ON_OFF,
          },
          {
            key: "leaveField",
            label: "Leave a text field",
            note: "Esc always works. Pick a second way that never leaves the home row.",
            options: [
              { value: "esc", label: "Esc only" },
              { value: "jk", label: "jk" },
              { value: "jj", label: "jj" },
              { value: "ctrl-[", label: "Ctrl-[" },
            ],
          },
        ],
      },
      {
        title: "Leader and command line",
        rows: [
          {
            key: "leaderKey",
            label: "Leader key",
            note: "Starts a two-key command; the panel lists what comes next.",
            options: [],
          },
          {
            key: "leaderPause",
            label: "Show what comes next after",
            note: "Keys typed before the panel opens still work.",
            options: [
              { value: "off", label: "Off" },
              ...LEADER_PAUSES.filter((n) => n > 0).map((n) => ({ value: String(n), label: `${n} ms` })),
            ],
          },
          {
            key: "commandKey",
            label: "Command line",
            note: "Opens the : line at the bottom. Tab completes, ↵ runs.",
            options: [],
          },
        ],
      },
      {
        title: "Hints",
        rows: [
          {
            key: "hintKey",
            label: "Hint key",
            note: "Puts a letter on everything you can click. In a session view it replaces F (maximize), which moves to Z.",
            options: [],
          },
          {
            key: "hintLetters",
            label: "Hint letters",
            note: "Home row hands out a s d f g h j k l first.",
            options: [
              { value: "home-row", label: "Home row" },
              { value: "alphabet", label: "Alphabet" },
            ],
          },
        ],
      },
      {
        title: "Moving",
        rows: [
          {
            key: "listWrap",
            label: "Wrap at the ends",
            note: "j on the last row of the sidebar, History or Pull requests goes to the first, as ↓ does in the command line.",
            options: ON_OFF,
          },
          {
            key: "hlPanes",
            label: "h and l between panes",
            note: "After Space keeps h and l free inside a view.",
            options: [
              { value: "after-space", label: "After Space" },
              { value: "always", label: "Always" },
            ],
          },
        ],
      },
    ],
  },
  { id: "visual", title: "Visual Companion", vc: true, groups: [] },
  { id: "advanced", title: "Advanced", advanced: true, groups: [] },
];

/** Where a section's changes go: Claude Code's file, vc's own store, or Klådler's settings.json. */
function savedWhere(s: Section, file: string): string {
  if (s.claude) return `Saved to Claude Code's ${CLAUDE_FILE}`;
  if (s.vc) return "Saved as you change · kept by Visual Companion in this app";
  return `Saved as you change · ${file}`;
}

/** Each section's mark in the list, a 16px line drawing as the canvas's Settings boards draw them. */
const ICONS: Record<string, ReactNode> = {
  general: (
    <>
      <circle cx="8" cy="8" r="2.5" />
      <circle cx="8" cy="8" r="5.5" strokeDasharray="2 1.5" />
    </>
  ),
  appearance: (
    <>
      <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  sessions: <path d="M8 2c.5 3.5 1.5 4.5 5 6-3.5 1.5-4.5 2.5-5 6-.5-3.5-1.5-4.5-5-6 3.5-1.5 4.5-2.5 5-6z" />,
  "needs-you": <circle cx="8" cy="8" r="5.5" />,
  permissions: <path d="M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4C5.2 13 3 10.8 3 7.8v-4z" />,
  accounts: (
    <>
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3 13.5c.8-2.6 2.7-4 5-4s4.2 1.4 5 4" />
    </>
  ),
  projects: <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />,
  keyboard: (
    <>
      <rect x="1.5" y="4.5" width="13" height="7" rx="1.5" />
      <path d="M4 7h1M7 7h1M10 7h2M5 9.5h6" />
    </>
  ),
  vim: <path d="M3.5 3.5l4.5 9 4.5-9" />,
  visual: (
    <>
      <rect x="2" y="3" width="12" height="8.5" rx="1" />
      <path d="M6 14h4" />
    </>
  ),
  advanced: (
    <>
      <circle cx="4" cy="8" r=".8" />
      <circle cx="8" cy="8" r=".8" />
      <circle cx="12" cy="8" r=".8" />
    </>
  ),
};

const isSwitch = (key: SettingKey): key is Switch => SWITCHES.some((s) => s === key);
const isKeyRow = (key: SettingKey): key is KeyRow => key in KEY_ROWS;

/** Rows drawn with their own control, as the board does, not the segmented one. */
const OWN_CONTROLS: SettingKey[] = ["dockIcon", "textSize", "accent", "leaderKey", "hintKey", "commandKey"];

/** RadioGroup values are strings, so "not set" is the empty string there. */
const NOT_SET = "";

/** A row's value, or why it can't be shown. */
/** Rows whose value is the setting's own text. */
const AS_IS = [
  "theme",
  "dockIcon",
  "workingSpinner",
  "density",
  "codeFont",
  "accent",
  "reduceMotion",
  "dockBounce",
  "openAt",
  "queueOrder",
  "phaseEnd",
  "sound",
  "quietHours",
  "hintLetters",
  "leaveField",
  "hlPanes",
] as const;
const isAsIs = (key: SettingKey): key is (typeof AS_IS)[number] => AS_IS.some((k) => k === key);
/** Settings the rows pick as text but the file keeps as numbers. */
const AS_TEXT = ["textSize", "handoffAt"] as const;
const isAsText = (key: SettingKey): key is (typeof AS_TEXT)[number] => AS_TEXT.some((k) => k === key);

/** A number a row offers Off for: 0 is Off. */
const offAtZero = (n: number) => (n === 0 ? "off" : String(n));

function rowValue(settings: SettingsSnapshot, key: SettingKey): { value: string | null } | { error: string } {
  if (isAsIs(key)) return { value: settings[key] };
  if (isAsText(key)) return { value: String(settings[key]) };
  if (key === "launchAtLogin") return { value: settings.launchAtLogin ? "on" : "off" };
  if (isSwitch(key)) return { value: settings[key] ? "on" : "off" };
  if (key === "usageWarning") return { value: settings.usageWarning === null ? "off" : String(settings.usageWarning) };
  if (key === "undoWindow") return { value: offAtZero(settings.undoWindow) };
  if (key === "leaderPause") return { value: offAtZero(settings.leaderPause) };
  if (isKeyRow(key)) return { value: settings.keyMap[KEY_ROWS[key]] };
  if ("error" in settings.claude) return { error: settings.claude.error };
  return { value: settings.claude[key] };
}

/** What a search finds Your key map by, since it isn't a Settings row. */
const KEY_MAP_WORDS = "your key map remap keys keys.json open reset to defaults";

/** What a search finds Accounts by, since its rows aren't Settings rows. */
const ACCOUNT_WORDS = "accounts azure devops sign in personal access token azure cli organizations where it goes terms";

const matches = (row: Row, query: string) =>
  fuzzyMatches(query, `${row.label} ${row.note} ${row.options.map((o) => o.label).join(" ")}`);

type ProjectKey = "model" | "defaultMode";

/** The Sessions rows for a project: "not set" there leaves the choice to the shared file or your defaults. */
const PROJECT_ROWS: (Row & { key: ProjectKey })[] = (["model", "defaultMode"] as const).map((key) => {
  const row = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.rows)).find((r) => r.key === key);
  if (!row) throw new Error(`Sessions has no ${key} row`);
  // A project's rows save to its own .claude/settings.local.json, so they carry no ~/.claude chip.
  const { claude: _, ...shared } = row;
  return {
    ...shared,
    key,
    note: key === "model" ? "Its sessions start with this model." : "Its sessions start in this mode.",
    options: row.options.map((o) => (o.value === null ? { value: null, label: "Not set" } : o)),
  };
});

/** The projects, or why they can't be listed; null while main reads them. */
type Projects = Project[] | { error: string } | null;

/** Projects whose name or path match a search: all of them without one. */
const projectsFor = (projects: Projects, query: string): Projects =>
  projects && !("error" in projects) ? projects.filter((p) => fuzzyMatches(query, `${p.name} ${p.path}`)) : projects;

const anyProject = (projects: Projects) => Array.isArray(projects) && projects.length > 0;

type Props = {
  settings: SettingsSnapshot;
  onChange: (key: SettingKey, value: string | null) => Promise<void>;
  onRemoveRule: (list: RuleList, rule: string) => Promise<void>;
  onForgetFolder: (cwd: string) => Promise<void>;
  onAction: (action: Action) => Promise<void>;
  /** Settings › Accounts, which asks main itself. */
  accounts: ReactNode;
  /** Accounts' Per-repo opt out. */
  optOut: OptOut;
  projects: Projects;
  /** Sets or, with null, removes a project's own model or mode. */
  onSetProject: (path: string, key: ProjectKey, value: string | null) => Promise<void>;
  /** Opens the system's About panel for Klådler. */
  onAbout: () => Promise<void>;
  mac: boolean;
  /** The search to open with: a row's label when the palette opened Settings at that row, else empty. */
  find: string;
};

/** The rules shown for a search: all of them without one. */
function rulesFor(settings: SettingsSnapshot, query: string): Record<RuleList, string[]> | { error: string } {
  if ("error" in settings.claude) return settings.claude;
  const { rules } = settings.claude;
  const keep = (list: string[]) => list.filter((r) => fuzzyMatches(query, r));
  return query ? { allow: keep(rules.allow), ask: keep(rules.ask), deny: keep(rules.deny) } : rules;
}

/** Folders the trust card remembered, A to Z, that match a search. */
const foldersFor = (settings: SettingsSnapshot, query: string) =>
  Object.keys(settings.trustedFolders)
    .filter((cwd) => fuzzyMatches(query, cwd))
    .sort();

const anyRule = (rules: Record<RuleList, string[]> | { error: string }) =>
  !("error" in rules) && (rules.allow.length > 0 || rules.ask.length > 0 || rules.deny.length > 0);

export function SettingsView({
  settings,
  onChange,
  onRemoveRule,
  onForgetFolder,
  onAction,
  accounts,
  optOut,
  projects,
  onSetProject,
  onAbout,
  mac,
  find,
}: Props) {
  // A find that names a section, as the shortcuts sheet's Keyboard settings button does, opens that section.
  const named = SECTIONS.find((s) => s.title.toLowerCase() === find.trim().toLowerCase());
  const [shown, setShown] = useState(named?.id ?? SECTIONS[0]?.id);
  const [query, setQuery] = useState(named ? "" : find);
  const [error, setError] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "f" && (mac ? e.metaKey : e.ctrlKey)) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac]);

  const q = query.trim().toLowerCase();
  // Klådler's own keys: a session's chat, layout and screen keys are vc's, rebound in the session's own sheet.
  const keys = shortcutGroups(mac, [], settings.keyMap);
  // Searching looks through every section; otherwise only the chosen one shows.
  const sections = q
    ? SECTIONS.map((s) => ({
        ...s,
        groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => matches(r, q)) })),
      }))
        .map((s) => ({ ...s, groups: s.groups.filter((g) => g.rows.length > 0) }))
        .filter(
          (s) =>
            s.groups.length > 0 ||
            (s.rules && (anyRule(rulesFor(settings, q)) || foldersFor(settings, q).length > 0)) ||
            (s.keys && findShortcuts(keys, q).length > 0) ||
            (s.advanced && actionsFor(q).length > 0) ||
            (s.accounts && ACCOUNT_WORDS.includes(q)) ||
            (s.projects && anyProject(projectsFor(projects, q))) ||
            (s.vc && vcRows(q).length > 0) ||
            (s.keyMap && fuzzyMatches(q, KEY_MAP_WORDS)),
        )
    : SECTIONS.filter((s) => s.id === shown);

  /** Shows why `work` failed; resolves true once it succeeded. */
  const shownError = (work: Promise<void>): Promise<boolean> => {
    setError(null);
    return work.then(
      () => true,
      (err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      },
    );
  };
  const change = (key: SettingKey, value: string) => shownError(onChange(key, value === NOT_SET ? null : value));

  return (
    <div className="kd-settings">
      <nav className="kd-settings-nav" aria-label="Settings sections">
        <div className="kd-settings-search">
          <input
            aria-label="Search settings"
            ref={search}
            type="search"
            placeholder="Search settings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Kbd keys={`${mac ? "⌘" : "Ctrl"}F`} />
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="kd-settings-section"
            aria-current={!q && s.id === shown ? "page" : undefined}
            onClick={() => {
              setQuery("");
              setShown(s.id);
            }}
          >
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" className="kd-settings-icon">
              {ICONS[s.id]}
            </svg>
            {s.title}
          </button>
        ))}
        <button type="button" className="kd-settings-about" onClick={() => void shownError(onAbout())}>
          <Spark size={16} />
          Klådler · About
        </button>
      </nav>
      <main className="kd-settings-main">
        {error && (
          <p className="kd-settings-error" role="alert">
            {error}
          </p>
        )}
        {sections.length === 0 && <p className="kd-settings-note">No setting matches “{query.trim()}”.</p>}
        {sections.map((s) => (
          <section key={s.id} className="kd-settings-page" aria-labelledby={`kd-settings-${s.id}`}>
            <header className="kd-settings-head">
              <h1 id={`kd-settings-${s.id}`}>{s.title}</h1>
              {!s.advanced && !s.projects && <span className="kd-settings-saved">{savedWhere(s, settings.file)}</span>}
            </header>
            {s.accounts && accounts}
            {s.groups.map((g) => (
              <div key={g.title} className="kd-settings-group">
                <h2 className="kd-settings-caps">{g.title}</h2>
                <div className="kd-settings-rows">
                  {g.rows.map((r) => (
                    <SettingRow key={r.key} row={r} current={rowValue(settings, r.key)} onPick={change} />
                  ))}
                </div>
              </div>
            ))}
            {s.rules && (
              <Rules
                rules={rulesFor(settings, q)}
                searching={q !== ""}
                onRemove={(list, rule) => shownError(onRemoveRule(list, rule))}
              />
            )}
            {s.rules && (!q || foldersFor(settings, q).length > 0) && (
              <TrustedFolders folders={foldersFor(settings, q)} onForget={(cwd) => shownError(onForgetFolder(cwd))} />
            )}
            {s.keys && <Shortcuts groups={findShortcuts(keys, q)} />}
            {s.advanced && <Actions actions={actionsFor(q)} run={(a) => shownError(onAction(a))} />}
            {s.accounts && (
              <HowItIsSent
                neverRead={settings.neverRead}
                optOut={optOut}
                shownError={(work) => void shownError(work)}
              />
            )}
            {s.vc && <VcPreferences rows={vcRows(q)} />}
            {s.keyMap && (!q || fuzzyMatches(q, KEY_MAP_WORDS)) && (
              <KeyMapFile file={settings.keysFile} run={(a) => shownError(onAction(a))} />
            )}
            {s.projects && (
              <ProjectList
                projects={projectsFor(projects, q)}
                onSet={(path, key, value) => shownError(onSetProject(path, key, value))}
              />
            )}
          </section>
        ))}
      </main>
    </div>
  );
}

function SettingRow({
  row,
  current,
  onPick,
  labelId = `kd-row-${row.key}`,
}: {
  row: Row;
  current: { value: string | null } | { error: string };
  onPick: (key: SettingKey, value: string) => void;
  /** Unique on the page: a project's rows repeat the Sessions rows' keys. */
  labelId?: string;
}) {
  const value = "value" in current ? current.value : null;
  // A value set outside Klådler, which it doesn't offer (a full model id, bypassPermissions): shown, not picked.
  const other = value !== null && !OWN_CONTROLS.includes(row.key) && !row.options.some((o) => o.value === value);
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label" id={labelId}>
          {row.label}
          {row.claude && (
            <span className="kd-settings-feature" aria-hidden="true">
              ~/.claude
            </span>
          )}
        </span>
        <span className="kd-settings-note">{row.note}</span>
        {other && <span className="kd-settings-note">Set to “{value}” outside Klådler. A pick here replaces it.</span>}
        {"error" in current && (
          <span className="kd-settings-note kd-settings-error">Can't read Claude Code's settings: {current.error}</span>
        )}
      </div>
      {"value" in current && <RowControl row={row} value={value} other={other} labelId={labelId} onPick={onPick} />}
    </div>
  );
}

/** A row the board draws as a menu, not a segmented pick. */
const MENUS: SettingKey[] = ["leaderPause"];

/** A row's control: a switch for on or off, the board's tiles or menu where it draws one, else a segmented pick. */
function RowControl({
  row,
  value,
  other,
  labelId,
  onPick,
}: {
  row: Row;
  value: string | null;
  other: boolean;
  labelId: string;
  onPick: (key: SettingKey, value: string) => void;
}) {
  if (row.options === ON_OFF) {
    return (
      <button
        type="button"
        role="switch"
        className="kd-switch"
        aria-labelledby={labelId}
        aria-checked={value === "on"}
        onClick={() => onPick(row.key, value === "on" ? "off" : "on")}
      />
    );
  }
  if (row.key === "textSize") {
    return <TextSizeControl labelId={labelId} value={value ?? "default"} onPick={(v) => onPick(row.key, v)} />;
  }
  if (row.key === "accent") {
    return <AccentSwatches labelId={labelId} value={value} onPick={(v) => onPick(row.key, v)} />;
  }
  if (row.key === "dockIcon") {
    return (
      <RadioGroup
        className="kd-dock-tiles"
        aria-labelledby={labelId}
        value={value}
        onValueChange={(v) => onPick(row.key, String(v))}
      >
        {row.options.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-dock-tile">
            <Radio value={o.value ?? NOT_SET} className="kd-sr-only" />
            {/* Each tile draws the icon in its own theme; Auto's follows the one showing. */}
            <span className="kd-dock-face" data-theme={o.value === "auto" ? undefined : (o.value ?? undefined)}>
              <Spark size={34} />
            </span>
            {o.label}
          </label>
        ))}
      </RadioGroup>
    );
  }
  if (row.key === "workingSpinner") {
    return (
      <span className="kd-settings-spinner">
        {/* The pick, running beside its menu. */}
        <Spark size={16} spinner={spinnerOf(value)} />
        <select
          className="kd-settings-pick"
          aria-labelledby={labelId}
          value={value ?? ""}
          onChange={(e) => onPick(row.key, e.target.value)}
        >
          {row.options.map((o) => (
            <option key={o.value} value={o.value ?? ""}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    );
  }
  if (isKeyRow(row.key)) {
    return <KeyControl label={row.label} value={value ?? ""} onPick={(v) => onPick(row.key, v)} />;
  }
  if (MENUS.includes(row.key)) {
    return (
      <select
        className="kd-settings-pick"
        aria-labelledby={labelId}
        value={value ?? ""}
        onChange={(e) => onPick(row.key, e.target.value)}
      >
        {row.options.map((o) => (
          <option key={o.value} value={o.value ?? ""}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <RadioGroup
      className="kd-segmented"
      aria-labelledby={labelId}
      value={other ? null : (value ?? NOT_SET)}
      onValueChange={(v) => onPick(row.key, String(v))}
    >
      {row.options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={o.value ?? NOT_SET} className="kd-segment">
          <Radio value={o.value ?? NOT_SET} className="kd-sr-only" />
          {o.label}
        </label>
      ))}
    </RadioGroup>
  );
}

function Rules({
  rules,
  searching,
  onRemove,
}: {
  rules: Record<RuleList, string[]> | { error: string };
  searching: boolean;
  onRemove: (list: RuleList, rule: string) => void;
}) {
  if ("error" in rules) {
    return <p className="kd-settings-note kd-settings-error">Can't read Claude Code's settings: {rules.error}</p>;
  }
  return RULE_GROUPS.filter((g) => !searching || rules[g.list].length > 0).map((g) => (
    <div key={g.list} className="kd-settings-group">
      <h2 className="kd-settings-caps">{g.title}</h2>
      <div className="kd-settings-rows">
        {rules[g.list].length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">{g.empty}</span>
          </div>
        )}
        {rules[g.list].map((rule) => (
          <div key={rule} className="kd-settings-row">
            <code className="kd-settings-rule">{rule}</code>
            <Button variant="secondary" aria-label={`Remove ${rule}`} onClick={() => onRemove(g.list, rule)}>
              Remove
            </Button>
          </div>
        ))}
      </div>
    </div>
  ));
}

function TrustedFolders({ folders, onForget }: { folders: string[]; onForget: (cwd: string) => void }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Trusted folders</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-note">
            Kept by Klådler. A session in one of these loads its project settings without asking, until they change.
          </span>
        </div>
        {folders.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">No folder is remembered. The trust card can remember one.</span>
          </div>
        )}
        {folders.map((cwd) => (
          <div key={cwd} className="kd-settings-row">
            <code className="kd-settings-rule">{cwd}</code>
            <Button variant="secondary" aria-label={`Forget ${cwd}`} onClick={() => onForget(cwd)}>
              Forget
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** An option's label in the Sessions rows, for a value a project sets; a value Klådler doesn't offer shows as is. */
function optionLabel(key: "model" | "defaultMode", value: string): string {
  const row = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.rows)).find((r) => r.key === key);
  return row?.options.find((o) => o.value === value)?.label ?? value;
}

function Overrides({ overrides }: { overrides: Project["overrides"] }) {
  if ("error" in overrides) {
    return <span className="kd-settings-note kd-settings-error">Can't read its settings: {overrides.error}</span>;
  }
  const set = (["model", "defaultMode"] as const).flatMap((key) => {
    const o = overrides[key];
    return o ? [{ key, ...o }] : [];
  });
  if (set.length === 0) return <span className="kd-settings-note">Uses your defaults</span>;
  return set.map((o) => (
    <span key={o.key} className="kd-settings-note">
      {optionLabel(o.key, o.value)} in <code className="kd-settings-file">{`.claude/${o.file}`}</code>
    </span>
  ));
}

function usedText(ms: number): string {
  const age = ageOf(Math.max(0, ms));
  return age === "now" ? "used just now" : `used ${age} ago`;
}

function ProjectList({
  projects,
  onSet,
}: {
  projects: Projects;
  onSet: (path: string, key: ProjectKey, value: string | null) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const now = Date.now();
  if (projects === null) return <p className="kd-settings-note">Reading your projects…</p>;
  if ("error" in projects) {
    return <p className="kd-settings-note kd-settings-error">Can't list your projects: {projects.error}</p>;
  }
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Projects · {projects.length}</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-note">
            The folders Claude Code worked in. A model or mode a project sets for itself wins over your defaults in its
            sessions.
          </span>
        </div>
        {projects.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">No project yet. A session's folder shows here once it starts.</span>
          </div>
        )}
        {projects.map((p) => (
          <div key={p.path} className="kd-settings-project">
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">{p.name}</span>
                <span className="kd-settings-note">
                  {shortPath(p.path)} · {usedText(now - p.lastUsed)}
                </span>
              </div>
              <div className="kd-settings-overrides">
                <Overrides overrides={p.overrides} />
              </div>
              {!("error" in p.overrides) && (
                <Button
                  variant="secondary"
                  aria-label={`${open === p.path ? "Done with" : "Change"} ${p.name}`}
                  aria-expanded={open === p.path}
                  onClick={() => setOpen(open === p.path ? null : p.path)}
                >
                  {open === p.path ? "Done" : "Change"}
                </Button>
              )}
            </div>
            {open === p.path && !("error" in p.overrides) && (
              <ProjectRows project={p} overrides={p.overrides} onSet={onSet} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A project's own model and mode, as its local file sets them; that file is the only one Klådler writes. */
function ProjectRows({
  project,
  overrides,
  onSet,
}: {
  project: Project;
  overrides: ProjectOverrides;
  onSet: (path: string, key: ProjectKey, value: string | null) => void;
}) {
  const local = (key: ProjectKey) => {
    const o = overrides[key];
    return o?.file === "settings.local.json" ? o.value : null;
  };
  return (
    <>
      {PROJECT_ROWS.map((row) => (
        <SettingRow
          key={row.key}
          row={row}
          labelId={`kd-project-${project.path}-${row.key}`}
          current={{ value: local(row.key) }}
          onPick={(_, value) => onSet(project.path, row.key, value === NOT_SET ? null : value)}
        />
      ))}
      <div className="kd-settings-row">
        <span className="kd-settings-note">
          Saved to <code className="kd-settings-file">.claude/settings.local.json</code> in the project, which stays on
          this computer. Not set leaves it to the project's shared settings, then your defaults.
        </span>
      </div>
    </>
  );
}

function Shortcuts({ groups }: { groups: ShortcutGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <div key={g.title} className="kd-settings-group">
          <h2 className="kd-settings-caps">{g.title}</h2>
          <dl className="kd-settings-rows" aria-label={g.title}>
            {g.rows.map((r) => (
              <div key={`${r.keys} ${r.name}`} className="kd-settings-row">
                <dt className="kd-settings-keyname">{r.name}</dt>
                <dd className="kd-settings-key">
                  <Kbd keys={r.keys} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {groups.length > 0 && (
        <p className="kd-settings-note">
          These are Klådler's own keys. A session's chat, layout and screen keys are listed with ? in the window, and
          rebound from the session's own shortcuts sheet.
        </p>
      )}
    </>
  );
}

function Actions({ actions, run }: { actions: typeof ACTIONS; run: (action: Action) => Promise<boolean> }) {
  // The clipboard shows nothing by itself, so a copy says it worked.
  const [copied, setCopied] = useState(false);
  if (actions.length === 0) return null;
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Troubleshooting</h2>
      <div className="kd-settings-rows">
        {actions.map((a) => (
          <div key={a.action} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{a.label}</span>
              <span className="kd-settings-note">{a.note}</span>
              {copied && a.action === "copyDiagnostics" && (
                <span className="kd-settings-note" role="status">
                  Copied to the clipboard.
                </span>
              )}
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                setCopied(false);
                void run(a.action).then((ok) => setCopied(ok && a.action === "copyDiagnostics"));
              }}
            >
              {a.button}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The pick's own spinner for its preview, so it shows the one picked whatever the root says. */
function spinnerOf(value: string | null): Spinner {
  const known = (["turn", "twinkle", "arc", "orbit"] as const).find((s) => s === value);
  return known ?? "none";
}

/** Keys Change leaves alone: modifiers on their way to a key, and Tab, which moves on and cancels. */
const PASSED = ["Shift", "Meta", "Control", "Alt", "Tab"];

/**
 * A key the key map binds, in a chip, and Change: focus moves to the chip, the next key pressed there becomes the
 * key, and Esc, Cancel or moving away keeps the one there. A key with ⌘, Ctrl or ⌥ is a shortcut, not a key to bind.
 * Main refuses a key that something else holds, and Settings shows why.
 */
function KeyControl({ label, value, onPick }: { label: string; value: string; onPick: (key: string) => void }) {
  const [listening, setListening] = useState(false);
  const chip = useRef<HTMLInputElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (listening) chip.current?.focus();
  }, [listening]);
  const onKey = (e: ReactKeyboardEvent) => {
    if (PASSED.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    setListening(false);
    change.current?.focus();
    if (e.key !== "Escape") onPick(e.key === " " ? "Space" : e.key);
  };
  return (
    <span className="kd-settings-rebind">
      {listening ? (
        <input
          ref={chip}
          readOnly
          className="kd-settings-bound"
          aria-label={`Press the new ${label.toLowerCase()}, or Esc to keep ${value}`}
          value="Press a key"
          onKeyDown={onKey}
          onBlur={() => setListening(false)}
        />
      ) : (
        <span className="kd-settings-bound">{value}</span>
      )}
      <button
        ref={change}
        type="button"
        className="kd-settings-change"
        aria-label={listening ? `Keep the ${label.toLowerCase()}` : `Change ${label.toLowerCase()}`}
        // While listening, a press here mustn't take focus from the chip first, or its blur would end it twice.
        onPointerDown={(e) => listening && e.preventDefault()}
        onClick={() => setListening((l) => !l)}
      >
        {listening ? "Cancel" : "Change"}
      </button>
    </span>
  );
}

/** Your key map: where keys.json is, Open to edit it, and Reset to defaults. */
function KeyMapFile({ file, run }: { file: string; run: (action: Action) => Promise<boolean> }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Your key map</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Remap keys</span>
            <span className="kd-settings-note">
              <span className="kd-settings-file">{file}</span> · read again when you save it
            </span>
          </div>
          <span className="kd-settings-buttons">
            <Button variant="secondary" onClick={() => void run("openKeyMap")}>
              Open
            </Button>
            <Button variant="secondary" onClick={() => void run("resetKeyMap")}>
              Reset to defaults
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}
