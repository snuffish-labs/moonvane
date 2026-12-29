import type { DevOpsState, TeamChoices } from "@moonvane/azure-devops/protocol";
import type { GitHubState, Repositories } from "@moonvane/github/protocol";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import type { DefaultEffort, Project, SettingsSnapshot } from "../../shared/ipc.js";
import { DEFAULT_SETTINGS, type VimSettings, vimOf } from "../../shared/settings.js";
import { gitHubIssues } from "./github-issues.js";

/** The Vim-style keys as they are from the start. */
export const vim: VimSettings = vimOf(DEFAULT_SETTINGS);

export const settings: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  trustedFolders: { "/home/me/Projects/shop-api": "fingerprint" },
  gitHub: true,
  trackedRepositories: {
    "501": "example-labs/atlas",
    "503": "example-labs/map-styles",
    "504": "example-labs/tidy-cli",
  },
  file: "~/.config/moonvane/settings.json",
  launchAtLogin: false,
  keyMap: DEFAULT_KEYS,
  keysFile: "~/.config/moonvane/keys.json",
  always: {
    "/home/me/Projects/shop-api": [
      { key: "push", text: "pushes of a session's own branch to github.com/acme/shop-api" },
      { key: "edit", text: "edits in the session's folder" },
    ],
  },
  claude: {
    model: "opus",
    defaultMode: "plan",
    rules: { allow: ["Bash(npm test)", "Read(./docs/**)"], ask: [], deny: ["Bash(rm -rf:*)"] },
  },
};
export const projects: Project[] = [
  {
    path: "/home/me/Projects/shop-api",
    name: "shop-api",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: { value: "sonnet", file: "settings.local.json" }, defaultMode: null },
    newWorktree: true,
  },
  {
    path: "/home/me/Projects/kladler",
    name: "kladler",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: null, defaultMode: null },
    newWorktree: false,
  },
];

const shop = { organization: "contoso", projectId: "p1", project: "shop" };
export const teams: TeamChoices["teams"] = [
  { ...shop, id: "t1", name: "Payments", yours: { sprint: "Sprint 51", people: 6 } },
  { ...shop, id: "t2", name: "Checkout", yours: { sprint: "Sprint 51", people: 5 } },
  { ...shop, id: "t3", name: "Platform", yours: { sprint: null, people: 4 } },
];

export const effort: DefaultEffort = { model: "Opus 5.6", level: "high", levels: ["low", "medium", "high", "xhigh"] };
export const claudeAccount: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@example.com", organization: null, subscriptionType: "max" },
};
/** What the example signs in to GitHub as: "Synced 1m ago" when it is opened. */
export const gitHubState = (): GitHubState => ({
  state: "on",
  read: {
    account: { id: 7, login: "sam-lind", name: "Sam Lind" },
    at: new Date(Date.now() - 65_000).toISOString(),
    pulls: { "501": 3, "503": 0, "504": 2 },
    open: [],
    issues: gitHubIssues(Date.now()),
    missing: [],
    missingIssues: [],
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  },
  error: null,
});
const HOUR = 60 * 60_000;
const pushedTo = (id: number, name: string, hours: number) => ({
  id: String(id),
  name,
  pushed: new Date(Date.now() - hours * HOUR).toISOString(),
});
export const gitHubRepositories = (): Repositories => ({
  repositories: [
    pushedTo(501, "example-labs/atlas", 1),
    pushedTo(502, "example-labs/map-tiles", 2),
    pushedTo(503, "example-labs/map-styles", 3 * 24),
    pushedTo(504, "example-labs/tidy-cli", 5 * 24),
    pushedTo(505, "sam-lind/roadmap", 160 * 24),
    pushedTo(506, "sam-lind/old-map-demo", 800 * 24),
  ],
  hidden: false,
});
export const devOpsAccount: DevOpsState = {
  state: "signed-in",
  via: "token",
  account: { id: "u-sam", name: "Sam Lind", email: "", organizations: ["contoso"] },
  sync: null,
  stops: false,
  rights: null,
};
