// MoonVane: an Electron window around native AG-UI + DSL sessions. The main process runs each session's host in a
// utilityProcess in a project folder (src/main/sessions/sessions.ts), serves the renderer itself, and follows each session's cards
// and surfaces over its process's port so that they reach the user as notifications while the window is hidden.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, release, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  AzureDevOps,
  beforeOf,
  criteriaToCheck,
  editOf,
  linkAskOf,
  linkedPullOf,
  moreOf,
  moveOf,
  newTasksOf,
  pictureOf,
  replyToOf,
  searchOf,
  setAsideOf,
  signInFile,
  workItemKeyOf,
} from "@moonvane/azure-devops";
import type { Builds, InboxPull, NamedRepo, NewComment } from "@moonvane/azure-devops/protocol";
import { PROJECTS_ROOT } from "@moonvane/core/cwd";
import { claudeSources } from "@moonvane/core/default-model";
import { buildSdkEnv, checkClaudeAccount, claudePath, countConnectors, ownLogin } from "@moonvane/core/env";
import { startFingerprint } from "@moonvane/core/folder-settings";
import { historyMessages, lastCalls, listHistory, recentFolders, sessionTitle } from "@moonvane/core/history";
import { askHost, type Host, type HostProcess, STOP } from "@moonvane/core/host-ask";
import {
  type Doing,
  type FollowMsg,
  type HostMsg,
  isOtherAppCall,
  type ProviderId,
  type SignIn,
  type WriteMsg,
} from "@moonvane/core/protocol";
import { cliToken, GitHub } from "@moonvane/github";
import { isIssue } from "@moonvane/github/protocol";
import { upToOf } from "@moonvane/pulls";
import type { PullSession } from "@moonvane/pulls/code-reads";
import { hostOfKey, numberOf, numberOfKey } from "@moonvane/pulls/protocol";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  MessageChannelMain,
  Notification,
  nativeImage,
  nativeTheme,
  type OpenDialogOptions,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
  WebContentsView,
} from "electron";
import { waitingBuilds } from "../shared/cards.js";
import { Entries } from "../shared/entries.js";
import { EXAMPLE_SCHEME } from "../shared/example.js";
import { waitsOnGitHub } from "../shared/github-waits.js";
import type { LandingHost } from "../shared/landing.js";
import { costs } from "../shared/limits.js";
import { placeOfPull } from "../shared/place.js";
import type { ScheduleAsk } from "../shared/schedule.js";
import { givenName, nameOf } from "../shared/session-name.js";
import { codeLookOf } from "../shared/settings.js";
import { SERVER_VIEW } from "../shared/terminal.js";
import { onScreenWith } from "../shared/workspaces.js";
import { dirFromArgv } from "./app/cli-launch.js";
import { diagnostics, type Versions } from "./app/diagnostics.js";
import { DrawingGuard, type RunningDrawing } from "./app/drawing-guard.js";
import { ErrorBannerQueue } from "./app/error-banner.js";
import { type LineLog, openLineLog, openLog, shownWith, withErrorId } from "./app/log.js";
import { HostRegistry, QuitSequence } from "./app/quit.js";
import { QuitAsk, READS_MS } from "./app/quit-ask.js";
import {
  allowsPermission,
  appLogsDir,
  DRAWING_SCHEME,
  devOpsSyncPath,
  gitHubSyncPath,
  hasUserDataDirSwitch,
  isDrawing,
  KnownFolders,
  moveKladlerProfile,
  NO_NETWORK,
  PAGE_URL,
  pinnedUserDataDir,
  readOnlyHost,
  sessionArgs,
  sessionHost,
  staysInWindow,
} from "./app/shell.js";
import { AppPages, PANE_PARTITION } from "./app-pane/app-pages.js";
import { AppServers } from "./app-pane/app-servers.js";
import { ClaudesApp } from "./app-pane/claudes-app.js";
import { PROXY_HOST } from "./app-pane/pane-proxy.js";
import { serveApp } from "./app-pane/serve-app.js";
import { shellPath } from "./app-pane/shell-path.js";
import { readAzurePull } from "./cloud/cloud-azure.js";
import { draftPull } from "./cloud/cloud-pull-draft.js";
import { openAzurePull } from "./cloud/cloud-pull-open.js";
import { CloudSessions } from "./cloud/cloud-sessions.js";
import { CloudWatch, originBranches, readOrigin } from "./cloud/cloud-watch.js";
import { briefIn, Coordinators } from "./coordinator/coordinator.js";
import { Landings } from "./coordinator/landing.js";
import { landingPulls } from "./coordinator/landing-pulls.js";
import { CoordinatorLimits } from "./coordinator/limits.js";
import { Notes } from "./coordinator/notes.js";
import { Pictures } from "./coordinator/pictures.js";
import { Wakes } from "./coordinator/wakes.js";
import { Words } from "./coordinator/words.js";
import { Worktrees, worktreeOf, worktreeRepository } from "./coordinator/worktrees.js";
import { branchOfSession, buildsWithSessions } from "./devops/build-items.js";
import { redact } from "./feedback/feedback.js";
import { FEEDBACK_REPO } from "./feedback/feedback-issue.js";
import { IssueWrites } from "./github/issue-writes.js";
import { bothItems, pageOf, withinOf } from "./github/issues.js";
import { serveGitHub } from "./github/serve-github.js";
import { Alerts, dockIconFile, inQuietHours, type TrayEntry } from "./needs-you/alerts.js";
import { NeedsYou } from "./needs-you/needs-you.js";
import { AppControl } from "./other-apps/app-control.js";
import { ClaudesOtherApps } from "./other-apps/claudes-other-apps.js";
import { AppGuard } from "./other-apps/guard.js";
import { LinuxApps } from "./other-apps/linux-apps.js";
import { InstalledApps } from "./other-apps/linux-installed.js";
import { OtherApps } from "./other-apps/other-apps.js";
import { shareWindow } from "./other-apps/shared-window.js";
import { portalKey, systemKey } from "./other-apps/stop-key.js";
import { pagesOf } from "./performance/electron-processes.js";
import { UsageGuard, warningSummary } from "./performance/guard.js";
import { Performance } from "./performance/performance.js";
import { processTable } from "./performance/process-table.js";
import { PerformanceRecord } from "./performance/record.js";
import { Recorder } from "./performance/recorder.js";
import { MOONVANE, servePerformance } from "./performance/serve-performance.js";
import { MainWatch, slowMomentOf } from "./performance/slow-moments.js";
import { SUMMARY_MS, summary } from "./performance/summary.js";
import { KeepAwake } from "./phone/keep-awake.js";
import { PhoneFollows } from "./phone/phone-follows.js";
import { PHONE_PORT, PhoneLink } from "./phone/phone-link.js";
import { cardIdOf, linkOf, phoneShownOf, sessionOf, takesMessages } from "./phone/phone-list.js";
import { PhoneMessages } from "./phone/phone-messages.js";
import { PhonePushes } from "./phone/phone-pushes.js";
import { NOT_RUNNING, phoneSends } from "./phone/phone-sends.js";
import { Phones } from "./phone/phones.js";
import { servePhone } from "./phone/serve-phone.js";
import { Tailscale } from "./phone/tailscale.js";
import { PlanDrafts } from "./plans/drafts.js";
import { Plans } from "./plans/plans.js";
import { SavedPlans } from "./plans/saved-plans.js";
import { bothHosts } from "./pulls/both-hosts.js";
import { PullFindings } from "./pulls/findings.js";
import { Follows, followAnswerOf, sessionBranch } from "./pulls/follows.js";
import { LastSkills } from "./pulls/last-skills.js";
import {
  serveClaudeAccount,
  serveDevOps,
  serveErrors,
  serveFeedback,
  serveNeedsYou,
  servePulls,
  serveSettings,
  serveSprint,
  serveUsage,
  syncedPulls,
  yourPulls as yourPullsOf,
} from "./pulls/main-pulls.js";
import { servePipelines } from "./pulls/pipelines.js";
import { pullChecks } from "./pulls/pull-checks.js";
import { hasSkill, SkillReviews } from "./pulls/review-skills.js";
import { foundTwice } from "./pulls/same-problem.js";
import { SessionMerges } from "./pulls/session-merges.js";
import { LOOK_EVERY_MS, Scheduler } from "./schedule/schedules.js";
import { serveSchedules } from "./schedule/serve-schedules.js";
import { trustAskOf, trustedIn } from "./schedule/trust.js";
import { bringHome } from "./server/bring-home.js";
import { serveOwnServer } from "./server/serve-own-server.js";
import { ServerSessions } from "./server/server-sessions.js";
import { askSpendFile, countingAsks } from "./sessions/ask-spend.js";
import { checkedIn, DoneChecks } from "./sessions/done-checks.js";
import { EarlyStarts } from "./sessions/early-start.js";
import { FolderEditors } from "./sessions/editors.js";
import { Forecasts } from "./sessions/forecast.js";
import { hostArgs } from "./sessions/host-command.js";
import { sessionChannel, startSessionHost } from "./sessions/host-process.js";
import { LandsOnFile } from "./sessions/lands-on.js";
import { LeftHosts } from "./sessions/left-hosts.js";
import { LeftRunning } from "./sessions/left-running.js";
import { Looked } from "./sessions/looked.js";
import { serveSessions } from "./sessions/main-sessions.js";
import { Moves } from "./sessions/moves.js";
import { folderOnGitHub } from "./sessions/repository.js";
import { hasStart, Reviews } from "./sessions/review.js";
import { ReviewPoints } from "./sessions/review-points.js";
import { SessionNames } from "./sessions/session-names.js";
import { KILL_MS, type LeftHost, SessionPool, type SpawnedWith } from "./sessions/session-pool.js";
import { type ReviewPull, type SessionStart, Sessions } from "./sessions/sessions.js";
import { spendFile } from "./sessions/spend.js";
import { WaitingMessages } from "./sessions/waiting-messages.js";
import { folderReads, WorkLeft, workLeftIn } from "./sessions/work-left.js";
import { allowedIn } from "./settings/allowed-in.js";
import { Always } from "./settings/always.js";
import { AntigravityServers } from "./settings/antigravity-servers.js";
import { ClaudePlugins } from "./settings/claude-plugins.js";
import { ClaudeServers } from "./settings/claude-servers.js";
import { ClaudeAccountStore, claudeTokenFile } from "./settings/claude-token.js";
import { installOf, keptModels } from "./settings/kept-models.js";
import { MainSettings } from "./settings/main-settings.js";
import { providersStatus } from "./settings/provider-status.js";
import { runClaude } from "./settings/run-claude.js";
import { byKeychain } from "./settings/sealed-file.js";
import { serveServers } from "./settings/serve-servers.js";
import { TourMarksFile } from "./settings/tour-marks.js";
import { FirstRun } from "./setup/first-run.js";
import { findTools, openSignIn } from "./setup/tools.js";
import { sourceIn } from "./templates/serve-template-drafts.js";
import { serveTemplates } from "./templates/serve-templates.js";
import { draftArgs, yourSource } from "./templates/template-drafts.js";
import { TemplateUses } from "./templates/template-uses.js";
import { templateArgs } from "./templates/templates.js";
import { serveTerminal } from "./terminal/serve-terminal.js";
import { shellEnv } from "./terminal/shell-env.js";
import { Terminals } from "./terminal/terminals.js";
import { builtFrom, NewerBuilds } from "./updates/newer-build.js";
import {
  createOpenFileQueue,
  DOCK_RECENT_FOLDERS,
  type DockMenuItem,
  dockFolders,
  dockMenuFor,
  folderFromSecondInstance,
} from "./windows/dock.js";
import { launchBanner } from "./windows/launch-failures.js";
import { writeLauncher, writeStopKeyEntry } from "./windows/linux-launcher.js";
import { MainWindows } from "./windows/main-windows.js";
import { whenSeen } from "./windows/when-seen.js";
import { WorkspaceStore } from "./windows/workspace-store.js";

/** This repository: main.js runs from dist/main/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sessionHostPath = () => sessionHost(root, app.isPackaged ? process.resourcesPath : null);

/** 1 MB a file, two old files kept: enough for a few days of the main process. */
const LOG_BYTES = 1_000_000;
// Pin the profile and log folders (MoonVane on macOS, moonvane on Linux) unless an explicit --user-data-dir isolates
// the launch, after moving Klådler's old folders to those names once (decision 0038).
const explicitProfile = hasUserDataDirSwitch(process.argv, app.commandLine.hasSwitch("user-data-dir"));
let profileMoves: { from: string; to: string }[] = [];
try {
  profileMoves = moveKladlerProfile(process.platform, app.getPath("appData"), app.getPath("home"), explicitProfile);
} catch (err) {
  dialog.showErrorBox(
    "Couldn't move your Klådler profile",
    `${err instanceof Error ? err.message : String(err)}\n\nMove the folder by hand, or quit what holds it open, and start again.`,
  );
  // Synchronous on purpose: going on would create an empty profile, and the next launch would no longer move the old.
  process.exit(1);
}
// The app pane's session reaches main's own proxy by its name (plan LD3); nothing else resolves.
app.commandLine.appendSwitch("host-resolver-rules", `MAP ${PROXY_HOST} 127.0.0.1 , ${NO_NETWORK.hostRules}`);
app.on("web-contents-created", (_e, contents) => contents.setWebRTCIPHandlingPolicy(NO_NETWORK.webRtc));
const pinnedProfile = pinnedUserDataDir(process.platform, app.getPath("appData"), explicitProfile);
if (pinnedProfile) app.setPath("userData", pinnedProfile);
app.setAppLogsPath(
  appLogsDir(process.platform, app.getPath("home"), join(app.getPath("userData"), "logs"), explicitProfile),
);
const log = openLog(app.getPath("logs"), "main", LOG_BYTES);
log.info(`MoonVane ${app.getVersion()} started (${process.platform}, Electron ${process.versions.electron})`);
for (const { from, to } of profileMoves) log.info(`Moved ${from} to ${to}`);

/** Non-modal runtime error banners pushed to the main window (src/shared/ipc.ts's ErrorsBridge; written in src/preload/preload.cts too). */
const ERRORS_CHANGED = "errors:changed";
const EARLY_CHANGED = "session:early-changed";
const QUIT_CHANGED = "quit:changed";
const SETUP_CHECKS_CHANGED = "setup:checks-changed";
/** The sessions on a schedule, after each change (src/main/schedule/serve-schedules.ts answers the asks). */
const SCHEDULES_CHANGED = "schedules:changed";
const APP_CHANGED = "app:changed";
const APP_PAGE_CHANGED = "app:page-changed";
const OTHER_APP_CHANGED = "other-app:changed";
const OTHER_APP = "other-app:shown";
const OTHER_APP_CLOSE = "other-app:close";
const OTHER_APP_STOP = "other-app:stop";
const OTHER_APP_SHARE = "other-app:share";
const TERMINALS_CHANGED = "terminal:changed";
const TERMINAL_WROTE = "terminal:wrote";

const errorBanners = new ErrorBannerQueue((list) => {
  if (win && !win.isDestroyed()) win.webContents.send(ERRORS_CHANGED, list);
});

/**
 * Reports a runtime error in the main window's non-modal inline banner (buffering until the window mounts),
 * falling back to `dialog.showErrorBox` only before Electron is ready or on a fatal startup error when no window
 * can open. While quitting, non-fatal errors are only logged.
 */
function reportError(title: string, detail: string, options?: { fatal?: boolean }): void {
  if (options?.fatal || !app.isReady()) {
    dialog.showErrorBox(title, detail);
    return;
  }
  if (quitting) return;
  errorBanners.push(title, detail);
}

// An error nothing else caught still reaches the user, with an id they can find in the log.
/**
 * A catch for a promise nothing waits on: logs the error and shows it in an inline banner titled `title`, with its id.
 * While quitting it is only logged: closing a window aborts its load.
 */
const showFailure = (title: string, context: string) => shownWith(log, context, (text) => reportError(title, text));

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (err: unknown) => {
    const id = log.error(event, err);
    reportError("MoonVane hit an error", withErrorId(err instanceof Error ? err.message : String(err), id));
  });
}

// A page that died can't say so itself. "clean-exit" is a window that closed.
app.on("render-process-gone", (_e, contents, { reason, exitCode }) => {
  if (reason === "clean-exit") return;
  const id = log.error(`the page of ${contents.getURL()} ended`, `${reason} (${exitCode})`);
  if (contents === win?.webContents) windows.pageEnded(PAGE_URL, id);
});

/** Push channels main sends to the window and panel; invoke/on channels live in src/main/sessions/main-sessions.ts and src/main/pulls/main-pulls.ts. */
const SESSIONS_CHANGED = "sessions:changed";
const LIMITS_CHANGED = "coordinator:limits-changed";
const DECIDED_CHANGED = "coordinator:decided-changed";
const RULES_CHANGED = "coordinator:rules-changed";
const LANDING_CHANGED = "coordinator:landing-changed";
const NOTES_CHANGED = "coordinator:notes-changed";
/** What the Tour marks features by (src/shared/ipc.ts's TourBridge; written in src/preload/preload.cts too). */
const SETUP_WELCOME = "setup:welcome";
const SETUP_DONE = "setup:done";
const SETUP_TOOLS = "setup:tools";
const SETUP_SIGN_IN = "setup:sign-in";
const PROVIDERS_STATUS = "providers:status";
const TOUR_MARKS = "tour:marks";
const TOUR_CHANGED = "tour:marks-changed";
const TOUR_TRIED = "tour:tried";
const TOUR_CLOSED = "tour:closed";
const TOUR_FORGET = "tour:forget";
/** A newer build of MoonVane (src/shared/ipc.ts's NewerBuildBridge; written in src/preload/preload.cts too). */
const NEWER_BUILD = "newer-build:get";
const NEWER_BUILD_CHANGED = "newer-build:changed";
const NEWER_BUILD_NOT_THIS = "newer-build:not-this";
/** How often GitHub is asked. It answers 60 questions an hour without a sign-in, and a look has at most three. */
const NEWER_BUILD_EVERY_MS = 3_600_000;
const WORKSPACES_CHANGED = "workspaces:changed";
const GROUPS_CHANGED = "groups:changed";
const CLOUD_CHANGED = "cloud:changed";
const USAGE_WARNING_CHANGED = "usage:warning-changed";
const HANDOFF_AT_CHANGED = "handoff:at-changed";
const DRAWING_ENDED = "drawing:ended";
const DRAWING_ASK_FRAMES = "drawing:ask-frames";
const DRAWING_FRAMES = "drawing:frames";
const PERFORMANCE_SLOW = "performance:slow";
const WINDOW_DRAWN = "window:drawn";
const PERFORMANCE_HOUR_CHANGED = "performance:hour-changed";
const PERFORMANCE_WARNINGS_CHANGED = "performance:warnings-changed";
const PERFORMANCE_OPEN = "performance:open";
const TEMPLATES_CHANGED = "templates:changed";
const TEMPLATE_DRAFTS_CHANGED = "template-drafts:changed";
const SPINNER_CHANGED = "look:spinner-changed";
const CODE_LOOK_CHANGED = "look:code-changed";
const VIM_CHANGED = "keys:vim-changed";
const PLAN_CHANGED = "plan:changed";
const PHASE_DONE = "phase:done";
const PHASE_NEXT = "phase:next";
/** Send feedback (plan step 8): main shows the frozen window to the page, which sends back the report. */
const FEEDBACK_OPEN = "feedback:open";
const PULLS_CHANGED = "pulls:changed";
const PULLS_COMMENTS_CHANGED = "pulls:comments-changed";
const PULLS_FINDINGS_CHANGED = "pulls:findings-changed";
/** Your open work items (src/shared/ipc.ts's WorkBridge; written in src/preload/preload.cts too). */
const WORK_GET = "work:get";
const WORK_CHANGED = "work:changed";
const WORK_READ = "work:read";
const WORK_STAND_UP = "work:stand-up";

/** The discussions that concern you (src/shared/ipc.ts's DiscussionsBridge; written in src/preload/preload.cts too). */
const DISCUSSIONS_GET = "discussions:get";
const DISCUSSIONS_CHANGED = "discussions:changed";
const DISCUSSIONS_READ = "discussions:read";
const DISCUSSIONS_SET_ASIDE = "discussions:set-aside";

/** The failed builds on your branches (src/shared/ipc.ts's BuildsBridge; written in src/preload/preload.cts too). */
const BUILDS_GET = "builds:get";
const BUILDS_CHANGED = "builds:changed";

/** One work item's page (src/shared/ipc.ts's ItemsBridge; written in src/preload/preload.cts too). */
const ITEM_KNOWN = "item:known";
const ITEM_READ = "item:read";
const ITEM_CHECK = "item:check";
const ITEM_SPLIT = "item:split";
const ITEM_HISTORY = "item:history";
const ITEM_DRAFT = "item:draft";
const ITEM_SUM_UP = "item:sum-up";
const ITEM_TEAMMATES = "item:teammates";
const ITEM_PEOPLE = "item:people";
const ITEM_LINKABLES = "item:linkables";
const ITEM_ORGANIZATIONS = "item:organizations";
const ITEM_PICTURE = "item:picture";
const OUTBOX_GET = "outbox:get";
const OUTBOX_CHANGED = "outbox:changed";
const OUTBOX_DROP = "outbox:drop";
const OUTBOX_SEND = "outbox:send";
const ITEM_COMMENT = "item:comment";
const ITEM_STATES = "item:states";
const ITEM_SPRINTS = "item:sprints";
const ITEM_MOVE = "item:move";
const ITEM_CREATE_TASKS = "item:create-tasks";
const ITEM_EDIT = "item:edit";
const ITEM_LINK = "item:link";
const FOLLOWS_GET = "follows:get";
const FOLLOWS_CHANGED = "follows:changed";
const FOLLOWS_ANSWER = "follows:answer";

/** All items (src/shared/ipc.ts's SearchBridge; written in src/preload/preload.cts too). */
const SEARCH_FIND = "search:find";
const SEARCH_MORE = "search:more";
const SEARCH_ISSUES = "search:issues";
/** The Needs you queue's push channels (src/shared/ipc.ts's NeedsYouBridge; written in src/preload/preload.cts too). */
const NEEDS_YOU_QUEUE = "needs-you:queue";
const NEEDS_YOU_JUMP = "needs-you:jump";
const SIDE_BUTTON = "window:side-button";
const NEEDS_YOU_CHIME = "needs-you:chime";
const NEEDS_YOU_EARLIER = "needs-you:earlier";
/** How long quitting waits for the outbox's answers to reach their sessions before it stops them. */
const QUIT_FLUSH_MS = 3000;

// Before ready: the page's scheme acts like https (its own origin, fetch, module scripts, storage).
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  // A drawing with code (decision 0095): an origin of its own, so the page may frame it and it gets nothing of the page's.
  { scheme: DRAWING_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
  // The Tour's example (decision 1750): the same, for the app itself on made-up data.
  { scheme: EXAMPLE_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
]);

let win: BrowserWindow | null = null;
let quitting = false;

let listed = (): void => undefined;
/**
 * Resolves once the sessions that come back are listed. The window is made before that, and what it asks for waits
 * here: it would show no sessions, and one started then would be saved in place of those still to come back.
 */
const sessionsListed = new Promise<void>((resolve) => {
  listed = resolve;
});

/** How long the sessions wait for the window at most. */
const DRAWN_BY_MS = 5000;
let drawn = (): void => undefined;
/**
 * Resolves once the window shows what it opened on. Starting processes, such as git for the rows, keeps main from
 * answering the page, so what can wait does.
 */
const windowDrawn = new Promise<void>((resolve) => {
  drawn = resolve;
});

// Single-instance lock is scoped per userData dir, so isolated --user-data-dir / test launches still run in parallel.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

/** `--dir <path>` or MOONVANE_DIR. Everything after `--` goes to the session host. */
function projectDir(argv: string[]): string | null {
  return dirFromArgv(argv, process.env.MOONVANE_DIR);
}

/** Starts a session in `dir` from an OS entry point (Dock drop, Dock menu, or `moonvane .` second instance). */
function openFolderInSession(dir: string): void {
  knownFolders.hand([dir]);
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  const all = sessions;
  if (!all) return;
  sessionsListed
    .then(() => all.start(dir, null))
    .then(() => showWindow(), showFailure("MoonVane couldn't start a session", `starting a session in ${dir}`));
}

const openFiles = createOpenFileQueue(openFolderInSession);

app.on("open-file", (e, filePath) => {
  e.preventDefault();
  const dir = openFiles.receive(filePath);
  if (!dir) log.warn(`ignored dropped item: ${filePath}`);
});

app.on("second-instance", (_e, argv, workingDirectory) => {
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  const parsed = folderFromSecondInstance(argv, workingDirectory);
  if (!parsed) return;
  if ("error" in parsed) {
    reportError("MoonVane couldn't open the folder", parsed.error);
    return;
  }
  openFiles.receive(parsed.dir);
});

function dockMenuTemplate(items: readonly DockMenuItem[]): MenuItemConstructorOptions[] {
  return items.map((item): MenuItemConstructorOptions => {
    if ("submenu" in item) return { label: item.label, submenu: dockMenuTemplate(item.submenu) };
    if (item.action === "start") {
      return { label: item.label, enabled: item.enabled, click: () => openFolderInSession(item.folder) };
    }
    return { label: item.label, enabled: item.enabled };
  });
}

let dockMenuGen = 0;

/** Refreshes the macOS Dock menu ("New session in ▸") from active sessions and recent Claude Code folders. */
async function refreshDockMenu(): Promise<void> {
  if (process.platform !== "darwin" || !app.dock) return;
  const gen = ++dockMenuGen;
  // The first read of the history loads the Agent SDK, which keeps main from answering the page.
  await windowDrawn;
  if (gen !== dockMenuGen) return;
  try {
    const own = (await listHistory()).filter((s) => !hosts.isTeammates(s.cwd));
    const recent = recentFolders(await worktrees.startedIn(own), existsSync, DOCK_RECENT_FOLDERS);
    if (gen !== dockMenuGen) return;
    knownFolders.hand(recent.map((f) => f.path));
    const folders = dockFolders(
      sessions?.list().flatMap((s) => (s.readOnly ? [] : (s.worktreeOf?.folder ?? s.cwd))) ?? [],
      recent,
      DOCK_RECENT_FOLDERS,
    );
    app.dock.setMenu(Menu.buildFromTemplate(dockMenuTemplate(dockMenuFor(folders))));
  } catch (err) {
    log.warn(`couldn't refresh the Dock menu: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The cloud sessions opened on claude.ai, whose rows take their state from GitHub (decision 1546). */
const cloudSessions = new CloudSessions({
  file: join(app.getPath("userData"), "cloud-sessions.json"),
  newId: () => `cloud-${randomUUID()}`,
  now: Date.now,
  onChange: (next) => {
    win?.webContents.send(CLOUD_CHANGED, next);
    entries.onCloud(next);
  },
});
/** Reads their branches on GitHub and Azure DevOps; a read that fails is on the row, in git's words. */
const cloudWatch = new CloudWatch({
  sessions: () => cloudSessions.list(),
  read: (session) => readOrigin(session, (its) => readAzurePull(devOps, its)),
  saw: (id, seen) => cloudSessions.saw(id, seen),
  failed: (id, err) => cloudSessions.failed(id, err),
});

/** In the profile, beside the logs' folder: the sessions open when MoonVane last ran and their workspaces (plan M2, M8). */
const workspaceStore = new WorkspaceStore({
  file: join(app.getPath("userData"), "open-sessions.json"),
  onChange: (next) => win?.webContents.send(WORKSPACES_CHANGED, next),
  onGroups: (next) => win?.webContents.send(GROUPS_CHANGED, next),
  onSaveError: (err) => {
    const id = log.error("saving the open sessions", err);
    reportError(
      "MoonVane can't remember its sessions",
      withErrorId(`They won't come back on the next launch. ${err instanceof Error ? err.message : String(err)}`, id),
    );
  },
  onError: (what, err) => log.error(what, err),
  phasesBefore: (session) => plans.phasesBefore(session),
});
/** What sessions spent each day, for the usage popover. */
const spend = spendFile(join(app.getPath("userData"), "spend.json"));
/** What MoonVane's own asks of Claude cost each day, by kind. */
const askSpend = askSpendFile(join(app.getPath("userData"), "ask-spend.json"));
/** What the window lists: the sessions here, and those on your own server. */
const shownSessions = () => [...(sessions?.list() ?? []), ...server.list()];
/** Session display details for Needs you's Earlier history and the Status ring tray. */
function sessionMeta(id: string): { sessionName: string; cwd: string; place?: string; claudeSession: string | null } {
  const info = shownSessions().find((s) => s.id === id);
  const cwd = info?.cwd ?? "";
  const pull = info && (info.pull ?? info.own) ? hosts.reviewedIn(cwd)?.pull : null;
  const place = pull ? placeOfPull(pull) : info?.place;
  return {
    sessionName: plans.planTitleFor(id) ?? (info ? nameOf(info) : `Session ${id}`),
    cwd,
    ...(place && { place: place.id }),
    // That of one on your server is on the server, where History here can't open it.
    claudeSession: sessions && info && !info.server ? sessions.claudeSession(id) : null,
  };
}
/** Plan runs, phase checks and handoffs (plan M4, decision 0017): one deep module owning plans.json, watchers and handoffs. */
const plans = new Plans({
  file: join(app.getPath("userData"), "plans.json"),
  sessions: () => sessions,
  ask: (request, parse) => askHost(planHostOf("Claude's handoff"), request, parse),
  pickPlan: pickPlanFile,
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  yourPulls: () => yourPulls(),
  phaseEnd: () => settingsStore.current.phaseEnd,
  onPlanChanged: (id, view) => {
    win?.webContents.send(PLAN_CHANGED, id, view);
    entries.refreshPlans();
    alerts.refreshTray();
  },
  onPhaseLinked: (id, before) => {
    workspaceStore.takeOver(before, id);
    wakes.phaseStarted(id);
  },
  onPlanTrusted: (id) => {
    if (sessions) sendTrusted(sessions, id);
  },
  onNeedsChanged: (needs, quiet) => {
    entries.onPlans(needs, quiet);
    wakes.plansWait(needs, quiet);
  },
  onPhaseDone: (id, done) => win?.webContents.send(PHASE_DONE, id, done),
  onPhaseNext: (step) => win?.webContents.send(PHASE_NEXT, step),
  onRunError: (err) => {
    const id = log.error("following a plan run", err);
    reportError("MoonVane lost track of a plan run", withErrorId(err instanceof Error ? err.message : String(err), id));
  },
  log,
});
/** The plans written in the New plan sheet (plan PN2, decision 0069). */
const savedPlans = new SavedPlans({
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  phaseEnd: () => settingsStore.current.phaseEnd,
  hasRun: (file) => plans.hasRun(file),
});

/** Plans Claude drafts from a goal, before they are files. */
const drafts = new PlanDrafts({
  ask: (request, parse, signal) => askHost(planHostOf("Claude's plan"), request, parse, signal),
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  log,
});

function vcPassThrough(argv: string[]): string[] {
  const i = argv.indexOf("--");
  return i >= 0 ? argv.slice(i + 1) : [];
}

/** Each session's log, kept across its restarts, so one writer ever rotates its file. */
const sessionLogs = new Map<string, LineLog>();
/** How long quitting waits for the sessions' last lines to reach their logs. */
const LOG_FLUSH_MS = 1000;

/** Session `id`'s own log file (plan 7b), written off the main thread: a session can print many lines a second. */
function sessionLogOf(id: string): LineLog {
  const known = sessionLogs.get(id);
  if (known !== undefined) return known;
  let failedOnce = false;
  const made = openLineLog(app.getPath("logs"), `session-${id}`, LOG_BYTES, (err) => {
    const errorId = log.error(`writing session ${id}'s log`, err);
    // Once per session: a full disk fails every batch the same way.
    if (failedOnce) return;
    failedOnce = true;
    reportError(
      "MoonVane can't write a session's log",
      withErrorId(err instanceof Error ? err.message : String(err), errorId),
    );
  });
  sessionLogs.set(id, made);
  return made;
}

/** Flushes any final queued lines of a removed session's log, then drops its map entry so archived sessions don't leak. */
function dropSessionLog(id: string): void {
  const entry = sessionLogs.get(id);
  if (!entry) return;
  const remove = () => {
    if (sessionLogs.get(id) === entry) sessionLogs.delete(id);
  };
  void entry.flushed().then(remove, remove);
}

/** The folders the page may name: those main handed it, and its sessions' own. */
const knownFolders = new KnownFolders(() => sessions?.list() ?? []);

/** Answers a session whose open surface shows its branch's pull request checks, from the last sync of the inbox. */
async function answerPullChecks(all: Sessions, id: string, ask: number): Promise<void> {
  const cwd = all.list().find((s) => s.id === id)?.cwd;
  if (cwd === undefined) return;
  const value = await pullChecks(cwd, devOps.state()).catch((err: unknown) => ({
    error: err instanceof Error ? err.message : String(err),
  }));
  all.send(id, { type: "feed", ask, value });
}

/**
 * Each session runs its session host in a utilityProcess (plan 0d1, step 2a) on Electron's own Node, so a Finder
 * launch needs no Node on PATH, and Electron reaps it when the app quits.
 */
/** What the Dock icon and closing the window need to know of a session: whether it works. */
function tellAlerts(id: string, msg: HostMsg): void {
  if (msg.type === "turn" || msg.type === "idle") alerts.onTurn(id, msg.type === "turn", wakes.onWake(id));
  if (msg.type === "failed") alerts.onFailed(id);
  if (msg.type === "background") alerts.onBackground(id, msg.tasks);
  if (msg.type === "queued") {
    alerts.onQueued(id, msg.count);
    phoneLink.listChanged();
  }
  keepAwake.look();
  // Claude reads what a task came to in a turn of its own.
  const settleMs = msg.type === "background" && msg.tasks.length === 0 ? READS_MS : undefined;
  quitAsk.look(settleMs);
  moves.look(id, settleMs);
}

/**
 * Whether `msg` comes when the branch of the session's folder can be another: around its turns, and as one starts
 * beside another session's, also while no window is in front.
 */
const canSwitch = (all: Sessions, msg: HostMsg): boolean =>
  msg.type === "ready" || msg.type === "idle" || (msg.type === "turn" && all.workSideBySide());

/** Sends globally remembered folders and any folders trusted for session `to`'s current plan run (PL7). */
function sendTrusted(all: Sessions, to: string): void {
  const planFolders = plans.trustedFoldersFor(to);
  all.send(to, {
    type: "trusted",
    folders: settingsStore.current.trustedFolders,
    ...(Object.keys(planFolders).length > 0 ? { planFolders } : {}),
  });
}

function handleTrustMsg(all: Sessions, id: string, msg: Extract<HostMsg, { type: "trust" }>): void {
  if (msg.remember === false) {
    const sessionsOfPlan = plans.trustFolder(id, msg.cwd, msg.fingerprint, all.trustPlaces(id));
    for (const other of sessionsOfPlan) sendTrusted(all, other);
    return;
  }
  settingsStore.rememberTrust(msg.cwd, msg.fingerprint, () => {
    for (const other of all.list()) sendTrusted(all, other.id);
    // Re-read project template shelves immediately once a folder's trust is remembered.
    win?.webContents.send(TEMPLATES_CHANGED);
  });
}

/** Sends session `to` what you allowed for good where it works. */
function sendAlways(all: Sessions, to: string): void {
  const session = all.list().find((s) => s.id === to);
  if (session) all.send(to, always.msgFor(allowedIn(session.cwd, session.own)));
}

/** As `sendAlways`, for session `to` on your own server. */
function sendAlwaysThere(to: string): void {
  const place = server.placeOf(to);
  if (place !== null) server.send(to, always.msgFor({ place, inFolder: false }));
}

/**
 * The sessions on your own server (plan SV6). Main keeps them apart from those here: what it does in a session's folder,
 * or to its process, would act on this computer.
 */
const server = new ServerSessions({
  changed() {
    win?.webContents.send("own-server:changed", server.state);
    tellSessions();
    workspaceStore.syncElsewhere(server.list());
  },
  message(id, msg) {
    needsYou.onHostMessage(id, msg);
    if (msg.type !== "always") return;
    const place = server.placeOf(id);
    if (place !== null) void always.add(place, msg.kinds);
    else log.warn(`what ${id} always allows isn't kept: the server hasn't said where it works`);
  },
  ready(id) {
    sendAlwaysThere(id);
    server.send(id, { type: "code-drawings", on: settingsStore.current.codeDrawings });
  },
  gone(id, cut) {
    if (cut) needsYou.onSessionAway(id);
    else needsYou.onSessionEnded(id);
  },
  log: (text) => log.info(text),
});

function tellSessions(): void {
  const list = shownSessions();
  win?.webContents.send(SESSIONS_CHANGED, list);
  panel?.webContents.send(SESSIONS_CHANGED, list);
}

/** A message from a session's active host about the session itself: turns, trust, spend, phase_done and title. */
function fromHost(all: Sessions, id: string, msg: HostMsg): void {
  followReviews(all, id, msg);
  forwardPlanHostMsg(all, id, msg);
  tellAlerts(id, msg);
  // Another session's card may ask about the same settings, such as in a worktree or later phase of this plan.
  if (msg.type === "trust") handleTrustMsg(all, id, msg);
  if (msg.type === "always") {
    const session = all.list().find((s) => s.id === id);
    if (session) void always.add(allowedIn(session.cwd, session.own).place, msg.kinds);
  }
  // It may have been starting as you trusted one, with the folders from before, or as you changed a setting.
  if (msg.type === "ready") {
    sendTrusted(all, id);
    sendAlways(all, id);
    all.send(id, { type: "code-drawings", on: settingsStore.current.codeDrawings });
  }
  if (msg.type === "feed") void answerPullChecks(all, id, msg.ask);
  // The popover reads the same file, so a failure here shows there.
  if (msg.type === "spent") {
    spend.add(msg.usd, Date.now()).catch((err: unknown) => log.error("adding spend", err));
    const by = costs(all.list(), id);
    if (by) limits.spent(all.linkOf(by.id), msg.usd);
  }
  if (msg.type === "rate-limits") {
    const session = all.list().find((s) => s.id === id);
    if (session) limits.heard(msg.rateLimits, session.startedAt);
  }
  if (msg.type === "session" && msg.id !== null) void needsYou.sessionLearned(id, msg.id);
  sessionNames.heard(id, msg);
}

function forwardPlanHostMsg(all: Sessions, id: string, msg: HostMsg): void {
  switch (msg.type) {
    case "ready":
      plans.onHostReady(id);
      return;
    case "turn":
      plans.turnStarted(id, all.repeating);
      return;
    case "failed":
      plans.turnFailed(id, msg.error);
      return;
    case "interrupted":
      plans.turnInterrupted(id);
      return;
    case "sent":
      plans.messageSent(id, msg.text);
      return;
    case "queued":
      plans.queued(id, msg.count);
      return;
    case "phase-done":
      handlePhaseDone(all, id, msg.ask);
      return;
    default:
      return;
  }
}

function handlePhaseDone(all: Sessions, id: string, ask: number | undefined): void {
  void plans
    .calledDone(id)
    .then((outcome) => {
      if (ask === undefined) return;
      all.send(
        id,
        outcome.ok
          ? { type: "phase-done-reply", ask, ok: true }
          : {
              type: "phase-done-reply",
              ask,
              ok: false,
              phase: outcome.phase,
              name: outcome.name,
              file: outcome.file,
              open: outcome.open,
            },
      );
    })
    .catch((err: unknown) => {
      log.error(`checking phase_done for session ${id}`, err);
      if (ask !== undefined) all.send(id, { type: "phase-done-reply", ask, ok: true });
    });
}

function sessionsFor(host: string, extra: string[]) {
  sessionPool ??= new SessionPool({
    fork: () => {
      if (!existsSync(host)) {
        throw new Error(`Session host is not built: ${host} is missing. Run npm run core:build.`);
      }
      const child = startSessionHost(linuxExecPath, (socket) =>
        hostArgs(socket, app.isPackaged ? null : app.getAppPath()),
      );
      // It ends by itself once MoonVane is gone, unless it is stuck.
      if (child.pid !== undefined) leftRunning.started(child.pid);
      return child;
    },
    makeChannel: sessionChannel,
    othersWait: windowDrawn,
    onPoolLog: (stream, chunk) => {
      const text = chunk.toString();
      if (stream === "stderr") {
        process.stderr.write(text);
        if (text.trim()) log.warn(`session pool: ${text.trimEnd()}`);
      } else {
        process.stdout.write(text);
      }
    },
    onKilled: (id, pid, also) => {
      const started = Array.isArray(also)
        ? also.length > 0
          ? `, and the processes it started (${also.join(", ")})`
          : ""
        : `; couldn't end the processes it started, so its Claude Code may still be running: ${also.message}`;
      const said = `didn't exit within ${KILL_MS / 1000} s of stop, so MoonVane sent the pool SIGKILL (pid ${pid})${started}`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
    onHung: (id) => {
      const said = `didn't exit within ${KILL_MS / 1000} s of stop while sibling sessions are running, so MoonVane detached it without killing the shared pool`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
  });
  const pool = sessionPool;
  const spawnedWith = (cwd: string, start: SessionStart, id: string): SpawnedWith => {
    const planTrusted = plans.trustedFoldersForSpawn(id, start.handoffFile);
    return [
      cwd,
      [
        ...sessionArgs(extra, start, worktreeRepository(worktreesDir(), cwd), worktreeOf(worktreesDir(), cwd) !== null),
        ...(settingsStore.current.codeDrawings ? ["--code-drawings"] : []),
        ...draftArgs(templateDraftsDir(), start.makes),
        ...templateArgs(
          libraryDir(),
          settingsStore.current,
          templateUses.now(),
          cwd,
          worktreeRepository(worktreesDir(), cwd),
        ),
        ...(process.platform === "linux" || existsSync(APP_CONTROL) ? ["--other-apps"] : []),
      ],
      JSON.stringify(settingsStore.current.trustedFolders),
      signIn(),
      ...(Object.keys(planTrusted).length > 0 ? ([JSON.stringify(planTrusted)] as const) : ([] as const)),
    ];
  };
  const early = new EarlyStarts({
    fork: (cwd, start, id) => pool.spawn(id, ...spawnedWith(cwd, start, id)),
    keyOf: (cwd, start, id) =>
      JSON.stringify([
        spawnedWith(cwd, { ...start, mode: null, model: null }, id),
        // It read the settings and instructions as they were, and a folder made anew isn't the one it runs in.
        existsSync(cwd) && startFingerprint(cwd),
        statSync(cwd, { throwIfNoEntry: false })?.ino,
      ]),
    started: (pid) => leftRunning.started(pid),
    changed: (now) => win?.webContents.send(EARLY_CHANGED, now),
  });
  earlyStarts = early;
  const all: Sessions = new Sessions(
    (cwd, start, id) =>
      pool.goOn(all.linkOf(id), id) ?? early.take(cwd, start, id) ?? pool.spawn(id, ...spawnedWith(cwd, start, id)),
    {
      forked(id, child) {
        // Any lingering cards from a replaced run leave before the new host posts its list.
        needsYou.onSessionEnded(id);
        sessionNames.started(id);
        keepHosts(all);
        const sessionLog = sessionLogOf(id);
        log.info(`session ${id} started (pid ${child.pid}), logging to ${sessionLog.path}`);
        sessionLog.info(`started (pid ${child.pid})`);
        if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => sessionLog.info(l));
        if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => sessionLog.warn(l));
        child.stdout?.on("data", (d: Buffer) => process.stdout.write(d));
        child.stderr?.on("data", (d: Buffer) => process.stderr.write(d));
      },
      message(id, msg) {
        needsYou.onHostMessage(id, msg);
        fromHost(all, id, msg);
        heardMaking(id, msg);
        if (msg.type === "coordinate")
          void coordinators.answer(id, msg.ask, msg.call, needsYou.proposalIn(id)).then(countDecided);
        if (msg.type === "app") {
          const { ask, call } = msg;
          void appAnswer(id, call).then((said) => all.send(id, { type: "app-answered", ask, ...said }));
        }
        if (msg.type === "app-stop") claudesApp.stop(id);
        if (msg.type === "started") {
          usage.startedIn(all.linkOf(id), msg.pid, msg.claude);
          leftRunning.started(msg.pid);
        }
        otherApps.heard(id, msg);
        if (msg.type === "card-closed") coordinators.drop(id, msg.id);
        coordinators.heard(id, msg);
        wakes.heard(id, msg);
        if (canSwitch(all, msg)) readRows();
        tellPhones(id, msg);
        if (msg.type === "idle") {
          plans.turnEnded(id);
          landings.turnEnded(id);
          doneChecks.turnEnded(id);
          looked.turnEnded(id);
          forecasts.turnEnded(id);
          void merges.turnEnded(id);
        }
      },
      badMessage(id, data) {
        log.warn(`ignored a message from the session in ${id}: ${JSON.stringify(data).slice(0, 200)}`);
      },
      exited(id, unexpected, moves) {
        otherApps.rest(id);
        keepHosts(all);
        plans.sessionExited(id, unexpected);
        needsYou.onSessionEnded(id);
        coordinators.drop(id);
        wakes.exited(id, moves);
        onDoing(id, null);
        readRows();
      },
      worktreeOf: (cwd) => worktreeOf(worktreesDir(), cwd),
      isGone: (cwd) => worktrees.isGone(cwd),
      mergeOf: (link) => merges.of(link),
      mergeCounted: (link) => merges.counted(link),
      lostFrom: ({ id, cwd }) =>
        worktrees.lostFrom(cwd, { checkout: sessions?.checkoutOf(id), folders: workedIn }).catch((err: unknown) => {
          log.error(`looking for the branch of ${cwd}, which is gone`, err);
          return null;
        }),
      async makeAgain(id, cwd, branch) {
        try {
          // Archived while it waited for its turn, it needs none.
          const wanted = () => sessions?.list().some((s) => s.id === id) === true;
          await worktrees.makeAgain(cwd, { checkout: sessions?.checkoutOf(id), folders: workedIn, branch, wanted });
        } catch (err) {
          log.error(`making ${cwd} again, which is gone`, err);
          throw err;
        }
      },
      async startPlan(id, cwd, { draft, commits, file: saved }) {
        const file = saved !== undefined && existsSync(saved) ? saved : await savedPlans.saveIn(cwd, draft);
        return { file, message: await plans.begin(id, file, cwd, commits) };
      },
      yourSource: (makes, cwd) =>
        yourSource(templateDraftsDir(), makes, (dsl, of) =>
          sourceIn(libraryDir(), settingsStore.current.trustedFolders, cwd, dsl, of),
        ),
      beforeBrief(id) {
        try {
          return coordinators.notesFor(id);
        } catch (err) {
          // Without them it still has its brief, and can start.
          showFailure("A session started without the coordinator's notes", `reading the notes for session ${id}`)(err);
          return null;
        }
      },
      pictureLost: (id, err) =>
        showFailure("A session started without a picture you sent", `reading a picture for session ${id}`)(err),
      changed(list) {
        const activeIds = new Set(list.map((s) => s.id));
        void windowDrawn.then(() => trackReviews(all.list()));
        reviews.prune(activeIds);
        sessionNames.prune(activeIds);
        for (const id of sessionLogs.keys()) if (!activeIds.has(id)) dropSessionLog(id);
        alerts.onSessionsChanged(list);
        scheduler?.followRuns();
        quitAsk.look();
        moves.look();
        entries.onSessions(list);
        coordinators.follow(list);
        looked.track(list);
        leaveApps(activeIds);
        otherApps.prune(activeIds);
        claudesOtherApps.prune(activeIds);
        editors.track();
        void windowDrawn.then(() => forecasts.track(all.list()));
        tellSessions();
        phoneLink.listChanged();
        keepAwake.look();
        workspaceStore.syncSessions(all);
        const claudeSessions = list.map((s) => ({ id: s.id, claude: all.claudeSession(s.id) }));
        // How one was checked depends on the plan it runs, which at a launch is found first.
        void plans.sync(claudeSessions).finally(() => {
          workspaceStore.plansFound();
          doneChecks.look();
        });
        void refreshDockMenu();
        // Last: when it finds something new, the list is sent again.
        countDecided();
      },
      pushFailed(info, err) {
        const number = info.pull ? numberOfKey(info.pull) : "a pull request";
        const id = log.error(`the push to ${number} under review in session ${info.id}`, err);
        reportError(
          `Couldn't bring a push into the review of ${number}`,
          withErrorId(err instanceof Error ? err.message : String(err), id),
        );
      },
      died(info) {
        const id = log.error(`session ${info.id} in ${info.cwd} stopped (${info.exitCode})`, info.error);
        reportError("A session stopped", withErrorId(info.error ?? "", id));
      },
      defaultProvider: () => settingsStore.current.defaultProvider,
    },
    hosts,
  );
  return { all, early };
}

let panel: BrowserWindow | null = null;
const sessionNames = new SessionNames({
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  read: async (id, claude) => {
    const cwd = sessions?.list().find((s) => s.id === id)?.cwd;
    return cwd ? sessionTitle(claude, cwd) : null;
  },
  note: (id, task) => sessions?.describe(id, task),
  failed: (id, err) => log.error(`reading what session ${id} is about`, err),
});

/** Names the Spark to macOS. Any UUID will do, but it must stay the same. */
const TRAY_ID = "6f0b8a52-3c1d-4e7a-9b64-2d5e8c7f1a90";

/** MoonVane's windows, page serving, context menus, link guards, tray, answer panel and app menu (src/main/windows/main-windows.ts). */
/** The window's drawings with code, each with what its process uses. */
function runningDrawings(): RunningDrawing[] {
  if (!win || win.isDestroyed()) return [];
  const page = win.webContents.mainFrame;
  const used = new Map(app.getAppMetrics().map((metric) => [metric.pid, metric]));
  return page.framesInSubtree.flatMap((frame) => {
    if (frame.isDestroyed() || !isDrawing(frame.url) || frame.osProcessId === page.osProcessId) return [];
    const { pid, cpu, memory } = used.get(frame.osProcessId) ?? {};
    if (!pid || !cpu || !memory) return [];
    const { host } = new URL(frame.url);
    return [{ host, pid, cpuSeconds: cpu.cumulativeCPUUsage ?? 0, megabytes: memory.workingSetSize / 1024 }];
  });
}

const drawingGuard = new DrawingGuard({
  running: runningDrawings,
  end: (pid) => process.kill(pid, "SIGKILL"),
  onEnd: (host, why) => {
    if (why !== "crashed") log.warn(`ended a drawing with code: ${typeof why === "string" ? why : "left"}`);
    if (win && !win.isDestroyed()) win.webContents.send(DRAWING_ENDED, host, why);
  },
  askFrames: () => {
    if (win && !win.isDestroyed()) win.webContents.send(DRAWING_ASK_FRAMES);
  },
});

const windows = new MainWindows<BrowserWindow, Menu>({
  platform: process.platform,
  appName: app.name,
  iconsDir: join(root, "assets", "icons"),
  preloads: {
    main: join(root, "dist", "preload", "preload.cjs"),
    panel: join(root, "dist", "preload", "preload-panel.cjs"),
  },
  keys: () => settingsStore.vimKeys().keys,
  jumpChannel: NEEDS_YOU_JUMP,
  isQuitting: () => quitting,
  mayQuit: () => quitAsk.mayQuit(),
  quit: () => app.quit(),
  setInDock: (shown) => {
    if (!app.dock || app.dock.isVisible() === shown) return;
    if (!shown) app.dock.hide();
    // An app back in the Dock isn't in front until it takes the focus again.
    else
      app.dock.show().then(
        () => {
          alerts.onDockShown();
          app.focus({ steal: true });
        },
        showFailure("MoonVane couldn't go back to the Dock", "showing the Dock icon"),
      );
  },
  statusRingEnabled: () => settingsStore.current.statusRing,
  systemJumpEnabled: () => settingsStore.current.systemJump,
  log,
  onError: (title, detail) => reportError(title, detail),
  onWindowLost: (title, detail) => dialog.showErrorBox(title, detail),
  focusApp: () => app.focus({ steal: true }),
  openExternal: (target) => shell.openExternal(target),
  writeClipboard: (text) => clipboard.writeText(text),
  revealLogs: () => shell.showItemInFolder(log.path),
  copyDiagnostics: () => void copyDiagnostics(),
  openFeedback: () => void openFeedback(),
  hideApp: () => app.hide(),
  zoom: (zoom) => {
    settingsStore.set("zoom", zoom).catch(showFailure("MoonVane couldn't save the zoom", "saving the zoom"));
  },
  sideButton: (way) => {
    // The page never hears this button.
    tourMarks.tried("back-and-forward");
    if (win && !win.isDestroyed()) win.webContents.send(SIDE_BUTTON, way);
  },
  registerAppProtocol: (handler) => protocol.handle("app", handler),
  registerDrawingProtocol: (handler) => protocol.handle(DRAWING_SCHEME, handler),
  registerExampleProtocol: (handler) => protocol.handle(EXAMPLE_SCHEME, handler),
  watchDrawings: () => drawingGuard.watch(),
  codeDrawings: () => settingsStore.current.codeDrawings,
  createBrowserWindow: (options) => new BrowserWindow(options),
  // The id lets macOS keep the Spark where the user dragged it (⌘-drag) the next time MoonVane starts.
  createTray: (icon) => (process.platform === "darwin" ? new Tray(icon, TRAY_ID) : new Tray(icon)),
  menu: {
    build: (template) => Menu.buildFromTemplate(template),
    setApplication: (m) => Menu.setApplicationMenu(m),
    popup: (m, w) => m.popup({ window: w }),
  },
  screen: {
    getCursorScreenPoint: () => screen.getCursorScreenPoint(),
    getDisplayNearestPoint: (point) => screen.getDisplayNearestPoint(point),
  },
  globalShortcut: {
    isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator),
    register: (accelerator, callback) =>
      globalShortcut.register(accelerator, () => {
        // The page never hears this key.
        tourMarks.tried("next-card-from-any-app");
        callback();
      }),
    unregister: (accelerator) => globalShortcut.unregister(accelerator),
  },
  alerts: {
    onMainWindowFocused: () => alerts.onMainWindowFocused(),
    answerFromOutside: (sessionId, cardId, index) => alerts.answerFromOutside(sessionId, cardId, index),
    refreshTray: () => alerts.refreshTray(),
  },
  onWindowsChanged: ({ main, panel: nextPanel }) => {
    win = main;
    panel = nextPanel;
  },
});

const servePage = (webDist: string): void => windows.servePage(webDist);
const createWindow = (url: string): BrowserWindow => {
  const w = windows.createWindow(url);
  // A page in a drawing would start without MoonVane's seal on the clipboard. Its first script can't run before this:
  // main has to answer for the page, and hears of its frame first.
  w.webContents.on("frame-created", (_e, { frame }) => {
    const drawing = frame?.parent;
    if (!drawing || !isDrawing(drawing.url)) return;
    drawingGuard.stop(new URL(drawing.url).host, drawing.osProcessId, "frame");
  });
  // Wherever it goes, that is stopped, and leaves Chromium's error page or nothing in its place. Not `will-frame-navigate`:
  // that isn't told of an address that the window's own policy refuses first.
  w.webContents.on("did-start-navigation", ({ frame, url: address, isSameDocument }) => {
    if (isSameDocument || !frame || !isDrawing(frame.url)) return;
    drawingGuard.left(new URL(frame.url).host, address);
  });
  // The page starts over, and says anew where an app shows.
  w.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return;
    appPages?.hideAll();
    terminals.leaveAll();
    void earlyStarts?.end();
  });
  w.on("closed", () => void earlyStarts?.end());
  return w;
};
const showWindow = (): void => windows.showWindow();
const jumpTo = (id: string | null): void => windows.jumpTo(id);
const showTray = (count: number, entries: readonly TrayEntry[]): void => windows.showTray(count, entries);
const applyStatusRing = (): void => windows.applyStatusRing();
const createPanel = (): BrowserWindow => windows.createPanel();
const fromPanel = (e: IpcMainInvokeEvent): boolean => windows.fromPanel(e);
const applyJump = (): void => windows.applyJump();

/** Nobody at the computer for this long isn't looking at the window in front there. */
const LEFT_ALONE_S = 120;

const alerts = new Alerts({
  showNotice(spec) {
    if (!Notification.isSupported()) return null;
    const n = new Notification({
      // Settings' chime stands in for the system sound; with Sound off the system decides, as before.
      silent: spec.silent,
      title: spec.title,
      body: spec.body,
      ...(spec.actions ? { actions: spec.actions.map((text) => ({ type: "button" as const, text })) } : {}),
    });
    n.on("failed", (_e, error) => log.error("notification failed", error));
    n.on("click", spec.onClick);
    if (spec.onAction) n.on("action", (_e, index) => spec.onAction?.(index));
    n.show();
    return { close: () => n.close() };
  },
  setBadge: (count) => app.setBadgeCount(count),
  setDockIcon: (file) => app.dock?.setIcon(nativeImage.createFromPath(join(root, "assets", "icons", file))),
  bounceDock: (type) => app.dock?.bounce(type),
  chime: () => win?.webContents.send(NEEDS_YOU_CHIME),
  hasCoordinator: (id) => sessions?.list().some((s) => s.id === id && s.startedBy !== undefined) ?? false,
  leftAlone: () => powerMonitor.getSystemIdleState(LEFT_ALONE_S) !== "active",
  tellPhones: (e) => {
    if (!settingsStore.current.phone) return;
    const id = sessionOf(e);
    const session = linkOf(id, { sessions: sessions?.list() ?? [] });
    void phonePushes.tell(id === null ? null : sessionMeta(id).sessionName, {
      ...{ session, card: cardIdOf(e) },
      entry: e.card.id,
    });
  },
  updateTray: (count, entries) => showTray(count, entries),
  jumpTo,
  windowState: () =>
    win ? { visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() } : null,
  isAnyWindowFocused: () => BrowserWindow.getFocusedWindow() !== null,
  isDark: () => nativeTheme.shouldUseDarkColors,
  readSettings: () => settingsStore.current,
  sessionName: (id) => sessionMeta(id).sessionName,
  card: (sessionId, cardId) => needsYou.card(sessionId, cardId),
  answerCard: (sessionId, msg) => needsYou.answer(sessionId, msg),
});

const entries = new Entries(
  (change) => {
    // The MoonVane before this one alerted you to those.
    alerts.onEntriesChanged(sessions?.repeating ? { ...change, news: [] } : change);
    const queue = [change.entries, needsYou.sending, settingsStore.current.queueOrder];
    win?.webContents.send(NEEDS_YOU_QUEUE, ...queue);
    panel?.webContents.send(NEEDS_YOU_QUEUE, ...queue);
    phoneLink.listChanged();
    keepAwake.look();
    quitAsk.look();
    moves.look();
  },
  (id) => sessionMeta(id).sessionName,
  () => {
    const { countComments: comments, countMentions: mentions, countBuilds: builds } = settingsStore.current;
    return { comments, mentions, builds };
  },
  (id) => plans.planTitleFor(id),
);

const needsYou = new NeedsYou(
  {
    changed: (...cards) => {
      entries.onCards(...cards);
      scheduler?.followRuns();
    },
    earlierChanged: (asks) => win?.webContents.send(NEEDS_YOU_EARLIER, asks),
    // One here that can't take it has ended, and its card with it.
    unsent: (sessionId) => {
      const there = server.list().find((s) => s.id === sessionId);
      if (!there) return;
      reportError(
        `Your answer to ${there.title} didn't go`,
        `MoonVane can't reach ${there.server?.name} now. Its question is back in Needs you once it can.`,
      );
    },
  },
  (sessionId, msg) =>
    // Main starts a coordinator's sessions itself, on this press alone: no session is told of it to start them.
    msg.type === "answer" && "start" in msg.answer
      ? coordinators.startProposal(sessionId, msg.id, msg.answer.start, msg.answer.leftOut, msg.answer.phases)
      : sessions?.send(sessionId, msg) || server.send(sessionId, msg),
  () => ({
    outboxMs: settingsStore.current.undoWindow * 1000,
    screens: settingsStore.current.countScreens,
    order: settingsStore.current.queueOrder,
  }),
  {
    file: join(app.getPath("userData"), "needs-you-history.json"),
    sessionMeta,
    onError: (err) => log.error("saving needs-you-history.json", err),
  },
);

/** Only the window's top frame on the page's origin may use the bridge; an HTML screen is a frame on another port. */
function fromPage(e: IpcMainEvent | IpcMainInvokeEvent, appUrl: string): boolean {
  const frame = e.senderFrame;
  return (
    win !== null &&
    frame !== null &&
    e.sender === win.webContents &&
    frame === win.webContents.mainFrame &&
    staysInWindow(frame.url, appUrl)
  );
}

/** Answers `channel` for MoonVane's page only: any other sender gets an error. */
function handle(channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (e, ...args: unknown[]) => {
    if (!fromPage(e, PAGE_URL)) throw new Error(`${channel} is only for MoonVane's page`);
    await sessionsListed;
    return mainWatch.during(channel, () => fn(...args));
  });
}

/** Where sent feedback is kept on this computer (decision 0014). */
const feedbackDir = () => join(app.getPath("userData"), "feedback");

/** Help › Send feedback (⇧⌘F): the window as it is now, for the page's feedback view to mark up. */
async function openFeedback(): Promise<void> {
  if (!win) return;
  try {
    const shot = await win.webContents.capturePage();
    win.webContents.send(FEEDBACK_OPEN, shot.toDataURL(), redact(feedbackDir(), homedir()), FEEDBACK_REPO);
  } catch (err) {
    const id = log.error("taking the window's screenshot for feedback", err);
    reportError(
      "MoonVane could not take a screenshot",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

/** The version, and in a build from a checkout (`npm start`) the commit it was built from. */
async function versionText(): Promise<string> {
  const version = `MoonVane ${app.getVersion()}, ${process.platform} ${process.arch} ${release()}`;
  return app.isPackaged ? version : `${version}, commit ${await checkoutCommit()}`;
}

/** A build run outside a checkout, or without git, goes on; the text says why the commit is missing. */
const checkoutCommit = () =>
  new Promise<string>((resolve) =>
    execFile("git", ["-C", app.getAppPath(), "rev-parse", "--short", "HEAD"], (err, out) =>
      resolve(err ? `unknown (${err.message.split("\n")[0]})` : out.trim()),
    ),
  );

/** Who edited what in a folder that sessions share, for Review (SS7). */
const editors = new FolderEditors({
  sessions: () => sessions?.list() ?? [],
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  nameOf: (s) => sessionMeta(s.id).sessionName,
  projects: PROJECTS_ROOT,
});

const reviewPoints = new ReviewPoints(
  join(app.getPath("userData"), "review-points.json"),
  showFailure("Review may start over after a restart", "writing review-points.json"),
);

const leftHosts = new LeftHosts(
  join(app.getPath("userData"), "left-hosts.json"),
  showFailure("A crash or a new build would stop your sessions", "writing left-hosts.json"),
);

/** Says where the session hosts are as sessions start and end, for the MoonVane that starts after a crash. */
function keepHosts(all: Sessions): void {
  const open = new Set(all.list().map(({ id }) => id));
  leftHosts.keep(sessionPool?.standing((id) => (open.has(id) ? all.linkOf(id) : null)) ?? []);
}

const leftRunning = new LeftRunning(
  join(app.getPath("userData"), "session-processes.json"),
  showFailure("A crash may leave Claude Code running for a while", "writing session-processes.json"),
);

/** What each session changed, for the Review tab (plan step 6). */
const reviews = new Reviews((id, since, committed) => editors.since(id, since, committed), {
  of: (id) => reviewPoints.of(sessions?.linkOf(id) ?? ""),
  keep: (id, starts) => {
    const list = sessions?.list() ?? [];
    const link = list.find((s) => s.id === id)?.link;
    if (link) reviewPoints.keep(link, starts, new Set(list.flatMap((s) => s.link ?? [])));
  },
});

/** Has Review know each session's folder as it is before the session changes it. */
function trackReviews(list: ReturnType<Sessions["list"]>): void {
  for (const s of list) if (hasStart(s)) void reviews.track(s.id, s.cwd);
}

function followReviews(all: Sessions, id: string, msg: HostMsg): void {
  // One whose first turn begins before the window is drawn is followed from here.
  if (msg.type === "turn" || msg.type === "begins") trackReviews(all.list().filter((s) => s.id === id));
  reviews.heard(id, msg, all.repeating);
}

/** The folders of the open sessions, and those you worked in before: one of them has the repository of a worktree that is gone. */
async function workedIn(): Promise<string[]> {
  const open = sessions?.list().flatMap((s) => [s.cwd, ...(s.folders ?? []), ...(s.startedIn ? [s.startedIn] : [])]);
  const before = await worktrees.startedIn(await listHistory());
  return [...new Set([...(open ?? []), ...before.map((s) => s.cwd)])].filter((folder) => existsSync(folder));
}

/** The same, the one you worked in last first. */
async function lastWorkedIn(): Promise<string[]> {
  const list = (sessions?.list() ?? []).toSorted((a, b) => (b.activeAt ?? 0) - (a.activeAt ?? 0));
  return [...new Set([...list.map((s) => s.cwd), ...(await workedIn())])];
}

/** What each session's folder holds that isn't committed or pushed, for its row (plan SW1). */
const workLeft = new WorkLeft({
  before: () => {
    sessions?.stopGone();
    // Now, so that it goes by the same read of the branches.
    forecasts.look();
  },
  sessions: () => sessions?.list() ?? [],
  ...folderReads(),
  note: (cwd, left, at) => sessions?.noteWorkLeft(cwd, left, at),
  noteBranch: (cwd, branch, shared) => sessions?.noteBranch(cwd, branch, shared),
  noteWorkBranch: (cwd, branch) => sessions?.noteWorkBranch(cwd, branch),
  switchedBy: (cwd, since, branch) => editors.switchedBy(cwd, since, branch),
  failed: (cwd, err) => log.error(`reading the branch and what isn't committed or pushed in ${cwd}`, err),
  settled: () => {
    sessions?.markFinished((id) => needsYou.waiting.some((w) => w.sessionId === id));
    wakes.settled();
    void landings.look();
  },
  // Behind other windows too while sessions work side by side: one that switches the branch does it to the others.
  inFront: () => !quitting && (win?.isFocused() === true || sessions?.workSideBySide() === true),
});

/** Reads what the sessions' folders hold for their rows, once there are rows to see. */
const readRows = () => void windowDrawn.then(() => workLeft.look());

/** Which branch each branch's work lands on, where you said so. */
const landsOnFile = new LandsOnFile(join(app.getPath("userData"), "lands-on.json"));

/** Which sessions' work would conflict if merged now, for their rows (plan AW4). */
const forecasts = new Forecasts({
  sessions: () => sessions?.list() ?? [],
  note: (id, clashes) => sessions?.noteWouldConflict(id, clashes),
  chosen: landsOnFile,
  noteLandsOn: (id, landsOn) => sessions?.noteLandsOn(id, landsOn),
  compared: () => wakes.compared(),
  failed: (repository, err) => log.error(`forecasting merges between the sessions in ${repository}`, err),
});

/** What changed in each session's folder since you last looked at the session, for its row (plan AW3). */
const looked = new Looked({
  sessions: () => sessions?.list() ?? [],
  onScreenWith: (id) => onScreenWith(workspaceStore.list(), id),
  keep: (id) => reviews.lookedAway(id),
  count: (id) => reviews.sinceLooked(id),
  note: (id, since) => sessions?.noteSinceLooked(id, since),
  saw: (id, at) => sessions?.noteLookedAt(id, at),
  failed: (id, err) => log.error(`counting what changed in session ${id} since you looked`, err),
  now: Date.now,
});

/** What each coordinator decided since you last looked at its conversation, for Needs you's quiet row. */
const countDecided = () => sessions?.countDecided((coordinator, at) => words.decidedSince(coordinator, at));

/** How each done session's work was checked, for its row (plan AW1). */
const doneChecks = new DoneChecks({
  sessions: () => sessions?.list() ?? [],
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  planFile: (id) => plans.view(id)?.path ?? null,
  projects: PROJECTS_ROOT,
  note: (id, checked) => sessions?.noteChecked(id, checked),
  failed: (id, err) => log.error(`reading how session ${id}'s work was checked`, err),
});

/** Every active `askHost` utilityProcess (handoffs, Ask phase N, PR reads and PR questions), stopped on quit. */
const readOnlyHosts = new HostRegistry();

/** Forks a host module of MoonVane's build in `cwd`, for one ask, passing what Claude Code signs in with over IPC. */
function forkHost(path: string, name: string, cwd: string): HostProcess {
  if (!existsSync(path)) throw new Error(`${name} is not built: ${path} is missing. Run npm run build.`);
  const child = readOnlyHosts.track(utilityProcess.fork(path, [], { stdio: "pipe", serviceName: name, cwd }));
  const host: HostProcess = {
    get pid() {
      return child.pid;
    },
    stdout: child.stdout,
    stderr: child.stderr,
    postMessage(msg: unknown) {
      // Without a sign-in no request goes out, but the host still has to stop.
      if (msg === STOP || typeof msg !== "object" || msg === null) {
        child.postMessage(msg);
        return;
      }
      const given = "provider" in msg ? (msg as { provider?: unknown }).provider : undefined;
      const provider = given ?? settingsStore.current.defaultProvider;
      child.postMessage(provider === "antigravity" ? { ...msg, provider } : { ...msg, provider, signIn: signIn() });
    },
    once: (event, fn) => child.once(event as never, fn as never),
    kill: () => child.kill(),
  };
  return countingAsks(host, (kind, spent) => {
    askSpend.add(kind, spent, Date.now()).catch((err: unknown) => log.error("adding what an ask cost", err));
  });
}

/**
 * Claude's read-only host in its own process: it answers once, with the outline (a handoff), the answer to a question
 * (Ask phase N) or a plan, and stops itself after 5 minutes (with main's watchdog behind it).
 */
const planHostOf = (name: string): Host => ({
  name,
  fork: (cwd) => forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), name, cwd),
  log,
});

/** Asks the user for the plan file to run in `folder`, which has no default one; null when they cancel. */
async function pickPlanFile(folder: string): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: "Run a plan as phases",
    defaultPath: folder,
    filters: [{ name: "Markdown", extensions: ["md"] }],
    properties: ["openFile"],
  };
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

/** The user's own pull requests in Azure DevOps; null while the inbox has none to say, as when signed out. */
const yourPulls = (): InboxPull[] | null => yourPullsOf(devOps.state());

/** Where the sessions a coordinator starts get their worktrees. */
const worktreesDir = () => join(app.getPath("userData"), "worktrees");
/** Your own surface templates, which every session is told of (plan LB2). */
const libraryDir = () => join(app.getPath("userData"), "library");
// In the profile and in no project's folder, so a template that isn't done is never committed by accident.
const templateDraftsDir = () => join(app.getPath("userData"), "template-drafts");
const templateDraftsChanged = () => win?.webContents.send(TEMPLATE_DRAFTS_CHANGED);
const worktrees = new Worktrees(worktreesDir());

let sessions: Sessions | null = null;
/** What the Tour marks features by: only its own page's channels, below, write it. */
/** Whether the window opens on the guided start (plan GS). */
const firstRun = new FirstRun(app.getPath("userData"), join(app.getPath("userData"), "setup.json"));
/** What the guided start looks for tools with. */
const computer = { env: process.env, home: homedir(), exists: existsSync };

/** When you last used each surface template: the Library's list and a new session's prompt go by it. */
const templateUses = new TemplateUses(join(app.getPath("userData"), "template-uses.json"));
const tourMarks = new TourMarksFile({
  file: join(app.getPath("userData"), "tour.json"),
  on: () => settingsStore.current.tourMarks,
  changed: (marks) => win?.webContents.send(TOUR_CHANGED, marks),
  failed: showFailure("MoonVane can't keep what the Tour marks", "saving tour.json"),
});
const newerBuilds = new NewerBuilds({
  file: join(app.getPath("userData"), "newer-build.json"),
  mine: builtFrom(join(app.getAppPath(), "package.json")),
  get: (url) => fetch(url),
  changed: (build) => win?.webContents.send(NEWER_BUILD_CHANGED, build),
});
/** Only the log hears of a look that fails, such as one without a network: the next is an hour away. */
const lookForNewerBuild = () =>
  void newerBuilds.look().catch((err: unknown) => log.error("looking for a newer build", err));
/** What a coordinator's sessions are held to (decision 0087): only Settings and Raise for today change it. */
const limits = new CoordinatorLimits({
  file: join(app.getPath("userData"), "coordinator-limits.json"),
  settings: () => ({
    sessions: settingsStore.current.coordinatorSessions,
    turns: settingsStore.current.coordinatorTurns,
    dollars: settingsStore.current.coordinatorDollars,
    share: settingsStore.current.coordinatorShare,
  }),
  changed: (now, before) => {
    win?.webContents.send(LIMITS_CHANGED, now);
    wakes.limitsChanged(now, before);
    coordinators.startWaiting();
  },
  failed: showFailure("MoonVane can't keep what your coordinators are held to", "saving coordinator-limits.json"),
});
/** What each coordinator may act under without you, and what it sent (decision 0078). */
const words = new Words(
  join(app.getPath("userData"), "coordinators.json"),
  (err) => {
    const id = log.error("saving coordinators.json", err);
    reportError(
      "MoonVane can't keep what your coordinator may do",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  },
  () => {
    win?.webContents.send(DECIDED_CHANGED, words.decided());
    // A standing rule is for every coordinator of its repository.
    for (const s of sessions?.list() ?? [])
      if (s.coordinator) win?.webContents.send(RULES_CHANGED, s.id, coordinators.rules(s.id));
    // Later, as this can run while the sessions tell of a change: counting now would have the older list sent last.
    queueMicrotask(countDecided);
  },
);
/** Pixels: a proposal shows a picture 48px tall, on a screen with two pixels to each. */
const THUMBNAIL = 96;
/** What a coordinator is told of its repository's sessions (decision 0071). */
const coordinators = new Coordinators({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  planOf: (id) => plans.view(id),
  phaseEnd: () => settingsStore.current.phaseEnd,
  cardWaits: (id) => needsYou.waitsIn(id),
  conversation: (claude) => historyMessages(claude),
  limits: () => limits.now(),
  worktrees,
  words,
  notes: new Notes(join(app.getPath("userData"), "coordinator-notes"), () => {
    for (const s of sessions?.list() ?? [])
      try {
        if (s.coordinator) win?.webContents.send(NOTES_CHANGED, s.id, coordinators.notes(s.id));
      } catch (err) {
        // The note is written: that another repository's can't be read is no reason to say that it isn't.
        showFailure("MoonVane can't read a coordinator's notes", `reading the notes of session ${s.id}`)(err);
      }
  }),
  pictures: new Pictures(
    join(app.getPath("userData"), "coordinator-pictures"),
    showFailure("MoonVane can't keep the pictures you send a coordinator", "keeping coordinator-pictures"),
  ),
  thumbnail(image) {
    const full = nativeImage.createFromBuffer(Buffer.from(image.data, "base64"));
    // Electron reads PNG and JPEG alone. Another type goes as it is, and so does a small one.
    if (full.isEmpty() || full.getSize().height <= THUMBNAIL) return image;
    const small = full.resize({ height: THUMBNAIL, quality: "best" });
    return { mimeType: "image/png", data: small.toPNG().toString("base64") };
  },
  catchUp: (id, room) => wakes.catchUp(id, room),
  tookBack: (id) => wakes.tookBack(id),
  leftQueue: (id, error) => wakes.leftQueue(id, error),
  failed: (id, err) => log.error(`counting what session ${id} did since it got a message`, err),
});
/** What happened in a coordinator's sessions, and when it is told (decision 0077). */
const wakes = new Wakes({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  cardWaits: (id) => needsYou.waitsIn(id),
  conversation: (claude) => historyMessages(claude),
  lastCalls,
  checked: (claude, cwd, plan) => checkedIn(claude, cwd, plan, PROJECTS_ROOT),
  workLeft: workLeftIn,
  words,
  planOf: (id) => plans.view(id),
  afterPhase: (id) => plans.afterPhase(id),
  limits: () => limits.now(),
  failed: (id, err) => log.error(`reading what session ${id} did, for its coordinator`, err),
});
/** The pull requests of sessions' branches, on GitHub and in Azure DevOps. */
const branchPulls = landingPulls(
  () => devOps,
  () => gitHub,
  () => Object.values(settingsStore.current.trackedRepositories),
);
/** The order each coordinator's sessions land in (decision 0084). */
const landings = new Landings({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  titleOf: (id) => {
    const info = sessions?.list().find((s) => s.id === id);
    return info ? givenName(info) : `Session ${id}`;
  },
  cardWaits: (id) => needsYou.waitsIn(id),
  file: join(app.getPath("userData"), "landing.json"),
  leftOut: join(app.getPath("userData"), "left-out.json"),
  landed: join(app.getPath("userData"), "landed.json"),
  changed: (id, landings) => win?.webContents.send(LANDING_CHANGED, id, landings),
  failed: (id, err) => log.error(`working out the order the sessions of coordinator ${id} land in`, err),
  pulls: branchPulls,
  brief: async (id) => {
    const claude = sessions?.claudeSession(id) ?? null;
    // All of it: the brief is what the conversation begins with.
    return claude === null ? "" : briefIn(await historyMessages(claude, undefined, Number.POSITIVE_INFINITY));
  },
  wayOut: (id, out) => sessions?.noteWayOut(id, out),
  opened: (id, by, pull, draft) => {
    log.info(
      `opened pull request ${numberOfKey(pull)} from the branch of session ${id}, as you pressed Landing's button`,
    );
    wakes.openedPull(id, by, numberOfKey(pull), draft);
  },
  pushed: (id, by, went) => {
    if ("tip" in went) {
      log.info(`pushed the branch of session ${id}, as you pressed Push in this order`);
      wakes.pushed(id, by);
      sessions?.tellPushed(id, went.tip);
    } else log.error(`pushing the branch of session ${id} and opening its pull request`, went.err);
    // The rows count what isn't pushed.
    readRows();
  },
  committed: (id) => {
    log.info(`committed what session ${id} had left, as you pressed Commit on its row`);
    // With all of it committed the session can be done.
    readRows();
  },
});
/** Reads one of the profile's files; one that can't be read is said, with what goes on instead. */
function load(what: { load: () => void }, file: string, title: string, instead: string): void {
  try {
    what.load();
  } catch (err) {
    const id = log.error(`reading ${file}`, err);
    const why = err instanceof Error ? err.message : String(err);
    reportError(title, withErrorId(`${why}\n\n${instead}`, id));
  }
}

/** What you told coordinators and the orders you set, each from its file; one that can't be read starts empty. */
function loadCoordinators(): void {
  load(
    words,
    "coordinators.json",
    "MoonVane can't read what your coordinators may do",
    "What you told them before counts as no word any more.",
  );
  load(
    landings,
    "landing.json",
    "MoonVane can't read the order you set in Landing",
    "It goes by its own order until you set one again.",
  );
  load(
    { load: () => landings.loadLeftOut() },
    "left-out.json",
    "MoonVane can't read which sessions you left out in Landing",
    "All of them go out with the next push, unless you leave them out again.",
  );
  load(
    limits,
    "coordinator-limits.json",
    "MoonVane can't read what your coordinators were held to",
    "It goes by the 5-hour window the next turn reports and counts today's dollars from nothing. A raise for today no longer holds.",
  );
  load(
    landings.landed,
    "landed.json",
    "MoonVane can't read what it pushed from Landing",
    "Landing goes by what git knows of the remote.",
  );
}
let sessionPool: SessionPool | null = null;
let earlyStarts: EarlyStarts | null = null;

/** The servers and pages of the sessions' apps (plan LD3). The pages need Electron to be ready. */
const appServers = new AppServers((session) => {
  win?.webContents.send(APP_CHANGED, session);
  noteRunsBeside(session);
});
let appPages: AppPages | null = null;
let scheduler: Scheduler | null = null;
/** The folder of a session that can have an app; null for any other. */
const appFolderOf = (id: string): string | null => {
  const its = sessions?.list().find((s) => s.id === id);
  return its && !its.coordinator && !its.readOnly && its.state !== "queued" ? its.cwd : null;
};
const claudesApp = new ClaudesApp(appServers, () => appPages, appFolderOf);
/** Where a Linux desktop looks for the user's own entries. */
const dataHome = () => process.env.XDG_DATA_HOME || join(app.getPath("home"), ".local", "share");
/** What sessions do in the other apps on the computer (plan CU2), and the guard it all goes through. */
const SESSION_BUS = process.env.DBUS_SESSION_BUS_ADDRESS ?? `unix:path=${process.env.XDG_RUNTIME_DIR}/bus`;
const stopKey =
  // Also when MoonVane itself runs through XWayland: a key held there is heard only over other such windows.
  process.platform === "linux" && process.env.WAYLAND_DISPLAY
    ? portalKey(
        SESSION_BUS,
        () => writeStopKeyEntry(dataHome()),
        (err) =>
          log.warn(`the desktop may still hold the stop key: ${err instanceof Error ? err.message : String(err)}`),
      )
    : systemKey(globalShortcut, process.platform);
const appGuard = new AppGuard(stopKey, (id) => sessions?.send(id, { type: "stop-turn" }));
/** What sees and uses them on a Mac: only a packaged app has it (decision 2451). */
const APP_CONTROL = join(process.resourcesPath, "..", "Helpers", "MoonVane App Control.app");
const otherApps = new OtherApps(appGuard, (id, shown) => win?.webContents.send(OTHER_APP_CHANGED, id, shown));
const linuxEnv = shellEnv(process.env, "linux");
/** For its picture, as no program can see another's window on Linux. */
const askToShare = () =>
  shareWindow(SESSION_BUS, linuxEnv, (err) => log.warn(`a shared window may not be let go: ${err}`));
const claudesOtherApps = new ClaudesOtherApps(
  appGuard,
  otherApps,
  process.platform === "linux"
    ? new LinuxApps(new InstalledApps(linuxEnv), SESSION_BUS)
    : new AppControl(APP_CONTROL, join(app.getPath("userData"), "app-control")),
  (id) => appFolderOf(id) !== null,
  process.platform === "linux" ? askToShare : null,
);
/** One message carries every kind of call: to the session's own app, to another on the computer, a review's findings, and answers to yours. */
const appAnswer = async (id: string, call: Extract<HostMsg, { type: "app" }>["call"]) => {
  if (call.tool === "hand_in_findings" && call.pull !== undefined) return pullFindings.handIn(id, call);
  if (call.tool === "hand_in_findings") return sessions?.handInOwn(id, call) ?? { error: "MoonVane is closing." };
  if (call.tool === "answer_comments") return sessions?.answerComments(id, call) ?? { error: "MoonVane is closing." };
  return isOtherAppCall(call) ? claudesOtherApps.answer(id, call) : claudesApp.answer(id, call);
};
/** Stops and closes the app and the terminals of each session that is gone. */
function leaveApps(sessions: ReadonlySet<string>): void {
  for (const id of terminals.sessions()) if (id !== SERVER_VIEW && !sessions.has(id)) terminals.endSession(id);
  for (const id of appServers.sessions()) if (!sessions.has(id)) void appServers.stopSession(id);
  for (const id of appPages?.sessions() ?? []) if (!sessions.has(id)) appPages?.close(id);
}

const TERMINAL_HOST = join(import.meta.dirname, "terminal", "terminal-host.js");
const terminals: Terminals = new Terminals({
  fork: () => utilityProcess.fork(TERMINAL_HOST, [], { serviceName: "MoonVane terminals" }),
  shell: process.env.SHELL || "/bin/sh",
  onChange: (session) => {
    win?.webContents.send(TERMINALS_CHANGED, session, terminals.list(session));
    noteRunsBeside(session);
  },
  onWrote: (id, text, turn) => win?.webContents.send(TERMINAL_WROTE, id, text, turn),
});

/** Notes on a session whether something of yours runs there that would end with it. */
function noteRunsBeside(session: string): void {
  const runs =
    terminals.list(session).some((t) => t.doing !== null) || appServers.processes().some((p) => p.session === session);
  sessions?.noteRunsBeside(session, runs);
}

/** What MoonVane and its sessions use of the computer, and the record of it (plan PM). */
const usage = new Performance(process.pid, processTable(join(root, "dist", "native", "mac-processes")), () => {
  // One that was just closed may still have a server that stops.
  const links = new Map(sessions?.list().map(({ id, link }) => [id, link]));
  const linked = <T extends { session: string }>(of: T[]) =>
    of.flatMap((its) => {
      const session = links.get(its.session);
      return session === undefined ? [] : [{ ...its, session }];
    });
  return {
    electron: app.getAppMetrics(),
    hosts: sessionPool?.pids ?? [],
    pages: pagesOf({
      ...{ main: win, panel, isDrawing },
      apps: linked(
        (appPages?.sessions() ?? []).flatMap((session) => {
          const contents = appPages?.contents(session);
          return contents ? [{ session, contents }] : [];
        }),
      ),
    }),
    started: linked([...terminals.shells(), ...appServers.processes()]),
  };
});
const performanceRecord = new PerformanceRecord(join(app.getPath("userData"), "performance"));
/** What the version is can't change while MoonVane runs, and asking git costs a process. */
let build: Promise<string> | null = null;
const usageGuard = new UsageGuard();
const isStoppableChild = (session: string, pid: number) => usage.isStoppableSessionChild(session, pid);
const notifyHighUsage = (warning: import("../shared/performance.js").PerformanceWarning) => {
  if (BrowserWindow.getFocusedWindow() !== null) return;
  const current = settingsStore.current;
  if (!current.notifications || inQuietHours(current.quietHours, new Date()) || !Notification.isSupported()) return;
  const match = sessions?.list().find((s) => s.link === warning.session);
  const name = match ? sessionMeta(match.id).sessionName : "a session";
  const { title, body } = warningSummary(warning, name);
  const n = new Notification({ silent: !current.sound, title, body });
  n.on("failed", (_e, error) => log.error("high-usage notification failed", error));
  n.on("click", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.webContents.send(PERFORMANCE_OPEN);
    }
  });
  n.show();
};
const recorder = new Recorder({
  read: usage.reader(),
  record: performanceRecord,
  build: () => {
    const mine = builtFrom(join(app.getAppPath(), "package.json"));
    build ??= Promise.resolve(mine?.slice(0, 7) ?? checkoutCommit()).then((commit) => `${app.getVersion()} ${commit}`);
    return build;
  },
  inFront: () => BrowserWindow.getFocusedWindow() !== null,
  recorded: (line) => performanceShown.recorded(line),
  onReading: (reading) => {
    const { warnings, changed, fresh } = usageGuard.observe(reading, isStoppableChild);
    if (changed) performanceShown.setWarnings(warnings);
    for (const warning of fresh) notifyHighUsage(warning);
  },
  failed: (err) => log.error("recording what MoonVane uses", err),
});
const performanceShown = servePerformance({
  handle,
  changed: (hour) => win?.webContents.send(PERFORMANCE_HOUR_CHANGED, hour),
  warningsChanged: (warnings) => win?.webContents.send(PERFORMANCE_WARNINGS_CHANGED, warnings),
  // One of its own, so what the view asks takes nothing from the record.
  read: usage.reader(),
  record: performanceRecord,
  checkout: async () => {
    const folder = folderOnGitHub(await workedIn(), MOONVANE, hosts.isTeammates);
    if (folder) knownFolders.hand([folder, performanceRecord.folder]);
    return folder;
  },
  isStoppable: isStoppableChild,
});
const mainWatch = new MainWatch({
  onSlow: (moment) => recorder.slow(moment),
  inFront: () => BrowserWindow.getFocusedWindow() !== null,
});
/** What the record says of the last day, for a bug report; that it can't be read keeps no report from being sent. */
const usageSummary = () =>
  performanceRecord.since(SUMMARY_MS, Date.now()).then(summary, (err: unknown) => {
    log.error("reading the record of what MoonVane used", err);
    return [`  can't be read: ${err instanceof Error ? err.message : err}`];
  });

/** How long quitting waits for sessions and read-only hosts to exit cleanly before killing the shared pool process. */
const QUIT_DRAIN_MS = 3_000;
/** The same when MoonVane leaves them to the next build: longer, since one that moves gets there first. */
const LEAVE_DRAIN_MS = 12_000;
/** How long quitting waits for queued open-sessions.json and settings writes to land on disk. */
const STORE_FLUSH_MS = 2_000;

/** macOS and Linux say that they shut down right before they quit each app; one that was called off is over by then. */
const SHUTDOWN_MS = 60_000;
let shutdownAt: number | null = null;
void app.whenReady().then(() => {
  powerMonitor.on("shutdown", () => (shutdownAt = Date.now()));
  powerMonitor.on("suspend", () => mainWatch.sleeps(true));
  powerMonitor.on("resume", () => mainWatch.sleeps(false));
  powerMonitor.on("resume", () => server.tryNow());
});

/** The sessions that get a message of yours once they run: the window has it, and quitting would cut its turn off. */
const startingWithMessage = () =>
  (sessions?.list() ?? [])
    .filter(({ link, state }) => state === "starting" && waitingMessages.of(link ?? "").length > 0)
    .map(({ id }) => id);

/** How long that waits for a session to start here: the hosts still have to be let go of after it. */
const MOVES_MS = 8_000;
/** MoonVane quits for a new build, and leaves its sessions to that. */
let leaving = false;
/** Something runs in the session, waits for you, or is on its way there: your answer or what the window has yet to send. */
const movesLater = (id: string) =>
  alerts.goesOn(id) ||
  needsYou.waitsIn(id) ||
  needsYou.answered.some(({ item }) => item.sessionId === id) ||
  waitingMessages.of(sessions?.linkOf(id) ?? "").some(({ goes }) => goes);

const moves = new Moves({
  left: () => (sessions?.list() ?? []).filter((s) => s.wentOn && s.state === "running").map(({ id }) => id),
  busy: movesLater,
  move: async (id) => {
    log.info(`session ${id} moves to this build`);
    await sessions?.move(id, () => movesLater(id));
  },
  onError: (id, err) => {
    // Its row says why. Until now its coordinator was told of no stop.
    log.error(`moving session ${id} to this build`, err);
    wakes.exited(id);
  },
});

const leaveSessions = async () => {
  const all = sessions;
  // A proposal that is being started has its card back by then, and the next MoonVane shows it.
  await worktrees.stop();
  // One that is on its way here gets there first, with what you wrote to it meanwhile.
  await Promise.race([moves.stop(), new Promise((resolve) => setTimeout(resolve, MOVES_MS))]);
  await new Promise((resolve) => setImmediate(resolve));
  if (!all || !sessionPool) return;
  const left = sessionPool.leave(
    (id) => all.linkOf(id),
    (pid, err) => log.error(`the session host (pid ${pid}) doesn't let go, so its sessions end`, err),
  );
  // Not before: until the hosts are told, a session still gets what the window sends it.
  waitingMessages.freezeForQuit();
  await leftHosts.leave(await left);
  await waitingMessages.flushed();
};

const quitAsk = new QuitAsk({
  busy: () =>
    [...new Set([...alerts.atWork, ...startingWithMessage()])].map((id) => {
      const allowed = needsYou.allowed(id);
      return { id, ...(allowed && { allowed }), ...(needsYou.waitsIn(id) && { asks: true as const }) };
    }),
  canAsk: () => !!win && !win.isDestroyed() && !(shutdownAt !== null && Date.now() - shutdownAt < SHUTDOWN_MS),
  show: () => {
    // Another app is in front when the Spark's menu is used.
    app.focus({ steal: true });
    showWindow();
  },
  changed: (quitting) => {
    if (win && !win.isDestroyed()) win.webContents.send(QUIT_CHANGED, quitting);
  },
  goes: () => needsYou.takeBackAllowed(),
  leaves: () => (leaving = true),
  quit: () => app.quit(),
});

const quitSequence = new QuitSequence({
  mayQuit: () => quitAsk.mayQuit(),
  hasPendingAnswers: () => needsYou.sending.length > 0 || needsYou.flushing,
  // A trust answer's "Remember" and an approval's Always come back as a write: the quit waits for it, or it is lost.
  // Quits anyway once it has said so: a failed send must not keep the app from quitting.
  flushAnswers: () =>
    needsYou
      .flush(QUIT_FLUSH_MS)
      .then(() => Promise.all([settingsStore.flushed(), always.flushed()]))
      .catch(showFailure("Some answers may not have reached their sessions", "sending held answers on quit"))
      .then(() => undefined),
  beginShutdown: () => {
    quitting = true;
    void moves.stop();
    sessions?.stayPut();
    looked.quit();
    workspaceStore.freezeForQuit();
    if (!leaving) {
      waitingMessages.freezeForQuit();
      leftHosts.forget();
    }
    reviewPoints.freezeForQuit();
    settingsStore.dispose();
    alerts.clearAll();
    devOps.stop();
    gitHub.stop();
  },
  drainSessions: () => {
    const active = sessions;
    const stops = leaving
      ? [leaveSessions().catch((err: unknown) => log.error("leaving the sessions to the next build", err))]
      : (active?.list() ?? []).map((s) => Promise.resolve().then(() => active?.stop(s.id)));
    // Asked before its host is left, which then ends it by itself: nothing of that is heard here any more.
    const unused = earlyStarts?.end();
    // Quitting before a host has ended would cut off its stop, and leave Claude Code running.
    const hosts = [
      ...(leaving ? [] : [unused]),
      readOnlyHosts.dispose(),
      worktrees.stop(),
      appServers.stopAll(),
      terminals.stop(),
    ];
    return Promise.allSettled([...stops, ...hosts]).then(() => undefined);
  },
  disposePool: () => (leaving ? undefined : sessionPool?.dispose()) ?? Promise.resolve(),
  flushStores: () =>
    Promise.allSettled([
      workspaceStore.flushed(),
      waitingMessages.flushed(),
      leftHosts.flushed(),
      reviewPoints.flushed(),
      settingsStore.flushed(),
      always.flushed(),
      scheduler?.flushed(),
      phoneLink.quit(),
    ]).then(() => undefined),
  flushLogs: () => Promise.allSettled([...sessionLogs.values()].map((l) => l.flushed())).then(() => undefined),
  // On the next turn, not in a microtask: Electron ignores a quit until its current quit event handling returns.
  retriggerQuit: () => setImmediate(() => app.quit()),
  unregisterShortcuts: () => globalShortcut.unregisterAll(),
  get drainTimeoutMs() {
    return leaving ? LEAVE_DRAIN_MS : QUIT_DRAIN_MS;
  },
  storeTimeoutMs: STORE_FLUSH_MS,
  logTimeoutMs: LOG_FLUSH_MS,
});

app.on("before-quit", (e) => quitSequence.onBeforeQuit(e));

// Text size: the webPreferences zoom doesn't survive the page's load everywhere (it came back 1 on CI), so each
// window takes it once its page has loaded; Chromium then keeps it for the app:// origin.
app.on("browser-window-created", (_, w) => {
  w.webContents.on("did-finish-load", () => settingsStore.onWindowLoaded(w.webContents));
  settingsStore.reduceMotion(w.webContents);
});
// A finished turn is seen once any MoonVane window is in front: the main one, Settings or the answer panel.
app.on("browser-window-focus", () => {
  server.tryNow();
  alerts.onAnyWindowFocused();
  readRows();
  void cloudWatch.look();
});
app.on("activate", () => showWindow());
app.on("will-quit", (e) => quitSequence.onWillQuit(e));
// Also when a stop took too long, or something calls `app.exit`.
app.on("quit", () => {
  if (!leaving) sessionPool?.endAll();
});
app.on("window-all-closed", () => app.quit());

function currentVersions(): Versions {
  return {
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    os: `${process.platform} ${process.arch} ${release()}`,
  };
}

/** For a bug report: versions, the sessions and how they ended, and the end of main's log, on the clipboard. */
async function writeDiagnostics(): Promise<void> {
  const mainLog = await readFile(log.path, "utf8");
  clipboard.writeText(
    diagnostics(currentVersions(), sessions?.list() ?? [], await usageSummary(), app.getPath("logs"), mainLog),
  );
}

/** Help › Copy diagnostics: a failure shows in the inline error banner. */
async function copyDiagnostics(): Promise<void> {
  try {
    await writeDiagnostics();
  } catch (err) {
    const id = log.error("copying diagnostics", err);
    reportError(
      "MoonVane could not copy diagnostics",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

// An AppImage runs from a temporary mount; the system has to start the AppImage file itself.
// From source, APPIMAGE would be of the app whose terminal started this.
const linuxExecPath = (app.isPackaged && process.env.APPIMAGE) || process.execPath;

let launcherIcon: string | null = null;
let launcherWrites: Promise<void> = Promise.resolve();
/** Gives MoonVane its icon in a Linux dock, in the look Settings picks. An isolated launch leaves your desktop alone. */
function applyLauncher(): Promise<void> {
  if (process.platform !== "linux" || explicitProfile) return Promise.resolve();
  const iconName = dockIconFile("idle", settingsStore.current.dockIcon, nativeTheme.shouldUseDarkColors);
  if (iconName === launcherIcon) return launcherWrites;
  launcherIcon = iconName;
  // One at a time: two quick picks would otherwise write the same file at once.
  launcherWrites = launcherWrites
    .then(() =>
      writeLauncher({
        dataHome: dataHome(),
        command: app.isPackaged ? [linuxExecPath] : [linuxExecPath, root],
        icon: join(root, "assets", "icons", iconName),
        iconName,
      }),
    )
    .catch(showFailure("MoonVane couldn't set its Dock icon", "writing the desktop entry"));
  return launcherWrites;
}

/** MoonVane's settings, key map, Claude Code defaults and window look (src/main/settings/main-settings.ts). */
const settingsStore = new MainSettings({
  settingsFile: join(app.getPath("userData"), "settings.json"),
  keysFile: join(app.getPath("userData"), "keys.json"),
  libraryFolder: libraryDir(),
  home: app.getPath("home"),
  appData: app.getPath("appData"),
  platform: process.platform,
  isPackaged: app.isPackaged,
  linuxExecPath,
  log,
  always: {
    all: () => always.all(),
    remove: (repository, key) => always.remove(repository, key),
    put: (repository, kind, was) => always.put(repository, kind, was),
  },
  placeOf: (folder) => (hosts.reviewedIn(folder) ? null : allowedIn(folder, null).place),
  onError: (title, detail) => reportError(title, detail),
  onErrorGone: (title) => errorBanners.dismissAll(title),
  setThemeSource: (source) => {
    nativeTheme.themeSource = source;
  },
  isDark: () => nativeTheme.shouldUseDarkColors,
  holdJump: (key) => windows.holdJump(key),
  releaseJump: (key) => windows.releaseJump(key),
  onKeysChanged: () => windows.setMenu(),
  keysToPage: (on) => windows.keysToPage(on),
  applyStatusRing,
  windows: () => BrowserWindow.getAllWindows().map((w) => w.webContents),
  sendSettingsChanged: (snapshot) => win?.webContents.send("settings:changed", snapshot),
  notifyMain: {
    usageWarning: (percent) => win?.webContents.send(USAGE_WARNING_CHANGED, percent),
    handoffAt: (percent) => win?.webContents.send(HANDOFF_AT_CHANGED, percent),
    workingSpinner: (spinner) => win?.webContents.send(SPINNER_CHANGED, spinner),
    codeLook: (look) => win?.webContents.send(CODE_LOOK_CHANGED, look),
    vimKeys: (vim) => win?.webContents.send(VIM_CHANGED, vim),
    team: (team) => win?.webContents.send("sprint:team-changed", team),
    sprintLooks: (looks) => win?.webContents.send("sprint:looks-changed", looks),
    keptItems: (kept) => win?.webContents.send("work:kept-changed", kept),
    repoCheckouts: (checkouts) => win?.webContents.send("pulls:repo-checkouts-changed", checkouts),
    followPulls: () => void follows.look(devOps.state(), true),
    phone: (on) => void phoneLink.turn(on),
    server: (address) => {
      terminals.endSession(SERVER_VIEW);
      server.turn(address);
    },
    limits: () => limits.look(),
    claudeLogin: () => signInChanged(),
    codeDrawings: (on) => {
      for (const { id } of sessions?.list() ?? []) sessions?.send(id, { type: "code-drawings", on });
      for (const { id } of server.list()) server.send(id, { type: "code-drawings", on });
    },
  },
  onZoomed: (factor) => windows.placeTrafficLights(factor),
  onSettingsChanged: () => {
    tourMarks.look();
    alerts.onSettingsChanged();
    void applyLauncher();
    keepAwake.look();
    pushSetupChecks();
  },
  onQueueSettingsChanged: () => {
    // First, while it still has the list as you saw it, so the notices of what no longer counts close.
    entries.recount();
    needsYou.recount();
  },
  onReadSettingsChanged: () => {
    devOps.readSettingsChanged();
    gitHub.readSettingsChanged();
    sessions?.stopUnreadable();
  },
  onGitHubChanged: () => gitHub.follow(),
  onClaudeDefaultsChanged: () => invalidateModelLabel(),
  onForgotFolder: (place) => {
    sessions?.forgetTrust(place);
    plans.forgetTrust(place);
    void scheduler?.forgetTrust(place);
  },
  claudeModels: () => claudeModels.get(),
  env: process.env,
  repositories,
  loginItem: {
    get: () => app.getLoginItemSettings().openAtLogin,
    set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),
  },
  openPath: (file) => shell.openPath(file),
  listHistory,
  worktrees,
});

/** The phones paired with MoonVane (decision 1651). */
const phones = new Phones(join(app.getPath("userData"), "phones.json"), () => phoneLink.tell());
/** The call under way in each session, for a phone's list. */
const doing = new Map<string, Doing>();
function onDoing(id: string, call: Doing | null): void {
  if (call) doing.set(id, call);
  else doing.delete(id);
  phoneLink.listChanged();
}
/** What a phone shows of a session: the call under way, and its last turn while one has it open. */
function tellPhones(id: string, msg: HostMsg): void {
  if (msg.type === "doing") onDoing(id, msg.call);
  const link = sessions?.linkOf(id);
  if (link === undefined) return;
  phoneFollows.heard(link, msg);
  phoneMessages.heard(link, msg, sessions?.repeating);
}
const byLink = (link: string) => sessions?.list().find((s) => s.link === link);
function sendTo(link: string, msg: FollowMsg | WriteMsg): void {
  const info = byLink(link);
  if (info) sessions?.send(info.id, msg);
}
const phonePushes = new PhonePushes(join(app.getPath("userData"), "phone-push.json"), phones, (err) =>
  log.error("sending a notification to your phone", err),
);
const phoneFollows = new PhoneFollows(sendTo, () => phoneLink.listChanged());
const waitingMessages = new WaitingMessages(
  join(app.getPath("userData"), "waiting-messages.json"),
  showFailure("MoonVane can't keep the messages that wait", "writing waiting-messages.json"),
);
const phoneMessages = new PhoneMessages(join(app.getPath("userData"), "phone-messages.json"), {
  send: sendTo,
  changed: () => phoneLink.listChanged(),
  onError: (err) => log.error("keeping what you wrote on your phone", err),
});
/** Takes what you wrote on a phone to a session, or says why it can't. */
function writeTo(link: string, text: string): string | null {
  const info = byLink(link);
  if (!info || !takesMessages(info)) return NOT_RUNNING;
  phoneMessages.write(link, text, new Set(sessions?.list().flatMap((s) => s.link ?? [])));
  return null;
}
const keepAwake = new KeepAwake(powerSaveBlocker, {
  settings: () => settingsStore.current,
  sessions: () => sessions?.list() ?? [],
  busy: () => alerts.busySessions,
});
const phoneLink = new PhoneLink({
  phones,
  tailscale: new Tailscale(),
  webDist: join(root, "dist", "renderer"),
  port: PHONE_PORT,
  page: {
    shown: (at) =>
      phoneShownOf(at, {
        cards: needsYou.listed,
        answered: needsYou.answered,
        entries: entries.list,
        sessions: sessions?.list() ?? [],
        nameOf: (id) => sessionMeta(id).sessionName,
        working: (id) => (sessions?.working(id) ?? false) || alerts.beginning.includes(id),
        doing,
        latest: (link) => phoneFollows.latest(link),
        unread: (link) => phoneMessages.waiting(link),
      }),
    sends: phoneSends({
      needsYou,
      sessionOf: (link) => byLink(link)?.id ?? null,
      write: writeTo,
    }),
    pushKey: () => phonePushes.key(),
    onOpen: (links) => phoneFollows.want(links),
  },
  onChange: (state) => win?.webContents.send("phone:changed", state),
  onError: (what, err) => log.error(what, err),
});

const fromSettings = (e: IpcMainInvokeEvent): boolean => windows.fromSettings(e);

/** The Azure DevOps sign-in (plan M3, R1), kept in the profile with its token encrypted by the OS keychain. */
const devOpsSignIn = () => signInFile(join(app.getPath("userData"), "devops.json"), safeStorage);

let pushSetupChecks = (): void => undefined;
let invalidateModelLabel = (): void => undefined;
/** What a session that makes a template says of its draft: the sessions' IPC keeps it, once that is served. */
let heardMaking = (_id: string, _msg: HostMsg): void => undefined;

/** What you pressed Always for, by repository. */
const always = new Always({
  file: join(app.getPath("userData"), "always.json"),
  crypt: safeStorage,
  canKeep: () => safeStorage.isAsyncEncryptionAvailable(),
  isSafe: (encrypted) => byKeychain(encrypted, process.platform),
  onChange: () => {
    if (sessions) for (const { id } of sessions.list()) sendAlways(sessions, id);
    for (const { id } of server.list()) sendAlwaysThere(id);
    settingsStore.pushSettings().catch((err: unknown) => log.error("couldn't send the settings again", err));
  },
  onError: (what, detail, err) => reportError(what, withErrorId(detail, log.error(what, err))),
});

/** The Claude subscription token, kept encrypted in the profile with fallback to `~/.claude/settings.api-key.json`. */
const claudeAccount = new ClaudeAccountStore({
  file: claudeTokenFile(join(app.getPath("userData"), "claude-token.json"), safeStorage),
  verify: (token) => checkClaudeAccount(buildSdkEnv(process.env, { token })),
  onChange: () => {
    signInChanged();
    settingsStore.pushSettings().catch((err: unknown) => log.error("couldn't send the settings again", err));
    pushSetupChecks();
  },
});

/** What a session or an ask that starts now signs in with: MoonVane's token, unless you picked Claude Code's own login. */
const signIn = (): SignIn => (settingsStore.current.claudeLogin ? ownClaude() : { token: claudeAccount.token() });
const ownClaude = () => ownLogin(join(app.getPath("userData"), "no-anthropic-profiles"));

/** Which models there are, and how full the plan is, follow the account that pays. */
function signInChanged(): void {
  invalidateModelLabel();
  claudeModels.forget();
  limits.forget();
}

/** Claude Code's model list, kept over launches: it takes a Claude Code process. */
const claudeModels = keptModels({
  file: join(app.getPath("userData"), "models.json"),
  // Claude Code's own login can become another account's in a terminal, where MoonVane doesn't see it.
  install: () => (settingsStore.current.claudeLogin ? null : installOf(claudePath())),
  ask: () => claudeSources(buildSdkEnv(process.env, signIn())).models(),
  warn: (text) => log.warn(text),
});

/** What names a repository Claude may read from, for Settings › Accounts' Per-repo opt out. */
function repositories(): NamedRepo[] {
  const onGitHub = gitHub.state();
  return [
    ...syncedPulls(devOps.state()),
    ...(onGitHub.state === "on" ? (onGitHub.read?.open ?? []) : []),
    ...waitingBuilds(devOps.buildsState()),
    ...devOps.linkedRepositories(),
    ...devOps.runRepositories(),
    ...gitHub.runRepositories(),
  ];
}

/** Claude's read of a pull request on either host, in its worktree. */
const forkPullRead = (cwd: string) =>
  forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's read of a pull request", cwd);

/** Where the open reviews are, whose worktrees stay. */
const reviewFolders = () => sessions?.list().flatMap((s) => (s.pull ? s.cwd : [])) ?? [];

/** Logs an error, and says it as the user sees it, with its id. */
const withLoggedId = (context: string, err: unknown) =>
  withErrorId(err instanceof Error ? err.message : String(err), log.error(context, err));

/** The Azure DevOps feature: the sign-in, the sync process, the PR inbox, its operations and new comments (0027). */
const devOps = new AzureDevOps({
  profile: app.getPath("userData"),
  signIns: devOpsSignIn(),
  forkSync: () => {
    const path = devOpsSyncPath(root, app.isPackaged ? process.resourcesPath : null);
    if (!existsSync(path))
      throw new Error(`The Azure DevOps sync is not built: ${path} is missing. Run npm run build.`);
    const child = utilityProcess.fork(path, [], { stdio: "pipe", serviceName: "Azure DevOps sync" });
    log.info(`Azure DevOps sync started (pid ${child.pid})`);
    if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => log.info(`azure devops: ${l}`));
    if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => log.warn(`azure devops: ${l}`));
    return child;
  },
  forkHost: forkPullRead,
  readSettings: () => settingsStore.current,
  reviewFolders,
  fetch,
  log: { info: (text) => log.info(text), warn: (text) => log.warn(text), error: withLoggedId },
});

/** The GitHub feature: the CLI's sign-in, the sync process and what it read of the repositories you track (2054). */
const gitHub = new GitHub({
  profile: app.getPath("userData"),
  settings: () => {
    const { gitHub: on, trackedRepositories } = settingsStore.current;
    return { gitHub: on, tracked: trackedRepositories };
  },
  token: cliToken,
  forkSync: () => {
    const path = gitHubSyncPath(root, app.isPackaged ? process.resourcesPath : null);
    if (!existsSync(path)) throw new Error(`The GitHub sync is not built: ${path} is missing. Run npm run build.`);
    const child = utilityProcess.fork(path, [], { stdio: "pipe", serviceName: "GitHub sync" });
    log.info(`GitHub sync started (pid ${child.pid})`);
    if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => log.info(`github: ${l}`));
    if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => log.warn(`github: ${l}`));
    return child;
  },
  forkHost: forkPullRead,
  readSettings: () => settingsStore.current,
  reviewFolders,
  fetch,
  onChange: (state, added) => {
    if (state.state === "on" && state.error) log.warn(`github: ${state.error}`);
    tellReviews();
    void merges.look("github");
    tellLandings("github", (state.state === "on" && state.read?.at) || null);
    const { discussions, builds } = waitsOnGitHub(state);
    entries.onDiscussions(discussions, added, "gitHub");
    entries.onBuilds(builds, "gitHub");
    win?.webContents.send("github:changed", state);
    if (state.state === "on" && state.read && state.error === null) issueWrites.goOut();
  },
  onComments: tellComments,
  onMergeFailed: (why) => reportError("Your merge on GitHub", why),
  log: { info: (text) => log.info(text), warn: (text) => log.warn(text), error: withLoggedId },
});

const hosts = bothHosts({ devOps, gitHub });

/** What you send to issues on GitHub, which waits here while there is no network (plan GH11). */
const issueWrites = new IssueWrites({
  profile: app.getPath("userData"),
  gitHub,
  onWaiting: () => tellWaiting(),
  log: { info: (text) => log.info(text), warn: (text) => log.warn(text), error: withLoggedId },
});
/** What review skills found in the pull requests you review (plan RV2). */
const pullFindings = new PullFindings({
  file: join(app.getPath("userData"), "pull-findings.json"),
  folderOf: appFolderOf,
  skillOf: (id) => sessions?.list().find((s) => s.id === id)?.skill ?? null,
  hasSkill: (folder, name) => hasSkill(homedir(), folder, name),
  listed: () => {
    const [azure, onGitHub] = [devOps.state(), gitHub.state()];
    const read = onGitHub.state === "on" ? onGitHub.read : null;
    return {
      azure:
        azure.state === "synced"
          ? {
              pulls: azure.pulls,
              mayMiss: (key) => azure.kept === true || azure.failures.some((f) => key.startsWith(`${f.organization}/`)),
            }
          : null,
      // GitHub doesn't always say which repository it left out.
      github: read && { pulls: read.open, mayMiss: () => read.missing.length > 0 },
    };
  },
  onChange: (reports) => win?.webContents.send(PULLS_FINDINGS_CHANGED, reports),
  foundTwice: (findings, comments) =>
    foundTwice(findings, comments, (request, parse) => askHost(planHostOf("Claude's comparison"), request, parse)),
  log,
});
const lastSkills = new LastSkills(join(app.getPath("userData"), "pull-skills.json"));
const items = bothItems(devOps, gitHub, issueWrites);

/** What to do to the work items of the sessions whose pull requests opened or were merged (plan DO16). */
const follows = new Follows({
  file: join(app.getPath("userData"), "pull-follows.json"),
  sessions: () => sessions?.list() ?? null,
  branchOf: (s) => sessionBranch(s, sessions?.claudeSession(s.id) ?? null, PROJECTS_ROOT),
  asks: () => settingsStore.current.followPulls,
  follow: (item, ask) => devOps.follow(item, ask),
  endOf: (pull) => devOps.endOf(pull),
  onChange: (offers) => win?.webContents.send(FOLLOWS_CHANGED, offers),
  log,
});
/** Which sessions had the pull request of their branch merged (issue 2656). */
const merges = new SessionMerges({
  file: join(app.getPath("userData"), "session-merges.json"),
  sessions: () => sessions?.list() ?? [],
  branchOf: (s) => sessionBranch(s, sessions?.claudeSession(s.id) ?? null, PROJECTS_ROOT),
  pulls: branchPulls,
  onChange: () => sessions?.noteMerges(),
  log,
});
/**
 * Tells the review sessions what a read of either host brought: pushes, first reads and pull requests that ended. A new
 * first read may also have what a review skill found.
 */
function tellReviews(): void {
  void pullFindings.compare();
  sessions?.tellPushes();
  sessions?.tellFirstReads();
  sessions?.noteEnds(hosts.readAt, hosts.endOf, hosts.unpushed);
}
/** Tells the window and Needs you of the reviewers' new comments; `added` are those a read just found. */
function tellComments(added: NewComment[]): void {
  const comments = hosts.comments();
  win?.webContents.send(PULLS_COMMENTS_CHANGED, comments);
  entries.onComments(comments, added);
}
/** Has each Landing say which pull requests are open there, as of the read at `at`. */
function tellLandings(host: LandingHost, at: string | null): void {
  landings
    .pullsChanged(host, at)
    .catch(showFailure("MoonVane can't keep which pull requests ended", "keeping which pull requests ended"));
}
devOps.onChange((inbox, added) => {
  void follows.look(inbox);
  void merges.look("azure");
  tellLandings("azure", inbox.state === "synced" && !inbox.kept ? inbox.at : null);
  tellReviews();
  win?.webContents.send(PULLS_CHANGED, inbox);
  // An empty list still changed the comments: opening a pull request saw some.
  if (added) tellComments(added);
});
devOps.onWork((work) => win?.webContents.send(WORK_CHANGED, work));
devOps.onDiscussions((discussions, added) => {
  win?.webContents.send(DISCUSSIONS_CHANGED, discussions);
  entries.onDiscussions(discussions, added);
});
/** Tells the window what waits to go out to either host. */
function tellWaiting(): void {
  const { waits, lost } = items.waiting();
  win?.webContents.send(OUTBOX_CHANGED, waits);
  if (lost !== null) log.warn(`what waits to go out can't all be shown: ${String(lost)}`);
}
devOps.onWaiting(tellWaiting);
const enrichBuilds = (builds: Builds) =>
  buildsWithSessions(builds, sessions?.list() ?? [], (s) =>
    branchOfSession(s, sessions?.claudeSession(s.id) ?? null, PROJECTS_ROOT),
  );
let buildSeq = 0;
devOps.onBuilds((builds) => {
  const seq = ++buildSeq;
  void enrichBuilds(builds)
    .catch(() => builds)
    .then((enriched) => {
      if (seq !== buildSeq) return;
      win?.webContents.send(BUILDS_CHANGED, enriched);
      entries.onBuilds(enriched);
    });
});

const setMenu = (): void => windows.setMenu();

function cannotStart(err: unknown): void {
  const id = log.error("starting MoonVane", err);
  reportError("MoonVane could not start", withErrorId(err instanceof Error ? err.message : String(err), id), {
    fatal: true,
  });
  app.quit();
}

/** Goes on with the session hosts of the last MoonVane, which quit for this build or crashed. */
async function comeToHosts(): Promise<void> {
  try {
    const stuck = ({ pid }: LeftHost, err: unknown) =>
      log.error(`the session host that the last MoonVane left (pid ${pid}) doesn't answer, so it is ended`, err);
    await leftHosts.come(({ host, sessions: running }, runs) => {
      log.info(`goes on with ${running.length} sessions in the host the last MoonVane left (pid ${host.pid})`);
      sessionPool?.adopt(host, running, runs);
    }, stuck);
  } catch (err) {
    showFailure("MoonVane can't go on with the sessions of its last run", "reading left-hosts.json")(err);
  }
}

/**
 * Brings back the sessions of the last run, and starts one in `launchDir`. Resolves once each has started or failed.
 * With none back (including a clean install) the window opens on Home, so a session can be started from there.
 */
async function bringSessionsBack(all: Sessions, launchDir: string | null): Promise<void> {
  await comeToHosts();
  // You quit before that: the hosts it hasn't come to are the next launch's, so nothing of the last run is ended.
  if (quitting) return;
  // Before a session comes back, or two Claude Codes would work in it.
  await leftRunning
    .end(sessionPool?.pids)
    .then((pids) => {
      if (pids.length > 0) log.info(`ended what the last run left running (pid ${pids.join(", ")})`);
    })
    .catch(
      showFailure("MoonVane can't end what its last run left running", "ending what session-processes.json lists"),
    );
  const { failures, quitAt } = await workspaceStore.restore(all, {
    dir: launchDir,
    baseDir: process.env.INIT_CWD ?? process.cwd(),
  });
  listed();
  sessionPool?.hearAdopted();
  const list = await failures;
  // Quitting stops the sessions still starting: that is no failure to show.
  const open = all.list();
  const banner = launchBanner(list, {
    running: open.some((s) => s.state === "running"),
    nameOf: (id) => (open.some((s) => s.id === id) ? sessionMeta(id).sessionName : null),
  });
  if (banner && !quitting) errorBanners.push(banner.title, banner.detail, banner.each);
  void wakes.opened(quitAt);
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // Every window, frame and screen shares the default session: what isn't on the list is refused.
  session.defaultSession.setPermissionRequestHandler((_w, permission, done, d) =>
    done(allowsPermission(permission, d.requestingUrl)),
  );
  session.defaultSession.setPermissionCheckHandler((_w, permission, _origin, d) =>
    allowsPermission(permission, d.requestingUrl ?? ""),
  );
  const ipc = {
    on: (channel: string, listener: (e: IpcMainEvent, ...args: unknown[]) => void) => ipcMain.on(channel, listener),
    handle: (channel: string, listener: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
      ipcMain.handle(channel, async (e, ...args: unknown[]) => {
        await sessionsListed;
        return listener(e, ...args);
      }),
  };
  ipcMain.on(DRAWING_FRAMES, (e, ms: unknown) => {
    if (fromPage(e, PAGE_URL)) return drawingGuard.frames(typeof ms === "number" ? ms : null);
    log.warn(`refused ${DRAWING_FRAMES} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  ipcMain.on(PERFORMANCE_SLOW, (e, ms: unknown, busyMs: unknown, doing: unknown) => {
    const moment = fromPage(e, PAGE_URL) ? slowMomentOf(ms, busyMs, doing) : null;
    if (moment) recorder.slow(moment);
    else log.warn(`refused ${PERFORMANCE_SLOW} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  ipcMain.on(WINDOW_DRAWN, (e) => {
    if (fromPage(e, PAGE_URL)) return drawn();
    log.warn(`refused ${WINDOW_DRAWN} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  recorder.start();
  mainWatch.start();
  serveSettings({
    ipcMain: ipc,
    fromSettings,
    settingsStore,
    repositories,
    revealLogs: () => shell.showItemInFolder(log.path),
    showAbout: () => app.showAboutPanel(),
    writeDiagnostics,
    pickRepoCheckout: async () => {
      const options: OpenDialogOptions = {
        title: "Choose local checkout folder",
        properties: ["openDirectory"],
      };
      const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
  });
  serveDevOps({
    ipcMain: ipc,
    fromSettings,
    devOps,
  });
  serveGitHub({ ipcMain: ipc, fromSettings, gitHub, settings: settingsStore });
  serveClaudeAccount({
    ipcMain: ipc,
    fromSettings,
    claudeAccount,
    checkLogin: () => checkClaudeAccount(buildSdkEnv(process.env, ownClaude())),
    connectors: () => countConnectors(buildSdkEnv(process.env, ownClaude())),
  });
  const run = runClaude(() => buildSdkEnv(process.env, ownClaude()));
  serveServers({
    ipcMain: ipc,
    fromSettings,
    servers: new ClaudeServers({
      run,
      shellPath,
      folders: () => settingsStore.projects(),
      open: () => sessions?.list().map((s) => s.cwd) ?? [],
    }),
    antigravityServers: new AntigravityServers({
      shellPath,
      folders: () => settingsStore.projects(),
      open: () => sessions?.list().map((s) => s.cwd) ?? [],
    }),
    plugins: new ClaudePlugins(run),
  });
  serveOwnServer({ ipcMain: ipc, fromSettings, server, terminals, home: app.getPath("home") });
  servePhone({ ipcMain: ipc, fromSettings, link: phoneLink, openExternal: (url) => shell.openExternal(url) });
  setMenu();
  servePage(join(root, "dist", "renderer"));
  const argv = process.argv.slice(app.isPackaged ? 1 : 2);
  try {
    const host = sessionHostPath();
    load(
      firstRun,
      "setup.json",
      "MoonVane can't tell whether it is set up",
      "Open the setup from ⌘K, with Set up MoonVane, if you want it.",
    );
    // Before a session starts: its prompt gives the templates you used last the room.
    load(
      templateUses,
      "template-uses.json",
      "MoonVane can't read when you last used your templates",
      "Each counts as never used until you use it again.",
    );
    // Settings, key map, plans and earlier history live in separate files; loading them together before devOps or
    // sessions start preserves ordering while cutting startup latency.
    await Promise.all([
      // The desktop entry too: a desktop looks it up when the window opens.
      settingsStore.loadSettings().then(applyLauncher),
      settingsStore.followKeyMap(),
      phones.load().catch((err: unknown) => {
        const id = log.error("reading phones.json", err);
        reportError(
          "MoonVane can't read your paired phones",
          withErrorId(`Pair them again in Settings › Phone. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      phoneMessages.load().catch((err: unknown) => {
        const id = log.error("reading phone-messages.json", err);
        reportError(
          "MoonVane can't read what you wrote on your phone",
          withErrorId(`Claude won't get it. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      waitingMessages.load().catch((err: unknown) => {
        const id = log.error("reading waiting-messages.json", err);
        reportError(
          "MoonVane can't read the messages that waited",
          withErrorId(`They don't come back. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      reviewPoints.load().catch((err: unknown) => {
        const id = log.error("reading review-points.json", err);
        reportError(
          "MoonVane can't read where your reviews start from",
          withErrorId(`They start over. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      claudeAccount.load(),
      always.load(),
      plans.load().catch((err: unknown) => {
        const id = log.error("reading plans.json", err);
        reportError(
          "MoonVane can't read its plan runs",
          withErrorId(err instanceof Error ? err.message : String(err), id),
        );
      }),
      needsYou.loadHistory(Date.now()).catch((err: unknown) => {
        const id = log.error("reading needs-you-history.json", err);
        reportError(
          "MoonVane can't read Needs you's history",
          withErrorId(`${err instanceof Error ? err.message : String(err)}\n\nIt starts a new one.`, id),
        );
      }),
    ]);
    // The page loads in a process of its own while the rest is set up here. Nothing it asks for is answered before that.
    const page = createWindow(PAGE_URL);
    win = page;
    // Made hidden once the window has its page, when Status ring is on, so the first click shows a page that has loaded.
    // Not once it is drawn: what drives the app from outside, as the smoke tests do, can quit it then, in the middle of
    // making this window, and Electron crashes.
    page.webContents.once("did-finish-load", () => {
      if (settingsStore.current.statusRing) panel ??= createPanel();
    });
    // A page that never says so must not keep the sessions waiting.
    setTimeout(drawn, DRAWN_BY_MS);
    // Tailscale answering slowly, or not at all, is no reason to keep the window from opening.
    phoneLink
      .start(settingsStore.current.phone)
      .catch((err: unknown) => log.error("taking back the phone's address", err));
    loadCoordinators();
    load(
      tourMarks,
      "tour.json",
      "MoonVane can't read what the Tour marks",
      "Every feature counts as not tried until you use it again.",
    );
    load(
      lastSkills,
      "pull-skills.json",
      "MoonVane can't read which review skills you used",
      "The Reviews panel lists them by name until you start one.",
    );
    load(
      newerBuilds,
      "newer-build.json",
      "MoonVane can't read which newer build you turned down",
      "It may tell you of that one again.",
    );
    lookForNewerBuild();
    setInterval(lookForNewerBuild, NEWER_BUILD_EVERY_MS);
    load(
      landsOnFile,
      "lands-on.json",
      "MoonVane can't read where your branches land",
      "Each counts as landing on the default branch until you pick another under Lands on again.",
    );
    // Before any session comes back: a queued one wants its branch.
    worktrees
      .clearUnfinished()
      .catch(
        showFailure(
          "MoonVane can't clear up a start that was cut off",
          "clearing worktrees that a start left half made",
        ),
      );
    void devOps.start();
    void Promise.all([gitHub.load(), issueWrites.load()]).then(() => gitHub.follow());
    const { all, early } = sessionsFor(host, vcPassThrough(argv));
    sessions = all;
    const pendingOpenFiles = openFiles.ready();
    const launchDir = projectDir(argv) ?? pendingOpenFiles.shift() ?? null;
    if (launchDir) knownFolders.hand([launchDir]);
    const back = bringSessionsBack(all, launchDir);
    back.catch(cannotStart);
    void sessionsListed.then(() => server.turn(settingsStore.current.serverAddress));
    // Once the window has something to show, as each brings it forward.
    page.once("ready-to-show", () => {
      for (const extraDir of pendingOpenFiles) if (extraDir !== launchDir) openFolderInSession(extraDir);
    });
    // Their rows are no reason to keep the window from opening.
    cloudSessions
      .read()
      // A look that fails is its own trouble, with the rows there.
      .then(() => void cloudWatch.look())
      .catch((err: unknown) => {
        const id = log.error("reading the cloud sessions", err);
        const why = err instanceof Error ? err.message : String(err);
        reportError(
          "MoonVane can't show its cloud sessions",
          withErrorId(`Their rows are missing from the sidebar. ${why}`, id),
        );
      });
    const isPage = (e: IpcMainEvent | IpcMainInvokeEvent) => fromPage(e, PAGE_URL);
    const reviewPullOf = ({ pull }: PullSession): ReviewPull => {
      const { organization, project, repositoryId, id, title, repository, source, me } = pull;
      return { organization, project, repositoryId, id, title, repository, source, me };
    };
    const showStart = ({ id, ready }: { id: string; ready: Promise<void> }, what: string) => {
      const failed = showFailure(`Claude couldn't start ${what}`, `starting session ${id}`);
      // Archived or quit while it started: that is no failure to show.
      ready.catch((err: unknown) => quitting || !all.list().some((s) => s.id === id) || failed(err));
      return id;
    };
    const startReview = (found: PullSession, resume: string | null, provider?: ProviderId) =>
      showStart(
        all.review(found.cwd, reviewPullOf(found), found.checkout, resume, provider),
        `in the review of ${numberOf(found.pull)}`,
      );
    const checkoutIn = (repository: string) =>
      new Map(Object.entries(settingsStore.current.repoCheckouts)).get(repository) ?? null;
    const skillReviews = new SkillReviews({
      home: homedir(),
      pulls: () => {
        const [azure, onGitHub] = [devOps.state(), gitHub.state()];
        return [
          ...(azure.state === "synced" ? azure.pulls : []),
          ...((onGitHub.state === "on" && onGitHub.read?.open) || []),
        ];
      },
      checkoutOf: checkoutIn,
      workedIn: lastWorkedIn,
      isTeammates: hosts.isTeammates,
      mayRead: hosts.mayRead,
      start: (folder, skill, message) => showStart(all.startSkill(folder, skill, message), skill.name),
      last: lastSkills,
      notKept: showFailure("MoonVane can't keep which review skill you used last", "writing pull-skills.json"),
    });
    const scheduleAsks = (ask: ScheduleAsk) =>
      trustAskOf(ask, worktreeRepository(worktreesDir(), ask.folder), settingsStore.current.trustedFolders);
    const sessionsApi = serveSessions({
      scheduleTrust: (at, { id, folder }) => {
        // As it is now: you may have forgotten its folder while the run got its worktree.
        const its = scheduler?.all().list.find((one) => one.id === id);
        return its ? trustedIn(at, { ...its, folder }, scheduleAsks({ ...its, folder })) : null;
      },
      ipcMain: ipc,
      handle,
      fromPage: isPage,
      fromPanel,
      makeChannel: () => new MessageChannelMain(),
      sessions,
      server,
      comeHome: async (id) => {
        const { isTeammates } = hosts;
        const here = await bringHome(id, { server, worktrees, sessions: all, workedIn: lastWorkedIn, isTeammates });
        return showStart(here, "in the session that came home from your server");
      },
      coordinators,
      limits,
      landings,
      words,
      worktrees,
      workedIn,
      workspaceStore,
      cloudSessions,
      cloudWatch,
      originBranches,
      cloudPulls: {
        draft: (its, change) =>
          draftPull(its, (request, parse) => askHost(planHostOf("Claude's pull request"), request, parse), change),
        open: (its, text) => openAzurePull(devOps, its, text),
      },
      knownFolders,
      templates: {
        library: libraryDir(),
        changed: () => win?.webContents.send(TEMPLATES_CHANGED),
        trusted: () => settingsStore.current.trustedFolders,
        keepTrust: (held) => settingsStore.keepTrust(held),
        drafts: {
          dir: templateDraftsDir(),
          trash: (path) => shell.trashItem(path),
          changed: () => {
            templateDraftsChanged();
            shelves.draftsChanged();
          },
        },
        dirOf: (at) => shelves.dirOf(at),
      },
      isTeammates: hosts.isTeammates,
      earlyStarts: early,
      reviewedIn: hosts.reviewedIn,
      reopenReview: (key, resume, provider) => {
        // An open one still keeps its drafts once the pull request has left the inbox, where there is none to start.
        const open = all.reviewOf(key);
        if (open) return open;
        if (!hosts.readAt(key))
          throw new Error(
            hostOfKey(key)
              ? "MoonVane hasn't read your pull requests on GitHub yet."
              : "Azure DevOps hasn't synced your pull requests yet.",
          );
        const found = hosts.review(key);
        if (!found) throw new Error("Settings › Accounts has Claude read no code in its repository.");
        return startReview(found, resume, provider);
      },
      reviews,
      skillReviews,
      looked,
      forecasts,
      waitingMessages: {
        of: (link) => waitingMessages.of(link),
        keep(...kept) {
          waitingMessages.keep(...kept);
          moves.look();
        },
      },
      quitAsk,
      plans,
      savedPlans,
      drafts,
      flushNeedsYou: (id) => needsYou.flush(QUIT_FLUSH_MS, id),
      pickFolder: async (title) => {
        const options: OpenDialogOptions = {
          title,
          properties: ["openDirectory", "createDirectory"],
        };
        const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        return r.canceled ? null : (r.filePaths[0] ?? null);
      },
      controlWindow: (action) => windows.controlMainWindow(action),
      openExternal: (url) => shell.openExternal(url),
      keepPageStorage: () => session.defaultSession.flushStorageData(),
      settings: {
        openAt: () => settingsStore.current.openAt,
        notifications: () => settingsStore.current.notifications,
        dockBadge: () => settingsStore.current.dockBadge,
        archivedSessions: () => settingsStore.current.archivedSessions,
        toggleTheme: () => settingsStore.toggleTheme(),
        defaultMode: (cwd) => settingsStore.defaultMode(cwd),
        archivePastSession: (id, archived) => settingsStore.archivePastSession(id, archived),
        readDiscussions: () => settingsStore.current.readDiscussions,
        itemFolder: (item) => settingsStore.itemFolder(item),
        rememberItemFolder: (item, folder) => settingsStore.rememberItemFolder(item, folder),
        startsInWorktree: (folder) => settingsStore.startsInWorktree(folder),
        checkoutOf: checkoutIn,
        defaultProvider: () => settingsStore.current.defaultProvider,
      },
      sessionHostPath,
      home: app.getPath("home"),
      homedir: homedir(),
      env: process.env,
      platform: process.platform,
      packaged: app.isPackaged,
      notificationsSupported: () => Notification.isSupported(),
      signIn,
      claudeModels: () => claudeModels.get(),
      log,
    });
    pushSetupChecks = () => {
      if (win && !win.isDestroyed()) win.webContents.send(SETUP_CHECKS_CHANGED, sessionsApi.currentSetupChecks());
    };
    invalidateModelLabel = () => sessionsApi.invalidateModelLabel();
    heardMaking = sessionsApi.heardMaking;
    const schedules = new Scheduler({
      file: join(app.getPath("userData"), "schedules.json"),
      crypt: safeStorage,
      canKeep: () => safeStorage.isAsyncEncryptionAvailable(),
      isSafe: (encrypted) => byKeychain(encrypted, process.platform),
      defaultProvider: () => settingsStore.current.defaultProvider,
      start: async (schedule) => {
        const run = showStart(await sessionsApi.startScheduled(schedule), "in a scheduled session");
        return sessionsApi.putAwayRuns(schedule.id, run, {
          hasCard: (session) => needsYou.waitsIn(session),
          onFailed: (session, err) =>
            showFailure(
              "An earlier run of a scheduled session couldn't go to History",
              `archiving session ${session}`,
            )(err),
        });
      },
      goes: (id) => all.scheduleGoes(id, (session) => needsYou.waitsIn(session)),
      fullUntil: () => limits.fullUntil(),
      onChange: () => {
        if (win && !win.isDestroyed()) win.webContents.send(SCHEDULES_CHANGED, schedules.all());
      },
      onError: (what, detail, err) => reportError(what, withErrorId(detail, log.error(what, err))),
    });
    scheduler = schedules;
    const { loaded } = serveSchedules({
      ...{ handle, scheduler: schedules, check: sessionsApi.checkSchedule },
      trust: scheduleAsks,
    });
    // Once the sessions are back: one of them can be a run that still waits for the user.
    void Promise.all([back, loaded]).then(() => {
      const look = () => {
        // One that is due as MoonVane waits to quit runs at the next launch.
        if (!quitting && !quitAsk.waits) void schedules.look();
      };
      look();
      setInterval(look, LOOK_EVERY_MS);
    });
    serveNeedsYou({
      ipcMain: ipc,
      fromPage: isPage,
      fromPanel,
      needsYou,
      entries,
      queueOrder: () => settingsStore.current.queueOrder,
      hidePanel: () => panel?.hide(),
      jumpTo,
      log,
    });
    serveUsage({
      handle,
      settings: {
        usageWarning: () => settingsStore.current.usageWarning,
        handoffAt: () => settingsStore.current.handoffAt,
        workingSpinner: () => settingsStore.current.workingSpinner,
        codeLook: () => codeLookOf(settingsStore.current),
        vimKeys: () => settingsStore.vimKeys(),
      },
      spend,
    });
    serveErrors({
      handle,
      errorBanners,
      ipcMain: ipc,
      fromOurs: (e) => isPage(e) || fromPanel(e),
      log,
    });
    serveFeedback({
      ipcMain: ipc,
      handle,
      fromPage: isPage,
      openFeedback: () => void openFeedback(),
      feedbackDir,
      home: homedir(),
      version: versionText,
      diagnostics: async () =>
        diagnostics(
          currentVersions(),
          sessions?.list() ?? [],
          await usageSummary(),
          app.getPath("logs"),
          await readFile(log.path, "utf8"),
        ),
      log,
    });
    serveSprint({ handle, devOps, settings: settingsStore });
    servePipelines({ handle, devOps, gitHub, seen: () => whenSeen(win) });
    appPages = new AppPages({
      session: session.fromPartition(PANE_PARTITION),
      createView: (options) => new WebContentsView(options),
      window: () => win,
      platform: process.platform,
      menuKeys: () =>
        (Menu.getApplicationMenu()?.items ?? [])
          .flatMap((item) => item.submenu?.items ?? [])
          .flatMap((item) => item.accelerator ?? []),
      onPage: (id, page) => win?.webContents.send(APP_PAGE_CHANGED, id, page),
      log,
    });
    app.on("login", appPages.onLogin);
    serveApp({
      handle,
      servers: appServers,
      pages: appPages,
      folderOf: appFolderOf,
    });
    handle(OTHER_APP, (id) => otherApps.of(String(id)));
    handle(OTHER_APP_STOP, (id) => otherApps.end(String(id)));
    handle(OTHER_APP_CLOSE, (id) => {
      otherApps.close(String(id));
      claudesOtherApps.endShares(String(id));
    });
    handle(OTHER_APP_SHARE, (id) => claudesOtherApps.share(String(id)));
    serveTerminal({ handle, terminals, folderOf: appFolderOf });
    const shelves = serveTemplates({
      handle,
      library: libraryDir(),
      projects: () => settingsStore.projectFolders(),
      worktrees: worktreesDir(),
      trusted: () => settingsStore.current.trustedFolders,
      keepTrust: (held) => settingsStore.keepTrust(held),
      untold: () => settingsStore.current.untoldTemplates,
      changeUntold: (change) => settingsStore.changeUntoldTemplates(change),
      uses: templateUses,
      trash: (path) => shell.trashItem(path),
      folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
      hand: (folders) => knownFolders.hand(folders),
      drafts: { dir: templateDraftsDir(), changed: templateDraftsChanged },
      changed: () => win?.webContents.send(TEMPLATES_CHANGED),
      failed: showFailure("MoonVane can't follow a folder of templates", "following a shelf of templates"),
    });
    handle(SETUP_WELCOME, () => firstRun.welcome());
    handle(SETUP_DONE, () => firstRun.done());
    handle(SETUP_TOOLS, () => findTools(computer));
    handle(SETUP_SIGN_IN, (tool) => openSignIn(tool, { ...computer, platform: process.platform, temp: tmpdir() }));
    handle(PROVIDERS_STATUS, () => providersStatus({ ...computer, signIn }));
    handle(TOUR_MARKS, () => tourMarks.now());
    handle(TOUR_TRIED, (id) => tourMarks.tried(id));
    handle(TOUR_CLOSED, (ids) => tourMarks.closed(ids));
    handle(TOUR_FORGET, () => tourMarks.forget());
    handle(NEWER_BUILD, () => newerBuilds.now());
    handle(NEWER_BUILD_NOT_THIS, (commit) => newerBuilds.turnDown(commit));
    handle(WORK_GET, () => devOps.workState());
    handle(WORK_READ, () => {
      gitHub.readNow();
      return devOps.readMyWorkNow();
    });
    handle(WORK_STAND_UP, (since?: unknown) => {
      if (since !== undefined && (typeof since !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(since))) {
        throw new Error("A stand-up start date must be YYYY-MM-DD");
      }
      return devOps.standUp(new Date(), sessionsApi.workedInSince, since, (day) => gitHub.standUp(day));
    });
    handle(DISCUSSIONS_GET, () => devOps.discussionsState());
    handle(BUILDS_GET, () => enrichBuilds(devOps.buildsState()));
    handle(DISCUSSIONS_READ, () => {
      gitHub.readNow();
      return devOps.readDiscussionsNow();
    });
    handle(DISCUSSIONS_SET_ASIDE, (asked) => {
      const what = setAsideOf(asked);
      return isIssue(what) ? gitHub.setAside(what) : devOps.setAside(what);
    });
    handle(OUTBOX_GET, () => {
      const { waits, lost } = items.waiting();
      if (lost === null) return waits;
      // The window shows why, beside what can be read.
      tellWaiting();
      throw lost;
    });
    handle(OUTBOX_DROP, (key) => items.drop(String(key)));
    handle(OUTBOX_SEND, (key) => items.sendHeld(String(key)));
    handle(ITEM_KNOWN, (item) => items.known(workItemKeyOf(item)));
    handle(ITEM_READ, (item) => items.read(workItemKeyOf(item)));
    handle(ITEM_SPLIT, (item) => {
      const { team, readDiscussions } = settingsStore.current;
      return items.split(workItemKeyOf(item), team, readDiscussions);
    });
    handle(ITEM_CHECK, (check) => {
      const { pull, criteria } = criteriaToCheck(check);
      return devOps.checkCriteria(workItemKeyOf(check), pull, criteria);
    });
    handle(ITEM_HISTORY, (item) => devOps.history(workItemKeyOf(item), beforeOf(item)));
    handle(ITEM_DRAFT, (ask) =>
      items.draft(
        workItemKeyOf(ask),
        typeof ask === "object" && ask !== null && "anyway" in ask && ask.anyway === true,
      ),
    );
    handle(ITEM_SUM_UP, (ask) => items.sumUp(workItemKeyOf(ask), upToOf(ask)));
    handle(ITEM_ORGANIZATIONS, () => devOps.organizations());
    handle(SEARCH_FIND, (search) => devOps.findItems(searchOf(search)));
    handle(SEARCH_ISSUES, (search) => gitHub.findIssues(searchOf(search), pageOf(search), withinOf(search)));
    handle(SEARCH_MORE, (more) => devOps.moreItems(moreOf(more)));
    handle(ITEM_PICTURE, (picture) => {
      const { organization, src } = pictureOf(picture);
      return items.picture(organization, src);
    });
    handle(ITEM_COMMENT, (ask) => items.comment(workItemKeyOf(ask), replyToOf(ask)));
    handle(ITEM_STATES, (key) => items.states(workItemKeyOf(key)));
    handle(ITEM_SPRINTS, (key) => items.sprints(workItemKeyOf(key)));
    handle(ITEM_TEAMMATES, (item) => items.teammates(workItemKeyOf(item)));
    handle(ITEM_PEOPLE, (item) => items.people(workItemKeyOf(item)));
    handle(ITEM_LINKABLES, (ask) => items.linkables(workItemKeyOf(ask), linkAskOf(ask)));
    handle(ITEM_EDIT, (ask) => items.change(workItemKeyOf(ask), editOf(ask)));
    handle(ITEM_CREATE_TASKS, (ask) => items.createTasks(workItemKeyOf(ask), newTasksOf(ask)));
    handle(ITEM_LINK, (ask) => devOps.link(workItemKeyOf(ask), linkedPullOf(ask)));
    handle(FOLLOWS_GET, () => follows.current());
    handle(FOLLOWS_ANSWER, (answer) => follows.answer(followAnswerOf(answer)));
    handle(ITEM_MOVE, async (ask) => {
      const moved = await items.change(workItemKeyOf(ask), moveOf(ask));
      // An offer that waits has the item as it was before.
      if (moved.state === "changed") void follows.look(devOps.state(), true);
      return moved;
    });
    servePulls({
      handle,
      devOps,
      gitHub,
      comments: hosts.comments,
      findings: () => pullFindings.all(),
      skills: skillReviews,
      startReview: (found) => startReview(found, null),
      startOwn: (found) => {
        const started = all.own(found.cwd, reviewPullOf(found), found.checkout);
        // One that runs there already becomes the pull request's, where other calls can be allowed.
        sendAlways(all, started.id);
        return showStart(started, `on your pull request ${numberOf(found.pull)}`);
      },
      reviewSent: (pull) => all.reviewSent(pull),
      leftPull: (pull) => all.leftPull(pull),
      keepPageStorage: () => session.defaultSession.flushStorageData(),
      repoFileLink: (repoKey, path, line) => settingsStore.repoFileLink(repoKey, path, line),
      repoCheckouts: () => settingsStore.current.repoCheckouts,
      branchPulls,
      sessionFolder: (id) => {
        const s = sessions?.list().find((entry) => entry.id === id);
        if (!s || s.pull || s.own || s.coordinator || s.readOnly || s.state === "queued") return null;
        return { cwd: s.cwd, ...(s.item?.title ? { title: s.item.title } : {}) };
      },
      openExternal: (url) => shell.openExternal(url),
    });
    // Auto follows the system's appearance while the theme is System.
    nativeTheme.on("updated", () => {
      alerts.onThemeUpdated();
      void applyLauncher();
    });
    applyJump();
    alerts.onSettingsChanged();
    applyStatusRing();
    void refreshDockMenu();
  } catch (err) {
    cannotStart(err);
  }
});
