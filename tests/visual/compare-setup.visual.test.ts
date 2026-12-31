import type { Repositories } from "@moonvane/github/protocol";
import type { ClaudeAccountState } from "../../src/main/settings/claude-token.js";
import type { SetupTools } from "../../src/main/setup/tools.js";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { settings } from "../../src/renderer/example/settings-data.js";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";

/** The guided start on a new computer beside its boards, part of `npm run compare`. */
builtWindow(4513);

const EMPTY: BridgeData = { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
const FOUND: SetupTools = { claude: "/Users/sam/.local/bin/claude", gh: "/opt/homebrew/bin/gh", az: "az" };
const NONE: SetupTools = { claude: null, gh: null, az: null };
const CLAUDE: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@harbor.example", organization: null, subscriptionType: "max" },
};

type Now = Partial<NonNullable<BridgeData["setup"]>> & { gitHub?: NonNullable<BridgeData["gitHub"]> };
const TRACKED = { "501": "harbor/map-tiles", "502": "harbor/web", "503": "sam-l/roadmap" };
const repo = (id: string, name: string, hours: number) => ({
  ...{ id, name },
  pushed: new Date(Date.now() - hours * 3_600_000).toISOString(),
});
const REPOSITORIES: Repositories = {
  repositories: [
    repo("501", "harbor/map-tiles", 2),
    repo("502", "harbor/web", 72),
    repo("503", "sam-l/roadmap", 24 * 9),
    repo("504", "sam-l/old-map", 24 * 800),
  ],
  hidden: false,
};
const setUp = ({ gitHub, ...now }: Now = {}): BridgeData => ({
  ...EMPTY,
  settings: { ...settings, team: null, trackedRepositories: gitHub === readGitHub ? TRACKED : {} },
  setup: {
    tools: FOUND,
    claude: { state: "signed-out" },
    devOps: { state: "signed-out" },
    repositories: REPOSITORIES,
    ...now,
  },
  ...(gitHub ? { gitHub } : {}),
});

const readGitHub: Now["gitHub"] = {
  state: "on",
  read: {
    account: { id: 7, login: "sam-l", name: "Sam Lind" },
    at: "2026-12-29T08:40:00Z",
    pulls: { "501": 1, "502": 3, "503": 0 },
    ...{ open: [], issues: [], missing: [], missingIssues: [] },
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  },
  error: null,
};

/** Presses these buttons in turn, then waits for the heading. */
const through =
  (heading: string, ...buttons: string[]): Board["open"] =>
  async (p) => {
    for (const name of buttons) await p.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await p.getByRole("heading", { name: heading }).waitFor();
  };

const board = (name: string, data: BridgeData, open: Board["open"]): Board => ({ board: name, keys: [], open, data });

writesBesideBoards([
  board("GS-welcome", setUp(), through("Welcome to MoonVane")),
  board("GS-claude", setUp(), through("Sign in to Claude", "Set up MoonVane")),
  board("GS-claude-missing", setUp({ tools: NONE }), through("Sign in to Claude", "Set up MoonVane")),
  board(
    "GS-claude-failed",
    setUp({ claude: { state: "error", via: "keychain", error: "Claude says the token has expired." } }),
    through("Sign in to Claude", "Set up MoonVane"),
  ),
  board("GS-github", setUp({ claude: CLAUDE }), through("Connect GitHub", "Set up MoonVane")),
  board(
    "GS-github-missing",
    setUp({ claude: CLAUDE, tools: { ...FOUND, gh: null } }),
    through("Connect GitHub", "Set up MoonVane"),
  ),
  board(
    "GS-github-failed",
    setUp({
      claude: CLAUDE,
      gitHub: { state: "on", read: null, error: "The GitHub CLI isn't signed in. Run gh auth login in a terminal." },
    }),
    through("Connect GitHub", "Set up MoonVane"),
  ),
  board(
    "GS-github-tracked",
    setUp({ claude: CLAUDE, gitHub: readGitHub }),
    through("Connect GitHub", "Set up MoonVane", "Back"),
  ),
  board("GS-azure", setUp({ claude: CLAUDE, gitHub: readGitHub }), through("Connect Azure DevOps", "Set up MoonVane")),
  board(
    "GS-azure-no-cli",
    setUp({ claude: CLAUDE, gitHub: readGitHub, tools: { ...FOUND, az: null } }),
    through("Connect Azure DevOps", "Set up MoonVane"),
  ),
  board(
    "GS-end",
    setUp({ claude: CLAUDE, gitHub: readGitHub }),
    through("You're ready", "Set up MoonVane", "Skip Azure DevOps"),
  ),
]);
