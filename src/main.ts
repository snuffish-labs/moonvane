// Klådler: an Electron window around vc. The main process runs each session as vc's session host in a
// utilityProcess in a project folder (src/sessions.ts), serves vc's page itself, and follows each session's cards over
// its process's port so that they reach the user as notifications while the window is hidden, minimised or behind
// another app.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir, release } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { SyncFailure } from "@kladler/azure-devops/protocol";
import type {
  Answer,
  FirstRead,
  FirstReadRequest,
  PullAskReply,
  PullAskRequest,
  PushRead,
  QuestionAsk,
  ThreadSuggestion,
} from "@kladler/core";
import {
  buildSdkEnv,
  claudeSources,
  defaultModel,
  findTranscript,
  historyPreview,
  listHistory,
  loadToken,
  recentFolders,
  SESSION_ID,
  searchHistory,
  sessionTitle,
} from "@kladler/core";
import type { MainMsg, StoredSession } from "@kladler/core/protocol";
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
  MessageChannelMain,
  Notification,
  nativeImage,
  nativeTheme,
  type OpenDialogOptions,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
} from "electron";
import { answerMsgOf, type Closing, hostMsgOf } from "./card-watcher.js";
import { answerFor, noticeFor, summaryOf, trayEntries } from "./cards.js";
import {
  claudeChangeOf,
  readClaudeDefaults,
  readDefaultMode,
  readProjectOverrides,
  writeClaudeDefault,
} from "./claude-settings.js";
import { authHeader, signInFile, signInOf, whoAmI } from "./devops-account.js";
import {
  addedComments,
  allSeen,
  commentsKey,
  type NewComment,
  newComments,
  readSeenComments,
  type SeenComments,
  writeSeenComments,
} from "./devops-comments.js";
import { type PushRange, pullDiff, rangeOf } from "./devops-diff.js";
import { type GroupedPull, groupPulls, readSeen, reviewedHead, writeSeen } from "./devops-inbox.js";
import { isLatestPush, pullIterations } from "./devops-iterations.js";
import { PostError, type PostOutcome, postOf, postReply, postReReview, postReview, readReply } from "./devops-post.js";
import { DevOpsSync, type Synced } from "./devops-sync.js";
import { pullThreads } from "./devops-threads.js";
import { diagnostics, type Versions } from "./diagnostics.js";
import { blobLines, cacheRepo, hunkOf } from "./diff.js";
import { dockIconFile, dockState } from "./dock-state.js";
import { redact } from "./feedback.js";
import { FEEDBACK_REPO, fileIssue, ghToken, sendFeedback } from "./feedback-issue.js";
import { askOf, FirstReads, pullAskReplyOf, replyOf } from "./first-reads.js";
import { afterPhase, contextTokens, Handoffs } from "./handoffs.js";
import { askHost, type Host, type HostProcess } from "./host-ask.js";
import type {
  DevOpsState,
  DevOpsSyncNote,
  Inbox,
  InboxPull,
  PastDecision,
  PastScreen,
  PastSession,
  Project,
  SettingsSnapshot,
} from "./ipc.js";
import {
  DEFAULT_KEY_MAP,
  KEY_ROWS,
  type KeyMap,
  readKeyMap,
  rebind,
  type VimKeys,
  watchKeyMap,
  writeKeyMap,
} from "./key-map.js";
import { type LineLog, openLineLog, openLog, shownWith, withErrorId } from "./log.js";
import { setAutostart } from "./login-item.js";
import { NeedsYou, type Waiting } from "./needs-you.js";
import { needsYouHistory, resolutionOf } from "./needs-you-history.js";
import { inboxRepos, neverReadChange, readable } from "./never-read.js";
import { readOpenSessions, writeOpenSessions } from "./open-sessions.js";
import { PhasesDone, PlanRuns, runPlan } from "./plans.js";
import { bringInFix, checkoutFix, checkoutPull, fixState, pruneCheckouts, pushFix } from "./pull-clones.js";
import { inQuietHours } from "./quiet-hours.js";
import { type ReviewScope, Reviews } from "./review.js";
import { KILL_MS, type SessionProcess, Sessions } from "./sessions.js";
import {
  archiveChange,
  changeOf,
  DEFAULT_SETTINGS,
  lookCss,
  otherTheme,
  readSettings,
  type Settings,
  themeSource,
  vimOf,
  writeSettings,
  zoomFactor,
} from "./settings.js";
import { setupChecks } from "./setup-checks.js";
import {
  allowsPermission,
  devOpsSyncPath,
  firstReadHost,
  handoffHost,
  KnownFolders,
  modelOf,
  modeOf,
  onWindowClose,
  opensExternally,
  PAGE_CSP,
  PAGE_ORIGIN,
  PAGE_URL,
  PANEL_URL,
  pageFile,
  projectFolder,
  pullAskHost,
  SETTINGS_URL,
  sessionArgs,
  shouldNotify,
  staysInWindow,
  userPresses,
  vcHistory,
  vcHome,
  vcHost,
} from "./shell.js";
import { spendFile } from "./spend.js";
import {
  activate,
  counter,
  even,
  fromSaved,
  move,
  resize,
  sync,
  targetOf,
  toSaved,
  type Workspace,
} from "./workspaces.js";

/** This repository: main.js runs from dist/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vcFolder = () => vcHome(root, process.env, app.isPackaged ? process.resourcesPath : null);

/** 1 MB a file, two old files kept: enough for a few days of the main process. */
const LOG_BYTES = 1_000_000;
// On Linux, Electron takes userData to be ~/.config itself when the app's name has a letter like å, and Chromium's
// profile (cookies, local storage, caches) lands loose in ~/.config. An ASCII folder of its own keeps it together.
if (process.platform === "linux") app.setPath("userData", join(app.getPath("appData"), "kladler"));
app.setAppLogsPath(
  process.platform === "darwin"
    ? join(app.getPath("home"), "Library", "Logs", app.getName())
    : join(app.getPath("userData"), "logs"),
);
const log = openLog(app.getPath("logs"), "main", LOG_BYTES);
log.info(`Klådler ${app.getVersion()} started (${process.platform}, Electron ${process.versions.electron})`);

// An error nothing else caught still reaches the user, with an id they can find in the log.
/**
 * A catch for a promise nothing waits on: logs the error and shows it in a dialog titled `title`, with its id. While
 * quitting it is only logged: closing a window aborts its load, and a dialog then would hold the quit up.
 */
const showFailure = (title: string, context: string) =>
  shownWith(log, context, (text) => {
    if (!quitting) dialog.showErrorBox(title, text);
  });

/** Loads `url` in `w`: a failure is shown, unless the window closed meanwhile, which aborts its load, and is logged. */
function load(w: BrowserWindow, url: string, title: string, context: string): void {
  w.loadURL(url).catch((err: unknown) => {
    if (w.isDestroyed()) log.error(context, err);
    else showFailure(title, context)(err);
  });
}

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (err: unknown) => {
    const id = log.error(event, err);
    dialog.showErrorBox("Klådler hit an error", withErrorId(err instanceof Error ? err.message : String(err), id));
  });
}

/** The page asks for a port to its session on this channel, and gets it on SESSION_PORT (src/preload.cts). */
const SESSION_CONNECT = "session:connect";
const SESSION_PORT = "session:port";
/** The window's sessions: the list, pushed on every change, and what the window can ask of them (step 2a). */
const SESSIONS_LIST = "sessions:list";
const SESSIONS_CHANGED = "sessions:changed";
const SESSION_START = "session:start";
const SESSION_STOP = "session:stop";
const SESSION_RESTART = "session:restart";
const SESSION_RENAME = "session:rename";
const SESSION_ARCHIVE = "session:archive";
const SESSION_DONE = "session:done";
/** The sidebar's workspaces (plan M8): the list, pushed on every change, and the moves the window asks for. */
const WORKSPACES_LIST = "workspaces:list";
const WORKSPACES_CHANGED = "workspaces:changed";
const WORKSPACE_MOVE = "workspace:move";
const WORKSPACE_ACTIVATE = "workspace:activate";
const WORKSPACE_RESIZE = "workspace:resize";
const WORKSPACE_EVEN = "workspace:even";
/** The Review tab's diffs (src/ipc.ts's ReviewBridge; written in src/preload.cts too). */
const REVIEW_DIFF = "review:diff";
const REVIEW_DONE = "review:done";
const REVIEW_LINES = "review:lines";
const USAGE_WARNING = "usage:warning";
const USAGE_WARNING_CHANGED = "usage:warning-changed";
const HANDOFF_AT = "handoff:at";
const HANDOFF_AT_CHANGED = "handoff:at-changed";
const SPINNER = "look:spinner";
const SPINNER_CHANGED = "look:spinner-changed";
const VIM = "keys:vim";
const VIM_CHANGED = "keys:vim-changed";
const REVIEW_REVERT = "review:revert";
const REVIEW_OPEN = "review:open";
/** A handoff from a session (plan M4, HO1a; src/ipc.ts's HandoffBridge). */
const HANDOFF_WRITE = "handoff:write";
/** The handoff sheet's edits, saved over a handoff main wrote (HO1c). */
const HANDOFF_SAVE = "handoff:save";
/** The handoff sheet's Start: a fresh session from a handoff main wrote (HO1d). */
const HANDOFF_START = "handoff:start";
/** A session's banner's Open: the handoff it started from, to read (HO1d). */
const HANDOFF_READ = "handoff:read";
/** Ask phase N: a question to a fork of an earlier phase's session (HO3c). */
const HANDOFF_ASK = "handoff:ask";
const PLAN_RUN = "plan:run";
const PLAN_GET = "plan:get";
const PLAN_STOP = "plan:stop";
const PLAN_CHANGED = "plan:changed";
const PHASE_GET = "phase:get";
const PHASE_DONE = "phase:done";
const PHASE_NEXT = "phase:next";
const USAGE_DAYS = "usage:days";
/** Send feedback (plan step 8): main shows the frozen window to the page, which sends back the report. */
const FEEDBACK_OPEN = "feedback:open";
const FEEDBACK_SEND = "feedback:send";
const FEEDBACK_ASK = "feedback:ask";
const PULLS_GET = "pulls:get";
const PULLS_CHANGED = "pulls:changed";
const PULLS_DIFF = "pulls:diff";
const PULLS_LINES = "pulls:lines";
const PULLS_THREADS = "pulls:threads";
const PULLS_FIX = "pulls:fix";
const PULLS_REPLY = "pulls:reply";
const PULLS_FIX_STATE = "pulls:fix-state";
const PULLS_PUSH = "pulls:push";
const PULLS_BRING_IN = "pulls:bring-in";
const PULLS_RE_REVIEW = "pulls:re-review";
const PULLS_SUGGEST = "pulls:suggest";
const PULLS_COMMENTS = "pulls:comments";
const PULLS_COMMENTS_CHANGED = "pulls:comments-changed";
const PULLS_SEEN = "pulls:seen";
const PULLS_ITERATIONS = "pulls:iterations";
const PULLS_PUSH_READ = "pulls:push-read";
const PULLS_ASK = "pulls:ask";
const PULLS_POST = "pulls:post";
/** Folders for starting a session (step 5): the system picker, and the ones Claude Code worked in. */
const FOLDERS_PICK = "folders:pick";
const FOLDERS_RECENT = "folders:recent";
/** The preload says which folder the user dropped, as it hands the page its path. */
const FOLDERS_DROPPED = "folders:dropped";
const SETUP_CHECKS = "setup:checks";
const LAUNCH_OPEN_AT = "launch:open-at";
const CLAUDE_MODE = "claude:default-mode";
const CLAUDE_MODEL = "claude:default-model";
/** History (⌘Y): Claude Code's past sessions, a search of their transcripts, and Reopen. */
const HISTORY_LIST = "history:list";
const HISTORY_SCREENS = "history:screens";
const HISTORY_DECISIONS = "history:decisions";
const HISTORY_SEARCH = "history:search";
const HISTORY_REOPEN = "history:reopen";
const HISTORY_CONTINUE = "history:continue";
const HISTORY_PREVIEW = "history:preview";
const HISTORY_ARCHIVED = "history:archived";
const HISTORY_ARCHIVE = "history:archive";
const HISTORY_PLANS = "history:plans";
/** The palette's Open Settings: the same window as the menu's Settings…. */
const SETTINGS_OPEN = "settings:open";
/** The title bar's light or dark switch (src/ipc.ts's toggleTheme). */
const THEME_TOGGLE = "theme:toggle";
/** How many recent folders the New session sheet offers. */
const RECENT_FOLDERS = 8;
/** The Needs you queue's channels (src/ipc.ts's NeedsYouBridge; written in src/preload.cts too). */
const NEEDS_YOU_GET = "needs-you:get";
const NEEDS_YOU_QUEUE = "needs-you:queue";
const NEEDS_YOU_ANSWER = "needs-you:answer";
const NEEDS_YOU_NEXT = "needs-you:next";
const NEEDS_YOU_HOLD = "needs-you:hold";
const NEEDS_YOU_UNDO = "needs-you:undo";
const NEEDS_YOU_JUMP = "needs-you:jump";
const NEEDS_YOU_CHIME = "needs-you:chime";
const NEEDS_YOU_OPEN = "needs-you:open";
const NEEDS_YOU_EARLIER_GET = "needs-you:earlier-get";
const NEEDS_YOU_EARLIER = "needs-you:earlier";
/** ⌥⌘J (Ctrl+Alt+J elsewhere): from any app, the window comes forward on the next card that waits. */
const JUMP_KEY = "Alt+CommandOrControl+J";
/** How long quitting waits for the outbox's answers to reach their sessions before it stops them. */
const QUIT_FLUSH_MS = 3000;

/**
 * vc's Live port lets in a frame load from the page only with this key (plan 0d4a): the page is cross-site to it.
 * Main gives it to vc when it starts it, and puts it on the window's frame loads.
 */
const liveKey = randomBytes(24).toString("base64url");

// Before ready: the page's scheme acts like https (its own origin, fetch, module scripts, storage).
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let win: BrowserWindow | null = null;
let quitting = false;
/** Notifications still on screen, by card id: closed when the card closes, and kept from garbage collection. */
const notices = new Map<string, Notification>();

/** `--dir <path>` or KLADLER_DIR. Everything after `--` goes to vc. */
function projectDir(argv: string[]): string | null {
  const i = argv.indexOf("--dir");
  return (i >= 0 ? argv[i + 1] : undefined) ?? process.env.KLADLER_DIR ?? null;
}

async function askProjectDir(): Promise<string | null> {
  const r = await dialog.showOpenDialog({ title: "Open a project in Klådler", properties: ["openDirectory"] });
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

/** In the profile, beside the logs' folder: the sessions open when Klådler last ran (plan M2). */
const openSessionsFile = () => join(app.getPath("userData"), "open-sessions.json");
/** What sessions spent each day, for the usage popover. */
const spend = spendFile(join(app.getPath("userData"), "spend.json"));
/** The asks that left Needs you, for its Earlier list (issue 518). */
const earlier = needsYouHistory(join(app.getPath("userData"), "needs-you-history.json"));

/** A session's earlier asks from before it had a Claude Code session can open it once it has one. */
function earlierLearns({ id, claude }: { id: string; claude: string | null }): void {
  if (!claude) return;
  void earlier.learned(id, claude).then(
    (changed) => changed && win?.webContents.send(NEEDS_YOU_EARLIER, earlier.list),
    (err: unknown) => log.error("saving needs-you-history.json", err),
  );
}

/** Tells the window and saves that an ask left Needs you; a failed save is shown in the log, the list stays. */
function keepEarlier(item: Waiting, how: Closing): void {
  const info = sessions?.list().find((s) => s.id === item.sessionId);
  const cwd = info?.cwd ?? "";
  const now = Date.now();
  const ask = {
    id: item.card.id,
    kind: item.card.kind,
    asked: summaryOf(item.card),
    ...resolutionOf(item.card.kind, how),
    sessionName: info?.title ?? info?.task ?? (cwd ? basename(cwd) : `Session ${item.sessionId}`),
    cwd,
    claudeSession: sessions && info ? sessions.claudeSession(item.sessionId) : null,
    since: item.since,
    at: now,
  };
  const saved = earlier.add(ask, item.sessionId, now);
  win?.webContents.send(NEEDS_YOU_EARLIER, earlier.list);
  saved.catch((err: unknown) => log.error("saving needs-you-history.json", err));
}
/** Plans run as phases (plan M4, HO2b): which Claude Code session ran which phase of which plan file. */
const plans = new PlanRuns(
  join(app.getPath("userData"), "plans.json"),
  (id, view) => {
    win?.webContents.send(PLAN_CHANGED, id, view);
    // The session runs a plan's phase: its host holds the first automatic compact (HO4d).
    sessions?.process(id)?.postMessage({ type: "plan" });
  },
  (err) => {
    const id = log.error("following a plan run", err);
    dialog.showErrorBox(
      "Klådler lost track of a plan run",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  },
  (id, phase) =>
    void phasesDone
      .check(id, phase)
      .catch((err: unknown) => log.error(`checking phase ${phase} of session ${id}`, err))
      // What comes next doesn't wait on the checks: they only fill the card.
      .then(() => goOn(id, phase)),
);
/** The phases whose end already went on to what comes next (HO4b), as `session#phase`. */
const phasesGoneOn = new Set<string>();
/** After a phase's end, by Settings › Sessions' At the end of a phase; the plan's last phase keeps only its card. */
function goOn(id: string, phase: number): Promise<void> {
  if (!handoffs) return Promise.resolve();
  const view = plans.view(id);
  const last = !view?.phases.some((p) => !p.done && p.number !== phase);
  return afterPhase({ from: id, phase, phaseEnd: settings.phaseEnd, last }, phasesGoneOn, handoffs, (step) =>
    win?.webContents.send(PHASE_NEXT, step),
  );
}
/** The last phase each session ended, with Klådler's checks, for its Phase done card. */
const phasesDone = new PhasesDone({
  session(id) {
    const info = sessions?.list().find((s) => s.id === id);
    const claude = info && sessions?.claudeSession(id);
    return info && claude ? { cwd: info.cwd, claude } : null;
  },
  plans,
  // Called, not read: `yourPulls` is defined further down.
  yourPulls: () => yourPulls(),
  send: (id, done) => win?.webContents.send(PHASE_DONE, id, done),
});
let saving = Promise.resolve();
let savingFailed = false;

/** The sidebar's workspaces (plan M8): main keeps them beside the sessions and the page draws them. */
let workspaces: Workspace[] = [];
const workspaceId = counter();

/** The workspaces now: sent to the page and, unless quitting, saved with the open sessions. */
function setWorkspaces(all: Sessions, next: Workspace[]): void {
  workspaces = next;
  win?.webContents.send(WORKSPACES_CHANGED, next);
  if (!quitting) saveOpenSessions(all);
}

/** Saves the open sessions and their workspaces, one write at a time, so an older file never lands after a newer one. */
function saveOpenSessions(all: Sessions): void {
  const open = { sessions: all.open(), workspaces: toSaved(workspaces, all.openIds()) };
  saving = saving
    .then(() => writeOpenSessions(openSessionsFile(), open))
    .catch((err: unknown) => {
      const id = log.error("saving the open sessions", err);
      // Once: it fails the same way on every change, and the sessions themselves still work.
      if (savingFailed) return;
      savingFailed = true;
      dialog.showErrorBox(
        "Klådler can't remember its sessions",
        withErrorId(`They won't come back on the next launch. ${err instanceof Error ? err.message : String(err)}`, id),
      );
    });
}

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
    dialog.showErrorBox(
      "Klådler can't write a session's log",
      withErrorId(err instanceof Error ? err.message : String(err), errorId),
    );
  });
  sessionLogs.set(id, made);
  return made;
}

/** The folders the page may name: those main handed it, and its sessions' own. */
const knownFolders = new KnownFolders(() => sessions?.list().map((s) => s.cwd) ?? []);

/**
 * Each session runs vc's session host in a utilityProcess (plan 0d1, step 2a) on Electron's own Node, so a Finder
 * launch needs no Node on PATH, and Electron reaps it when the app quits.
 */
/** A message from a session's host about the session itself: its turns, a trusted folder, spend and phase_done. */
function fromHost(id: string, child: SessionProcess, data: unknown): void {
  const msg = hostMsgOf(data);
  // A host started again (a restart) hears again that its session runs a plan.
  if (msg?.type === "ready" && plans.view(id)) child.postMessage({ type: "plan" });
  if (msg?.type === "turn") void reviews.turnStarted(id);
  // A restart forks a new process under the same id; the old one may still report a turn as it goes.
  if ((msg?.type === "turn" || msg?.type === "idle") && turnsFrom.get(id) === child)
    followTurn(id, msg.type === "turn");
  if (msg?.type === "trust") rememberTrust(msg.cwd, msg.fingerprint);
  // Only a session that runs a plan has a phase to check.
  if (msg?.type === "phase-done" && !plans.calledDone(id)) log.warn(`session ${id} called phase_done but runs no plan`);
  // The popover reads the same file, so a failure here shows there.
  if (msg?.type === "spent") spend.add(msg.usd, Date.now()).catch((err: unknown) => log.error("adding spend", err));
}

function sessionsFor(host: string, extra: string[]): Sessions {
  const all: Sessions = new Sessions(
    (cwd, start) => {
      if (!existsSync(host)) throw new Error(`vc is not built: ${host} is missing. Run npm run vc:build.`);
      return utilityProcess.fork(host, sessionArgs(extra, start), {
        cwd,
        stdio: "pipe",
        serviceName: "vc session",
        env: {
          ...process.env,
          KLADLER_PAGE_ORIGIN: PAGE_ORIGIN,
          KLADLER_LIVE_KEY: liveKey,
          KLADLER_TRUSTED: JSON.stringify(settings.trustedFolders),
        },
      });
    },
    {
      forked(id, child) {
        // Before the first message: the session posts its open cards as soon as it listens.
        needsYou.watch(id, child);
        describeFrom(all, id, child);
        turnsFrom.set(id, child);
        child.on("message", (data) => fromHost(id, child, data));
        const sessionLog = sessionLogOf(id);
        log.info(`session ${id} started (pid ${child.pid}), logging to ${sessionLog.path}`);
        sessionLog.info(`started (pid ${child.pid})`);
        if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => sessionLog.info(l));
        if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => sessionLog.warn(l));
        child.stdout?.on("data", (d: Buffer) => process.stdout.write(d));
        child.stderr?.on("data", (d: Buffer) => process.stderr.write(d));
      },
      killed(id, pid, also) {
        const started = Array.isArray(also)
          ? also.length > 0
            ? `, and the processes it started (${also.join(", ")})`
            : ""
          : `; couldn't end the processes it started, so its Claude Code may still be running: ${also.message}`;
        const said = `didn't exit within ${KILL_MS / 1000} s of SIGTERM, so Klådler sent it SIGKILL (pid ${pid})${started}`;
        log.warn(`session ${id} ${said}`);
        sessionLogOf(id).warn(said);
      },
      changed(list) {
        for (const s of list) void reviews.track(s.id, s.cwd);
        // A stopped session is no longer at work, whatever its last message said.
        for (const id of working) if (!list.some((s) => s.id === id && s.state === "running")) working.delete(id);
        for (const id of turnsFrom.keys()) if (!list.some((s) => s.id === id)) turnsFrom.delete(id);
        applyDock();
        win?.webContents.send(SESSIONS_CHANGED, list);
        // Quitting stops every session: the list as it was before that is the one the next launch brings back.
        setWorkspaces(
          all,
          sync(
            workspaces,
            list.map((s) => s.id),
            workspaceId,
          ),
        );
        const claudeSessions = list.map((s) => ({ id: s.id, claude: all.claudeSession(s.id) }));
        void plans.sync(claudeSessions);
        claudeSessions.forEach(earlierLearns);
      },
      died(info) {
        const id = log.error(`session ${info.id} in ${info.cwd} stopped (${info.exitCode})`, info.error);
        if (!quitting) dialog.showErrorBox("A session stopped", withErrorId(info.error ?? "", id));
      },
    },
  );
  return all;
}

/**
 * Brings back the sessions open when Klådler last ran, without waiting for them to be ready, and starts one in `--dir`
 * unless one of those works there; with neither, asks for a folder. Resolves with the session the page shows first,
 * or null when there is none, and `failures`, which resolves once every session has started or failed, with why each
 * one that didn't come back failed.
 */
async function openSessions(
  sessions: Sessions,
  argv: string[],
): Promise<{ first: string | null; failures: Promise<string[]> }> {
  const failures: string[] = [];
  const fail = (what: string, err: unknown) => {
    const id = log.error(what, err);
    failures.push(withErrorId(`${what}: ${err instanceof Error ? err.message : String(err)}`, id));
  };
  const saved = await readOpenSessions(openSessionsFile()).catch((err: unknown) => {
    fail("Reading the open sessions", err);
    return { sessions: [], workspaces: [], layoutError: null };
  });
  if (saved.layoutError) fail("Reading the workspaces", saved.layoutError);
  const started = sessions.bringBack(saved.sessions);
  // Each session got a row of its own as it joined the list; the saved rows take their place, and are saved again.
  // With none back, nothing is saved yet: a file that couldn't be read stays as it was until a session starts.
  if (started.length > 0) {
    setWorkspaces(
      sessions,
      sync(
        fromSaved(
          saved.workspaces,
          started.map((s) => s.id),
          workspaceId,
        ),
        sessions.list().map((s) => s.id),
        workspaceId,
      ),
    );
  }
  const back = started.map((s) => ({
    ...s,
    back: s.ready.then(
      () => true,
      (err: unknown) => {
        fail(`Resuming the session in ${s.cwd}`, err);
        return false;
      },
    ),
  }));
  const settled = (...more: Promise<unknown>[]) =>
    Promise.all([...back.map((s) => s.back), ...more]).then(() => failures);
  const dir = projectDir(argv) ?? (back.length > 0 ? null : await askProjectDir());
  if (!dir) return { first: back[0]?.id ?? null, failures: settled() };
  const cwd = projectFolder(dir, process.env.INIT_CWD ?? process.cwd());
  const there = back.find((s) => s.cwd === cwd);
  if (there) {
    // Should it not come back, the launch folder gets a new session all the same.
    const fresh = there.back.then((ok) =>
      ok ? null : sessions.start(cwd, null).catch((err: unknown) => fail(`Starting a session in ${cwd}`, err)),
    );
    return { first: there.id, failures: settled(fresh) };
  }
  try {
    return { first: await sessions.start(cwd, null), failures: settled() };
  } catch (err) {
    fail(`Starting a session in ${cwd}`, err);
    return { first: back[0]?.id ?? null, failures: settled() };
  }
}

/** vc's built page, from `webDist`, with the policy vc's own server would send. */
function servePage(webDist: string): void {
  protocol.handle("app", async (req) => {
    const file = pageFile(webDist, req.url);
    if (!file) return new Response("Not found", { status: 404 });
    try {
      const body = await readFile(file.path);
      return new Response(body, {
        headers: {
          "Content-Type": file.type,
          "Content-Security-Policy": PAGE_CSP,
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (err) {
      const id = log.error(`serving ${req.url}`, err);
      return new Response(withErrorId(`vc's page could not be read; is vc built (npm run vc:build)?`, id), {
        status: 500,
      });
    }
  });
  // Only the page's own frames: not a frame inside the Live pane (an app's embed), nor a fetch. A frame inside the
  // pane can't navigate the pane's frame to load it with the key: a browser lets only the pane's origin or the page's
  // do that. (The referrer can't tell: Chromium sends none from the app: scheme.)
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["http://127.0.0.1:*/*"] }, (d, done) => {
    const fromPage =
      d.resourceType === "subFrame" &&
      win !== null &&
      d.webContents === win.webContents &&
      d.frame?.parent === win.webContents.mainFrame;
    done({ requestHeaders: fromPage ? { ...d.requestHeaders, "x-kladler-live": liveKey } : d.requestHeaders });
  });
}

/**
 * Hands the links `w` opens, and its navigations that leave it, to the browser, only right after a click or key press
 * in it: a screen can't open tabs by itself.
 */
function openLinksOnPress(w: BrowserWindow, staysIn: (target: string) => boolean): void {
  const presses = userPresses();
  // Not `input-event`: that misses presses inside screens, which are frames of their own process.
  w.webContents.on("before-mouse-event", (_e, mouse) => presses.input(mouse));
  w.webContents.on("before-input-event", (_e, key) => presses.input(key));
  const open = (target: string) => {
    if (!opensExternally(target)) return;
    if (presses.take())
      shell.openExternal(target).catch(showFailure("Klådler couldn't open the link", `opening ${target}`));
    else log.warn(`didn't open ${target}: no click or key press asked for it`);
  };
  w.webContents.setWindowOpenHandler(({ url: target }) => {
    open(target);
    return { action: "deny" };
  });
  w.webContents.on("will-navigate", (e, target) => {
    if (staysIn(target)) return;
    e.preventDefault();
    open(target);
  });
}

function createWindow(url: string): BrowserWindow {
  const w = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Klådler",
    show: false,
    // Klådler draws its own title bar (plan step 2b); on macOS the traffic lights sit inside its 40px bar.
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 16, y: 14 } }
      : {}),
    webPreferences: {
      preload: join(root, "dist", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // A hidden or minimised window keeps its timers and socket at full speed, so the app is current
      // the moment it is shown again.
      backgroundThrottling: false,
    },
  });
  w.once("ready-to-show", () => w.show());
  openLinksOnPress(w, (target) => staysInWindow(target, url));
  w.on("close", (e) => {
    if (onWindowClose(process.platform, quitting) === "hide") {
      e.preventDefault();
      w.hide();
    }
  });
  w.on("closed", () => {
    win = null;
    // The hidden panel would keep the app from quitting once its window is gone (Linux closes, macOS hides).
    panel?.destroy();
  });
  // Showing the window answers nothing; the user answers in the card there.
  w.on("focus", () => clearNotices());
  load(w, url, "Klådler's window didn't load", "loading the window's page");
  return w;
}

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Brings the window forward from another app on Needs you, open on `cardId` or where ⌥⌘J lands. */
function jumpTo(cardId: string | null): void {
  // Another app is in front: on macOS, focus() alone doesn't take the keys from it.
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  win?.webContents.send(NEEDS_YOU_JUMP, cardId);
}

/** Answers a card with one of its notice's buttons, from a notification or the menu bar; else the window answers. */
function answerFromOutside(sessionId: string, cardId: string, index: number): void {
  const open = needsYou.card(sessionId, cardId);
  const msg = open ? answerFor(open, index) : null;
  if (!msg || !needsYou.answer(sessionId, msg)) jumpTo(cardId);
}

let tray: Tray | null = null;

/**
 * The menu bar's Spark. Only macOS recolours a template image for a light or dark menu bar; a Linux panel would draw
 * its black glyph as it is, so it gets the app icon, which reads on both.
 */
/** Sessions in a turn, and whether one finished while the window was out of sight. */
const working = new Set<string>();
/** Each session's newest process: only it speaks for the session's turn. */
const turnsFrom = new Map<string, SessionProcess>();
let doneUnseen = false;
let dockShown = "";

/** The Dock icon for what the sessions do now (macOS; the icon never animates). */
function applyDock(): void {
  const state = dockState(waitingCount(), doneUnseen, working.size);
  const file = dockIconFile(state, settings.dockIcon, nativeTheme.shouldUseDarkColors);
  if (!app.dock || file === dockShown) return;
  dockShown = file;
  app.dock.setIcon(nativeImage.createFromPath(join(root, "assets", "icons", file)));
}

/** A session's turn started or ended, for the Dock icon. */
function followTurn(id: string, started: boolean): void {
  if (started) working.add(id);
  // Green until the window is looked at; a turn that ends in front of the user needs no signal.
  // Any of Klådler's windows counts: Settings and the answer panel are in front of the user too.
  else if (working.delete(id) && !BrowserWindow.getFocusedWindow()) doneUnseen = true;
  applyDock();
}

function trayIcon(): Electron.NativeImage {
  const icons = join(root, "assets", "icons");
  if (process.platform === "darwin") return nativeImage.createFromPath(join(icons, "trayTemplate.png"));
  return nativeImage.createFromPath(join(icons, "icon.png")).resize({ height: 22 });
}

/** The menu-bar status ring: the Spark, the count of waiting cards, and a menu to answer them while minimised. */
function showTray(waiting: readonly Waiting[]): void {
  if (!tray) return;
  const name = (id: string) => {
    const cwd = sessions?.list().find((s) => s.id === id)?.cwd;
    return cwd ? basename(cwd) : `Session ${id}`;
  };
  // macOS shows text beside the icon; elsewhere the count is in the tooltip only. New comments on your own pull
  // requests count too (YP10), though the menu lists only the cards it can answer.
  const count = waiting.length + freshComments.length;
  tray.setTitle(count > 0 ? String(count) : "");
  tray.setToolTip(count > 0 ? `Klådler · ${count} waiting` : "Klådler · nothing waits");
  const cards = trayEntries(waiting, name).map((e) => ({
    // Off macOS a menu label's `&` marks a mnemonic, so `a && b` would read `a & b`.
    label: process.platform === "darwin" ? e.label : e.label.replaceAll("&", "&&"),
    submenu: [
      ...e.answers.map((label, index) => ({ label, click: () => answerFromOutside(e.sessionId, e.cardId, index) })),
      ...(e.answers.length > 0 ? [{ type: "separator" as const }] : []),
      { label: "Open in Needs you", click: () => jumpTo(e.cardId) },
    ],
  }));
  trayMenu = Menu.buildFromTemplate([
    ...(cards.length > 0 ? cards : [{ label: "Nothing needs you", enabled: false }]),
    { type: "separator" },
    { label: "Answer in a panel", click: () => showPanel() },
    { label: "Open Klådler", click: () => showWindow() },
  ]);
  // On macOS a click opens the panel and a right-click the menu; Linux panels only ever show the menu.
  if (process.platform !== "darwin") tray.setContextMenu(trayMenu);
}

/** Puts the Spark in the menu bar, or takes it out, as Settings › Needs you & alerts has it. */
function applyStatusRing(): void {
  if (!settings.statusRing) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (tray) return;
  tray = new Tray(trayIcon());
  tray.on("click", () => showPanel());
  if (process.platform === "darwin") tray.on("right-click", () => trayMenu && tray?.popUpContextMenu(trayMenu));
  showTray(needsYou.waiting);
}

let trayMenu: Menu | null = null;
let panel: BrowserWindow | null = null;

/** The answer panel (DESIGN.md: 400×480) under the Spark, or near the pointer where the tray has no bounds. */
function showPanel(): void {
  if (!panel) panel = createPanel();
  const { width, height } = panel.getBounds();
  const spark = tray?.getBounds();
  const at =
    spark && spark.width > 0
      ? { x: spark.x + spark.width / 2, y: spark.y + spark.height }
      : screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(at).workArea;
  const x = Math.min(Math.max(Math.round(at.x - width / 2), area.x), area.x + area.width - width);
  const y = Math.min(Math.max(Math.round(at.y), area.y), area.y + area.height - height);
  panel.setPosition(x, y);
  // As for ⌥⌘J: without the app's focus the panel never gets the keys, so it would never blur and go.
  if (process.platform === "darwin") app.focus({ steal: true });
  panel.show();
  panel.focus();
}

function createPanel(): BrowserWindow {
  const w = new BrowserWindow({
    width: 400,
    height: 480,
    show: false,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: join(root, "dist", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  // A panel, not a window: it goes when the user looks elsewhere.
  w.on("blur", () => w.hide());
  w.on("closed", () => (panel = null));
  load(w, PANEL_URL, "The answer panel didn't load", "loading the answer panel");
  return w;
}

/** Only the panel's own page. */
function fromPanel(e: IpcMainInvokeEvent): boolean {
  return (
    panel !== null &&
    e.sender === panel.webContents &&
    e.senderFrame === panel.webContents.mainFrame &&
    e.senderFrame.url === PANEL_URL
  );
}

/** Holds ⌥⌘J for the whole system; false when another app holds it already. */
function holdJump(): boolean {
  return globalShortcut.isRegistered(JUMP_KEY) || globalShortcut.register(JUMP_KEY, () => jumpTo(null));
}

/** At launch, ⌥⌘J as Settings › Keyboard has it; a key another app holds goes to the log. */
function applyJump(): void {
  if (settings.systemJump && !holdJump())
    log.warn(`${JUMP_KEY} is taken by another app, so it won't bring Klådler forward on the next waiting card`);
}

function clearNotices(): void {
  for (const n of notices.values()) n.close();
  notices.clear();
}

/**
 * What a new item in Needs you sets off while the window is out of sight, by Settings › Needs you & alerts: the chime,
 * one bounce when the queue fills (`first`), unless quiet hours keep it to the badge. True when a notification may show.
 */
function alert(first: boolean): boolean {
  if (!win || !shouldNotify({ visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() }))
    return false;
  // Quiet hours: the badge only.
  if (inQuietHours(settings.quietHours, new Date())) return false;
  if (settings.sound === "chime") win.webContents.send(NEEDS_YOU_CHIME);
  // One bounce when the queue fills, not one per card. An unsigned dev build gets no notifications on macOS
  // (UNErrorDomain error 1), so the bounce is what reaches the user there.
  // A critical bounce goes on until the app is activated, which is what Until seen means.
  if (first && settings.dockBounce !== "never") {
    app.dock?.bounce(settings.dockBounce === "until-seen" ? "critical" : "informational");
  }
  return settings.notifications && Notification.isSupported();
}

/** Shows a card as a notification while the window is out of sight; its buttons answer it where one press can. */
function notify({ sessionId, card }: Waiting, first: boolean): void {
  // A comment already waiting means the queue wasn't empty: no second bounce.
  if (!alert(first && freshComments.length === 0)) return;
  const notice = noticeFor(card);
  const n = new Notification({
    // Settings' chime stands in for the system sound; with Sound off the system decides, as before.
    silent: settings.sound === "chime",
    title: notice.title,
    body: notice.body,
    actions: notice.actions.map((text) => ({ type: "button" as const, text })),
  });
  n.on("failed", (_e, error) => log.error("notification failed", error));
  n.on("click", () => showWindow());
  n.on("action", (_e, index) => answerFromOutside(sessionId, card.id, index));
  notices.set(card.id, n);
  n.show();
}

const needsYou = new NeedsYou(
  {
    opened: notify,
    closed({ card }) {
      notices.get(card.id)?.close();
      notices.delete(card.id);
    },
    left: keepEarlier,
    changed(waiting, sending) {
      app.setBadgeCount(settings.dockBadge ? waiting.length + freshComments.length : 0);
      applyDock();
      // An answered card's notice would offer a second, different answer while the first waits in the outbox.
      for (const { card } of sending) {
        notices.get(card.id)?.close();
        notices.delete(card.id);
      }
      win?.webContents.send(NEEDS_YOU_QUEUE, waiting, sending);
      panel?.webContents.send(NEEDS_YOU_QUEUE, waiting, sending);
      showTray(waiting);
    },
  },
  (sessionId, data) =>
    log.warn(`ignored a message from the session in ${sessionId}: ${JSON.stringify(data).slice(0, 200)}`),
  () => ({ outboxMs: settings.undoWindow * 1000, screens: settings.countScreens, order: settings.queueOrder }),
);

/** Only the window's top frame on the page's origin may use the bridge; vc's screens are frames on other ports. */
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

/** Answers `channel` for Klådler's page only: any other sender gets an error. */
function handle(channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (e, ...args: unknown[]) => {
    if (!fromPage(e, PAGE_URL)) throw new Error(`${channel} is only for Klådler's page`);
    return fn(...args);
  });
}

/** Where teammates' pull requests' blobs are kept between reviews (plan M3, R4). */
const pullCache = () => cacheRepo(join(app.getPath("userData"), "pull-blobs"));

/** A pull request the page names, found in the inbox: the page can only ask for one Klådler synced. */
function inboxPull(value: unknown): InboxPull {
  const { organization, repositoryId, id } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const pull =
    inbox.state === "synced"
      ? inbox.pulls.find((p) => p.organization === organization && p.repositoryId === repositoryId && p.id === id)
      : undefined;
  if (!pull) throw new Error("That pull request isn't in the inbox any more");
  return pull;
}

/** The PR inbox for Klådler's page; the pushes on `PULLS_CHANGED` follow. */
function servePulls(): void {
  handle(PULLS_GET, () => inbox);
  handle(PULLS_DIFF, async (value) => {
    const pull = inboxPull(value);
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    const range = rangeOf((value as Record<string, unknown>).range);
    return pullDiff(pull, range, await authHeader(signIn), fetch, await pullCache());
  });
  handle(PULLS_LINES, async (blob) => {
    if (typeof blob !== "string") throw new Error("A blob id is text");
    return blobLines(await pullCache(), blob);
  });
  handle(PULLS_THREADS, async (value) => {
    const pull = inboxPull(value);
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    return pullThreads(pull, await authHeader(signIn), fetch);
  });
  /** Your own pull request named by the page, and the sign-in for its fix branch's git commands. */
  const yours = async (value: unknown) => {
    const pull = inboxPull(value);
    if (pull.group !== "yours")
      throw new Error(`!${pull.id} isn't yours: only your own pull requests are worked on here`);
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    return { pull, auth: await authHeader(signIn) };
  };
  handle(PULLS_FIX_STATE, async (value) => {
    const { pull, auth } = await yours(value);
    return fixState(clonesRoot(), pull, auth);
  });
  // A write to Azure DevOps: only your Push sends the fix branch, and never forced (decision 0023).
  handle(PULLS_PUSH, async (value) => {
    const { pull, auth } = await yours(value);
    await pushFix(clonesRoot(), pull, auth);
    log.info(`azure devops: pushed the fixes to ${pull.source} on ${pull.organization} !${pull.id}`);
    void devOpsSync.sync();
  });
  // A write to Azure DevOps: only your Post in the re-review sheet sends it. The mentions come from the synced reviewers.
  handle(PULLS_RE_REVIEW, async (value) => {
    const { pull, auth } = await yours(value);
    const { text } = value as Record<string, unknown>;
    if (typeof text !== "string" || text.trim() === "") throw new Error("Asking for re-review needs some text");
    await postReReview(
      pull,
      pull.reviewers.map((r) => r.id),
      text,
      auth,
      fetch,
    );
    log.info(
      `azure devops: asked ${pull.reviewers.length} reviewers for a new look at ${pull.organization} !${pull.id}`,
    );
  });
  handle(PULLS_COMMENTS, () => freshComments);
  // Opening your own pull request sees its comments: Needs you stops listing them.
  handle(PULLS_SEEN, async (value) => {
    const { pull, auth } = await yours(value);
    const threads = await pullThreads(pull, auth, fetch);
    const seen = await readSeenComments(commentsFile());
    await writeSeenComments(commentsFile(), { ...seen, [commentsKey(pull)]: allSeen(pull, threads) });
    setComments(freshComments.filter((c) => commentsKey({ ...c, id: c.pull }) !== commentsKey(pull)));
  });
  handle(PULLS_SUGGEST, async (value) => {
    const pull = inboxPull(value);
    if (pull.group !== "yours")
      throw new Error(`!${pull.id} isn't yours: Claude suggests next steps on your own pull requests`);
    return suggestNextSteps(pull);
  });
  handle(PULLS_BRING_IN, async (value) => {
    const { pull, auth } = await yours(value);
    await bringInFix(clonesRoot(), pull, auth);
  });
  // A write to Azure DevOps: only your Reply sends it, in a reviewer's thread on your own pull request.
  handle(PULLS_REPLY, async (value) => {
    const { pull, auth } = await yours(value);
    const reply = readReply(value);
    try {
      await postReply(pull, reply, auth, fetch);
    } catch (err) {
      const id = log.error(`replying in thread ${reply.thread} on ${pull.organization} !${pull.id}`, err);
      throw new Error(withErrorId(err instanceof Error ? err.message : String(err), id));
    }
    log.info(
      `azure devops: replied in thread ${reply.thread}${reply.resolve ? " and resolved it" : ""} on ${pull.organization} !${pull.id}`,
    );
  });
  // Only your own pull request: a fix session commits there, and only Push (not this) sends anything back.
  handle(PULLS_FIX, async (value) => {
    const { pull, auth } = await yours(value);
    const cwd = await checkoutFix(clonesRoot(), pull, auth);
    log.info(`azure devops: fix worktree for ${pull.organization} !${pull.id} in ${cwd}`);
    return cwd;
  });
  handle(PULLS_ITERATIONS, async (value) => {
    const pull = inboxPull(value);
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    const head = reviewedHead(await readSeen(seenFile()), pull);
    return pullIterations(pull, head, await authHeader(signIn), fetch);
  });
  handle(PULLS_PUSH_READ, async (value) => {
    const pull = inboxPull(value);
    const range = rangeOf((value as Record<string, unknown>).range);
    if (!range) throw new Error("Claude reads a push against another one");
    return readPush(pull, range);
  });
  handle(PULLS_ASK, async (value) => {
    const pull = inboxPull(value);
    const { question, history } = askOf(value);
    return askAboutPull(pull, question, history);
  });
  // The one write to Azure DevOps: only the user's Post sends it, for a pull request in the inbox.
  handle(PULLS_POST, async (value): Promise<PostOutcome> => {
    const pull = inboxPull(value);
    const { comments, settles, vote } = postOf(value);
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    const auth = await authHeader(signIn);
    try {
      // Your id in the pull request's organization, which a guest account's profile id isn't.
      await postReview(pull, pull.me, comments, settles, vote, auth, fetch);
      log.info(
        `azure devops: posted ${comments.length} comments, ${settles.length} thread states and a vote on ${pull.organization} !${pull.id}`,
      );
      return { posted: comments.length, settled: settles.length, error: null, unsure: false };
    } catch (err) {
      if (!(err instanceof PostError)) throw err;
      const id = log.error(`posting a review on ${pull.organization} !${pull.id}`, err);
      return { posted: err.posted, settled: err.settled, error: withErrorId(err.message, id), unsure: err.unsure };
    } finally {
      // The vote moves the pull request in the inbox; the next sync shows it.
      void devOpsSync.sync();
    }
  });
}

function serveUsage(): void {
  // The Klådler settings the window reads; the Settings window owns the rest.
  handle(USAGE_WARNING, () => settings.usageWarning);
  handle(HANDOFF_AT, () => settings.handoffAt);
  handle(SPINNER, () => settings.workingSpinner);
  handle(VIM, vimKeys);
  handle(USAGE_DAYS, () => spend.days(Date.now()));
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
    dialog.showErrorBox(
      "Klådler could not take a screenshot",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

/** The version, and in a build from a checkout (`npm start`) the commit it was built from. */
async function versionText(): Promise<string> {
  const version = `Klådler ${app.getVersion()}, ${process.platform} ${process.arch} ${release()}`;
  if (app.isPackaged) return version;
  // A build run outside a checkout, or without git, still sends its feedback; the text says why the commit is missing.
  const commit = await new Promise<string>((resolve) =>
    execFile("git", ["-C", app.getAppPath(), "rev-parse", "--short", "HEAD"], (err, out) =>
      resolve(err ? `unknown (${err.message.split("\n")[0]})` : out.trim()),
    ),
  );
  return `${version}, commit ${commit}`;
}

function serveFeedback(appUrl: string): void {
  // Space f (decision 0016) asks from the page what Help › Send feedback… does from the menu.
  ipcMain.on(FEEDBACK_ASK, (e) => {
    if (fromPage(e, appUrl)) return void openFeedback();
    log.warn(`refused ${FEEDBACK_ASK} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  handle(FEEDBACK_SEND, (value) =>
    sendFeedback(value, {
      dir: feedbackDir(),
      home: homedir(),
      version: versionText,
      diagnostics: async () =>
        diagnostics(currentVersions(), sessions?.list() ?? [], app.getPath("logs"), await readFile(log.path, "utf8")),
      file: async (parts) => fileIssue("https://api.github.com", FEEDBACK_REPO, await ghToken(), parts),
      log,
    }),
  );
}

/** What each session changed, for the Review tab (plan step 6). */
const reviews = new Reviews();
const SCOPES: readonly ReviewScope[] = ["turn", "review", "session", "branch"];

/** The Review tab's diffs: a session's changes in one scope. */
function serveReview(): void {
  handle(REVIEW_DIFF, (sessionId, scope) => {
    const known = SCOPES.find((s) => s === scope);
    if (typeof sessionId !== "string" || !known) throw new Error("Klådler got a review request it can't read.");
    return reviews.diff(sessionId, known);
  });
  handle(REVIEW_DONE, (sessionId) => {
    if (typeof sessionId !== "string") throw new Error("Klådler got a review it can't read.");
    return reviews.reviewed(sessionId);
  });
  handle(REVIEW_LINES, (sessionId, blob) => {
    if (typeof sessionId !== "string" || typeof blob !== "string")
      throw new Error("Klådler got a lines request it can't read.");
    return reviews.lines(sessionId, blob);
  });
  handle(REVIEW_REVERT, (sessionId, path, hunk) => {
    if (typeof sessionId !== "string" || typeof path !== "string")
      throw new Error("Klådler got a revert request it can't read.");
    return reviews.revert(sessionId, path, hunkOf(hunk));
  });
  handle(REVIEW_OPEN, (sessionId, path, line) => {
    if (typeof sessionId !== "string" || typeof path !== "string" || (line !== null && !Number.isInteger(line)))
      throw new Error("Klådler got an open-in-editor request it can't read.");
    return shell.openExternal(reviews.editorLink(sessionId, path, line as number | null));
  });
}

/** Forks a host module of Klådler's build in `cwd`, for one ask. */
function forkHost(path: string, name: string, cwd: string): HostProcess {
  if (!existsSync(path)) throw new Error(`${name} is not built: ${path} is missing. Run npm run vc:build.`);
  return utilityProcess.fork(path, [], { stdio: "pipe", serviceName: name, cwd });
}

/**
 * A read-only fork of a session in its own process: it answers once, with the outline (a handoff) or the answer to a
 * question (Ask phase N), and stops itself after 5 minutes.
 */
const handoffHostOf = (): Host => ({
  name: "Claude's handoff",
  fork: (cwd) => forkHost(handoffHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's handoff", cwd),
  log,
});

function serveHandoffs(handoffs: Handoffs): void {
  handle(HANDOFF_WRITE, (id) => handoffs.write(id));
  handle(HANDOFF_SAVE, (file, outline) => handoffs.save(file, outline));
  handle(HANDOFF_START, (file, mode, model) => handoffs.start(file, mode, model));
  handle(HANDOFF_READ, (file) => handoffs.read(file));
  handle(HANDOFF_ASK, (from, question) => handoffs.ask(from, question));
}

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
const yourPulls = () => (inbox.state === "synced" ? inbox.pulls.filter((p) => p.group === "yours") : null);

function servePlans(all: Sessions): void {
  handle(PLAN_RUN, (arg) =>
    runPlan(arg, {
      sessions: all,
      plans,
      pick: pickPlanFile,
      folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
    }),
  );
  handle(PLAN_GET, (id) => {
    if (typeof id !== "string") throw new Error("Klådler got a plan request it can't read.");
    return plans.view(id);
  });
  handle(PHASE_GET, (id) => phasesDone.get(id));
  handle(PLAN_STOP, (id) => plans.stop(idOf(id), () => all.archive(idOf(id))));
}

/** A session id the page sent, checked where it enters. */
/** A past session the page named, from Claude Code's own history: its folder never comes from the page. */
/** vc's module for History, from vc's build beside the host it forks. */
const vcHistoryModule = (): Promise<typeof import("visual-companion/history")> =>
  import(pathToFileURL(vcHistory(vcFolder())).href);

/** The folders past sessions ran in that still exist: git can't find the repository of a deleted one. */
const foldersOf = (past: readonly StoredSession[]) => past.map((s) => s.cwd).filter((cwd) => existsSync(cwd));
const pastFolders = async () => foldersOf(await listHistory());

/** History's list: Claude Code's past sessions, each with how many screens vc showed and decisions it recorded. */
async function pastSessions(): Promise<PastSession[]> {
  const vc = await vcHistoryModule();
  const screens = vc.screensBySession();
  const past = await listHistory();
  const decisions = await vc.decisionsBySession(foldersOf(past));
  return past.map((s) => ({ ...s, screens: screens[s.sessionId] ?? 0, decisions: decisions[s.sessionId] ?? 0 }));
}

async function pastSession(id: unknown): Promise<StoredSession> {
  if (typeof id !== "string" || !SESSION_ID.test(id)) throw new Error("Not a Claude Code session id");
  const stored = (await listHistory()).find((s) => s.sessionId === id);
  if (!stored) throw new Error("That session is no longer in Claude Code's history");
  return stored;
}

function idOf(arg: unknown): string {
  if (typeof arg !== "string") throw new Error("A session id must be a string");
  return arg;
}

/** The Needs you queue for the window (plan step 4): read it, answer a card in it, and ⌘J through it. */
function serveNeedsYou(appUrl: string): void {
  const refuse = (e: IpcMainInvokeEvent, what: string) => {
    log.warn(`refused ${what} to ${e.senderFrame?.url ?? "a frame that is gone"}`);
    throw new Error(`Klådler refused ${what}: it may come only from its window.`);
  };
  ipcMain.handle(NEEDS_YOU_GET, (e) =>
    fromPage(e, appUrl) || fromPanel(e)
      ? { waiting: needsYou.waiting, sending: needsYou.sending }
      : refuse(e, "the Needs you queue"),
  );
  const answerOf = (sessionId: unknown, msg: unknown) => {
    const answer = answerMsgOf(msg);
    if (typeof sessionId !== "string" || !answer) throw new Error("Klådler got an answer it can't read.");
    return { sessionId, answer };
  };
  ipcMain.handle(NEEDS_YOU_ANSWER, (e, sessionId: unknown, msg: unknown) => {
    if (!fromPage(e, appUrl) && !fromPanel(e)) return refuse(e, "an answer");
    const a = answerOf(sessionId, msg);
    return needsYou.answer(a.sessionId, a.answer);
  });
  ipcMain.handle(NEEDS_YOU_HOLD, (e, sessionId: unknown, msg: unknown) => {
    if (!fromPage(e, appUrl)) return refuse(e, "an answer");
    const a = answerOf(sessionId, msg);
    return needsYou.hold(a.sessionId, a.answer);
  });
  ipcMain.handle(NEEDS_YOU_EARLIER_GET, (e) =>
    fromPage(e, appUrl) ? earlier.list : refuse(e, "Needs you's earlier asks"),
  );
  ipcMain.handle(NEEDS_YOU_OPEN, (e, cardId: unknown) => {
    if (!fromPanel(e)) return refuse(e, "opening the window");
    panel?.hide();
    jumpTo(typeof cardId === "string" ? cardId : null);
  });
  ipcMain.handle(NEEDS_YOU_UNDO, (e, cardId: unknown) => {
    if (!fromPage(e, appUrl)) return refuse(e, "an undo");
    if (typeof cardId !== "string") throw new Error("Klådler got an undo it can't read.");
    return needsYou.undo(cardId);
  });
  ipcMain.handle(NEEDS_YOU_NEXT, (e, cardId: unknown) => {
    if (!fromPage(e, appUrl)) return refuse(e, "the next card");
    const next = needsYou.next(typeof cardId === "string" ? cardId : undefined);
    return next ? { sessionId: next.sessionId, cardId: next.card.id } : null;
  });
}

/**
 * Gives vc's page a port to a session (plan 0d3), the first one when it names none: main keeps neither end. Each
 * ask makes a new tab, so a reloaded page asks again.
 */
function serveSessions(sessions: Sessions, first: string, appUrl: string): void {
  ipcMain.on(SESSION_CONNECT, (e, id: unknown) => {
    const target = id === undefined ? first : typeof id === "string" ? id : null;
    const vc = target !== null && fromPage(e, appUrl) ? sessions.process(target) : undefined;
    if (!vc) {
      log.warn(`refused a port to session ${String(target)} for ${e.senderFrame?.url ?? "a frame that is gone"}`);
      // Answer anyway: the page waits for one answer per ask, and shows a refusal as a failed connect.
      e.sender.postMessage(SESSION_PORT, null);
      return;
    }
    const { port1, port2 } = new MessageChannelMain();
    vc.postMessage({ type: "tab" } satisfies MainMsg, [port1]);
    e.sender.postMessage(SESSION_PORT, null, [port2]);
  });
  handle(SESSIONS_LIST, () => sessions.list());
  handle(SESSION_START, (arg) => {
    const { cwd, mode, model } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    return sessions.start(knownFolders.check(cwd, app.getPath("home")), modeOf(mode), null, null, modelOf(model));
  });
  handle(SESSION_STOP, (id) => sessions.stop(idOf(id)));
  handle(SESSION_RESTART, (id) => sessions.restart(idOf(id)));
  handle(SESSION_RENAME, (arg) => {
    const { id, title } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (typeof title !== "string") throw new Error("A session's name must be a string");
    sessions.rename(idOf(id), title);
  });
  handle(SESSION_DONE, (arg) => {
    const { id, done } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (typeof done !== "boolean") throw new Error("Mark done takes whether the session is done");
    sessions.markDone(idOf(id), done);
  });
  // Answers still in the outbox were meant, as on quitting: they reach the session before it stops.
  handle(SESSION_ARCHIVE, async (id) => {
    await needsYou.flush(QUIT_FLUSH_MS, idOf(id));
    await sessions.archive(idOf(id));
  });
  handle(WORKSPACES_LIST, () => workspaces);
  handle(WORKSPACE_MOVE, (arg) => {
    const { session, to } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    setWorkspaces(sessions, move(workspaces, idOf(session), targetOf(to), workspaceId));
  });
  handle(WORKSPACE_ACTIVATE, (session) => setWorkspaces(sessions, activate(workspaces, idOf(session))));
  handle(WORKSPACE_RESIZE, (arg) => {
    const { split, ratio } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (typeof split !== "string" || typeof ratio !== "number") throw new Error("A divider takes its split and place");
    setWorkspaces(sessions, resize(workspaces, split, ratio));
  });
  handle(WORKSPACE_EVEN, (row) => {
    if (typeof row !== "string") throw new Error("Even sizes takes a workspace");
    setWorkspaces(sessions, even(workspaces, row));
  });
  handle(FOLDERS_PICK, async () => {
    const options: OpenDialogOptions = {
      title: "Start a session in",
      properties: ["openDirectory", "createDirectory"],
    };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const picked = r.canceled ? null : (r.filePaths[0] ?? null);
    if (picked) knownFolders.hand([picked]);
    return picked;
  });
  ipcMain.on(FOLDERS_DROPPED, (e, path: unknown) => {
    if (fromPage(e, PAGE_URL) && typeof path === "string") return knownFolders.hand([path]);
    log.warn(`refused ${FOLDERS_DROPPED} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  handle(LAUNCH_OPEN_AT, () => settings.openAt);
  handle(FOLDERS_RECENT, async () => {
    const recent = recentFolders(await listHistory(), existsSync, RECENT_FOLDERS);
    knownFolders.hand(recent.map((f) => f.path));
    return recent;
  });
  handle(SETUP_CHECKS, () =>
    setupChecks({
      env: process.env,
      home: homedir(),
      platform: process.platform,
      packaged: app.isPackaged,
      exists: existsSync,
      loadToken: () => loadToken(),
      vcHost: vcHost(vcFolder()),
      notifications: settings.notifications,
      notificationsSupported: Notification.isSupported(),
      dockBadge: settings.dockBadge,
    }),
  );
  handle(SETTINGS_OPEN, (find) => {
    if (find !== undefined && (typeof find !== "string" || find.length > FIND_MAX)) {
      throw new Error("A settings search must be a short string");
    }
    openSettings(find);
  });
  handle(THEME_TOGGLE, () =>
    inTurn(async () => {
      await saveSettings({ theme: otherTheme(nativeTheme.shouldUseDarkColors) });
      await pushSettings();
    }),
  );
  // The session menu's Reset: read each time, since the CLI or Settings may have changed the files.
  handle(CLAUDE_MODE, (cwd) => readDefaultMode(claudeSettingsFile(), knownFolders.check(cwd, app.getPath("home"))));
  handle(CLAUDE_MODEL, () => {
    const now = Date.now();
    if (!modelLabel || now - modelLabel.at > MODEL_LABEL_MS) modelLabel = { at: now, label: readModelLabel() };
    return modelLabel.label;
  });
  handle(HISTORY_LIST, async () => {
    const past = await pastSessions();
    knownFolders.hand(past.map((s) => s.cwd));
    return past;
  });
  handle(HISTORY_DECISIONS, async (): Promise<PastDecision[]> => {
    const vc = await vcHistoryModule();
    const records = await vc.pastDecisions(await pastFolders());
    return records.map(({ session, ...d }) => ({ sessionId: session, ...d }));
  });
  handle(HISTORY_SCREENS, async (): Promise<PastScreen[]> => {
    const vc = await vcHistoryModule();
    // The page gets no paths: a screen row only reopens its session.
    return vc.pastScreens().map((s) => ({ sessionId: s.session, file: s.file, at: s.at }));
  });
  handle(HISTORY_SEARCH, (arg) => {
    const { query, ids } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (typeof query !== "string" || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
      throw new Error("A history search is a query and the session ids to look in");
    }
    return searchHistory(query, ids);
  });
  // Core checks it is a session id before reading anything.
  handle(HISTORY_ARCHIVED, () => settings.archivedSessions);
  handle(HISTORY_ARCHIVE, async (arg) => {
    const { id, archived } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (typeof id !== "string" || !SESSION_ID.test(id) || typeof archived !== "boolean") {
      throw new Error("Archiving takes a past session's id and whether to archive it");
    }
    await inTurn(() => saveSettings(archiveChange(id, archived, settings)));
    return settings.archivedSessions;
  });
  handle(HISTORY_PLANS, () => plans.past(phaseTokens));
  handle(HISTORY_PREVIEW, (id) => {
    if (typeof id !== "string") throw new Error("A past session's id must be a string");
    return historyPreview(id);
  });
  handle(HISTORY_REOPEN, async (id) => {
    const past = await pastSession(id);
    return sessions.reopen(projectFolder(past.cwd, app.getPath("home")), past.sessionId);
  });
  handle(HISTORY_CONTINUE, async (id) => {
    const past = await pastSession(id);
    return sessions.continueFrom(projectFolder(past.cwd, app.getPath("home")), past.sessionId);
  });
}

/** Each past session's transcript and its tokens as last read: a phase that ended doesn't change, so History reads it once. */
const phaseTokensRead = new Map<string, { file: string; mtimeMs: number; tokens: number | null }>();

/** How full a past session's context was at its end, for History's plans; read again only once its transcript changed. */
async function phaseTokens(sessionId: string): Promise<number | null> {
  const known = phaseTokensRead.get(sessionId);
  const file = known?.file ?? findTranscript(sessionId);
  const { mtimeMs } = await stat(file);
  if (known?.file === file && known.mtimeMs === mtimeMs) return known.tokens;
  const tokens = contextTokens(await readFile(file, "utf8"));
  phaseTokensRead.set(sessionId, { file, mtimeMs, tokens });
  return tokens;
}

let sessions: Sessions | null = null;
/** The page's handoff channels, made with the sessions; a phase's end writes and starts from handoffs through them. */
let handoffs: Handoffs | null = null;

app.on("before-quit", (e) => {
  // Answers still in the outbox were meant: they leave first, and the quit comes back once their sessions took them.
  if (needsYou.sending.length > 0) {
    e.preventDefault();
    // A trust answer's "Remember" comes back as a settings write: the quit waits for it, or it is lost.
    // Quits anyway once it has said so: a failed send must not keep the app from quitting.
    void needsYou
      .flush(QUIT_FLUSH_MS)
      .then(() => settingsQueue)
      .catch(showFailure("Some answers may not have reached their sessions", "sending held answers on quit"))
      .then(() => app.quit());
    return;
  }
  quitting = true;
  clearNotices();
  sessions?.stopAll();
  devOpsSync.stop();
});

// Text size: the webPreferences zoom doesn't survive the page's load everywhere (it came back 1 on CI), so each
// window takes it once its page has loaded; Chromium then keeps it for the app:// origin.
app.on("browser-window-created", (_, w) => {
  w.webContents.on("did-finish-load", () => {
    w.webContents.setZoomFactor(zoomFactor(settings.textSize));
    // A load drops inserted styles, so each page takes its look again once any earlier insert has settled.
    const pending = lookStyles.get(w.webContents) ?? Promise.resolve(null);
    lookStyles.set(
      w.webContents,
      pending.then(() => null),
    );
    applyLook(w.webContents);
  });
  reduceMotion(w.webContents);
});

/** The style each window got for Settings' Density, Code font and Accent (its key once inserted), to take out at a change. */
const lookStyles = new WeakMap<Electron.WebContents, Promise<string | null>>();

/** Chained per window, so a quick change and change back never leaves the first insert behind. */
function applyLook(contents: Electron.WebContents): void {
  const before = lookStyles.get(contents) ?? Promise.resolve(null);
  const next = before
    .then(async (old) => {
      if (old) await contents.removeInsertedCSS(old);
      const css = lookCss(settings);
      return css ? contents.insertCSS(css) : null;
    })
    .catch((err: unknown) => {
      log.error("setting the density, code font and accent", err);
      return null;
    });
  lookStyles.set(contents, next);
}

/**
 * Settings' Reduce motion: On makes `prefers-reduced-motion: reduce` true in the window, so every rule that already
 * honours it stills the page, through Chromium's own media emulation (the DevTools protocol, the only way to set a
 * media feature at run time). System clears it.
 */
function reduceMotion(contents: Electron.WebContents): void {
  const on = settings.reduceMotion === "on";
  if (!on && !contents.debugger.isAttached()) return;
  try {
    if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
  } catch (err) {
    // Another DevTools client can hold the window; motion then follows the system there.
    log.error("attaching for reduced motion", err);
    return;
  }
  contents.debugger
    .sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "" }],
    })
    .catch((err: unknown) => log.error("setting reduced motion", err));
}
// A finished turn is seen once any Klådler window is in front: the main one, Settings or the answer panel.
app.on("browser-window-focus", () => {
  doneUnseen = false;
  applyDock();
});
app.on("activate", () => showWindow());
let logsFlushed = false;
app.on("will-quit", (e) => {
  globalShortcut.unregisterAll();
  if (logsFlushed) return;
  // The sessions' last lines, often the ones that say why one stopped, reach their logs before the app ends.
  e.preventDefault();
  logsFlushed = true;
  const flushed = Promise.allSettled([...sessionLogs.values()].map((l) => l.flushed()));
  // On the next turn, not in a microtask: Electron ignores a quit until its will-quit handling has finished, and logs
  // with nothing left to write settle before then.
  void Promise.race([flushed, new Promise((r) => setTimeout(r, LOG_FLUSH_MS))]).then(() =>
    setImmediate(() => app.quit()),
  );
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
  clipboard.writeText(diagnostics(currentVersions(), sessions?.list() ?? [], app.getPath("logs"), mainLog));
}

/** Help › Copy diagnostics: a failure shows as a dialog, since the menu has nowhere else to say it. */
async function copyDiagnostics(): Promise<void> {
  try {
    await writeDiagnostics();
  } catch (err) {
    const id = log.error("copying diagnostics", err);
    dialog.showErrorBox(
      "Klådler could not copy diagnostics",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

let settings: Settings = DEFAULT_SETTINGS;
let settingsWin: BrowserWindow | null = null;
const settingsFile = () => join(app.getPath("userData"), "settings.json");

/** Reads Klådler's settings at launch; an unreadable file is shown, and the defaults hold until the next change. */
async function loadSettings(): Promise<void> {
  try {
    settings = await readSettings(settingsFile());
  } catch (err) {
    const id = log.error("reading the settings", err);
    dialog.showErrorBox(
      "Klådler could not read its settings",
      withErrorId(
        `It uses the defaults, and saves over the file at your next change. ${err instanceof Error ? err.message : String(err)}`,
        id,
      ),
    );
  }
  nativeTheme.themeSource = themeSource(settings.theme);
}

let keyMap: KeyMap = DEFAULT_KEY_MAP;
/** Why keys.json on disk can't be used, while it can't: the map in use is then an older one. */
let keysBroken: string | null = null;
const keysFile = () => join(app.getPath("userData"), "keys.json");

/** Settings › Vim's settings and the key map, as the main window reads them. */
const vimKeys = (): VimKeys => ({ ...vimOf(settings), keys: keyMap });

/** Reads the key map; one that can't be read, or gives a key something else holds, is shown, and the last one holds. */
async function loadKeyMap(): Promise<void> {
  try {
    keyMap = await readKeyMap(keysFile());
    keysBroken = null;
  } catch (err) {
    keysBroken = err instanceof Error ? err.message : String(err);
    const id = log.error("reading the key map", err);
    const keys = Object.values(keyMap).join(", ");
    dialog.showErrorBox(
      "Klådler could not use your key map",
      withErrorId(`It keeps ${keys}. ${err instanceof Error ? err.message : String(err)}`, id),
    );
  }
}

/** Saves a key map Settings › Vim changed, and tells the window at once rather than when the watch hears it. */
async function saveKeyMap(map: KeyMap): Promise<void> {
  await writeKeyMap(keysFile(), map);
  keyMap = map;
  keysBroken = null;
  win?.webContents.send(VIM_CHANGED, vimKeys());
}

/** The key map a Settings change asks for: a key rebound, or the defaults back; null for any other setting. */
function keyMapChange(key: unknown, value: unknown): KeyMap | null {
  const row = (Object.keys(KEY_ROWS) as (keyof typeof KEY_ROWS)[]).find((k) => k === key);
  // Writing the older map in use over a file that can't be read would lose the edit in it; Reset is meant to.
  if (row && keysBroken)
    throw new Error(`Fix keys.json or reset it first, so your edit there isn't lost: ${keysBroken}`);
  if (row) return rebind(keyMap, row, value);
  return key === "resetKeys" ? DEFAULT_KEY_MAP : null;
}

/** Reads the key map at launch, and again whenever it is saved, telling the window each time. */
async function followKeyMap(): Promise<void> {
  await loadKeyMap();
  try {
    watchKeyMap(
      keysFile(),
      () =>
        void loadKeyMap().then(() => {
          win?.webContents.send(VIM_CHANGED, vimKeys());
          return pushSettings();
        }),
      (err) => log.error("watching the key map", err),
    );
  } catch (err) {
    const id = log.error("watching the key map", err);
    dialog.showErrorBox(
      "Klådler can't follow your key map",
      withErrorId(`Changes to keys.json show after a restart. ${err instanceof Error ? err.message : String(err)}`, id),
    );
  }
}

/** A search the palette asked Settings to open at, until the Settings page takes it. */
let pendingFind: string | null = null;
const FIND_MAX = 200;

/** The Settings window (⌘,), one at a time: asking again brings it to the front, searching for `find` if given. */
function openSettings(find?: string): void {
  if (find !== undefined) pendingFind = find;
  if (settingsWin) {
    if (find !== undefined) settingsWin.webContents.send("settings:find");
    settingsWin.focus();
    return;
  }
  const w = new BrowserWindow({
    // DESIGN.md: the Settings window is 1120×800.
    width: 1120,
    height: 800,
    title: "Settings",
    show: false,
    webPreferences: {
      preload: join(root, "dist", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.once("ready-to-show", () => w.show());
  openLinksOnPress(w, () => false);
  // Claude Code's file may have changed in the CLI meanwhile.
  // Only logged: the window keeps what it shows, and a dialog would take the focus and come back on every return.
  w.on("focus", () => pushSettings().catch((err: unknown) => log.error("refreshing Settings on focus", err)));
  w.on("closed", () => {
    settingsWin = null;
    pendingFind = null;
  });
  load(w, SETTINGS_URL, "Settings didn't load", "loading Settings");
  settingsWin = w;
}

/** Only the Settings window's own page reads and changes the settings. */
function fromSettings(e: IpcMainInvokeEvent): boolean {
  return (
    settingsWin !== null &&
    e.sender === settingsWin.webContents &&
    e.senderFrame === settingsWin.webContents.mainFrame &&
    e.senderFrame.url === SETTINGS_URL
  );
}

// One change at a time: two quick picks, or a pick and a trust card, would otherwise write the same file at once.
let settingsQueue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const done = settingsQueue.then(work);
  // The caller gets the failure through `done`; the queue only needs to go on.
  settingsQueue = done.catch(() => undefined);
  return done;
}

/** Writes Klådler's settings with `change`, and applies the theme, text size and ⌥⌘J. Call it in `inTurn`. */
async function saveSettings(change: Partial<Settings>): Promise<void> {
  const next = { ...settings, ...change };
  // Turning ⌥⌘J on fails, unsaved, while another app holds it, so the switch doesn't say On for a dead key.
  if (change.systemJump === true && !holdJump()) {
    throw new Error("Another app holds this key, so Klådler can't take it. Free it there, then turn this on again.");
  }
  await writeSettings(settingsFile(), next);
  settings = next;
  nativeTheme.themeSource = themeSource(settings.theme);
  if (change.systemJump === false) globalShortcut.unregister(JUMP_KEY);
  if (change.dockBadge !== undefined) app.setBadgeCount(settings.dockBadge ? waitingCount() : 0);
  if (change.statusRing !== undefined) applyStatusRing();
  // The theme can change what Auto shows too.
  applyDock();
  applyToWindows(change);
  tellWindow(change);
  if ("countScreens" in change || "queueOrder" in change) needsYou.recount();
  if ("readCode" in change || "neverRead" in change) followReadSettings();
}

/** The settings the main window reads itself: the usage warning, the working spinner and Settings › Vim's. */
function tellWindow(change: Partial<Settings>): void {
  if ("usageWarning" in change) win?.webContents.send(USAGE_WARNING_CHANGED, settings.usageWarning);
  if ("handoffAt" in change) win?.webContents.send(HANDOFF_AT_CHANGED, settings.handoffAt);
  if (change.workingSpinner) win?.webContents.send(SPINNER_CHANGED, settings.workingSpinner);
  if (Object.keys(vimOf(settings)).some((k) => k in change)) win?.webContents.send(VIM_CHANGED, vimKeys());
}

/**
 * After Accounts' Code in PRs and branches or Per-repo opt out changed: the queue of first reads follows, and reads of
 * what Claude may no longer read are forgotten, a running one included once it ends.
 */
function followReadSettings(): void {
  if (inbox.state === "synced") afterSync(inbox);
  else firstReads.stop();
}

/** The settings every window shows alike: text size, reduced motion, density, code font and accent. */
function applyToWindows(change: Partial<Settings>): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (change.textSize) w.webContents.setZoomFactor(zoomFactor(settings.textSize));
    if (change.reduceMotion) reduceMotion(w.webContents);
    if (change.density || change.codeFont || change.accent) applyLook(w.webContents);
  }
}

/** A trust card's "Remember for this folder" (plan M2, S3), as the session reports it. */
function rememberTrust(cwd: string, fingerprint: string): void {
  inTurn(async () => {
    await saveSettings({ trustedFolders: { ...settings.trustedFolders, [cwd]: fingerprint } });
    await pushSettings();
  }).catch((err: unknown) => {
    const id = log.error(`remembering trust in ${cwd}`, err);
    dialog.showErrorBox(
      "Klådler could not remember this folder",
      withErrorId(
        `It trusts it this time, and asks again next time. ${err instanceof Error ? err.message : String(err)}`,
        id,
      ),
    );
  });
}

/** Claude Code's user settings, which its Sessions and Permissions rows read and write (plan M2, S2). */
const claudeSettingsFile = () => join(app.getPath("home"), ".claude", "settings.json");

/** What the Settings window shows; Claude Code's file is read each time, since the CLI may have changed it. */
async function settingsSnapshot(): Promise<SettingsSnapshot> {
  const claude = await readClaudeDefaults(claudeSettingsFile()).catch((err: unknown) => {
    log.error("reading Claude Code's settings", err);
    return { error: err instanceof Error ? err.message : String(err) };
  });
  const home = app.getPath("home");
  const tilde = (file: string) => (file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file);
  return {
    ...settings,
    claude,
    file: tilde(settingsFile()),
    launchAtLogin: launchAtLogin(),
    keyMap,
    keysFile: tilde(keysFile()),
  };
}

const autostartFile = () => join(app.getPath("appData"), "autostart", "kladler.desktop");

/** Settings › General's Launch at login, as the system has it now. */
function launchAtLogin(): boolean {
  return process.platform === "linux" ? existsSync(autostartFile()) : app.getLoginItemSettings().openAtLogin;
}

async function setLaunchAtLogin(value: unknown): Promise<void> {
  if (value !== "on" && value !== "off") throw new Error(`launchAtLogin must be on or off, not ${String(value)}`);
  // A development build would register the bare Electron binary, which opens no app at login.
  if (!app.isPackaged) throw new Error("Launch at login works only in the installed app, not a development build.");
  if (process.platform !== "linux") return app.setLoginItemSettings({ openAtLogin: value === "on" });
  // An AppImage runs from a temporary mount; the system has to start the AppImage file itself.
  await setAutostart(autostartFile(), process.env.APPIMAGE ?? process.execPath, value === "on");
}

async function pushSettings(): Promise<void> {
  settingsWin?.webContents.send("settings:changed", await settingsSnapshot());
}

/** How many projects Settings › Projects lists. */
const PROJECTS = 30;

/** Settings › Projects: one project's unreadable file shows on its own row, not in place of the list. */
async function projectsWithOverrides(): Promise<Project[]> {
  const folders = recentFolders(await listHistory(), existsSync, PROJECTS);
  return Promise.all(
    folders.map(async (f) => ({
      ...f,
      overrides: await readProjectOverrides(f.path).catch((err: unknown) => {
        log.error(`reading ${f.path}'s Claude Code settings`, err);
        return { error: err instanceof Error ? err.message : String(err) };
      }),
    })),
  );
}

function serveSettings(): void {
  ipcMain.handle("settings:reveal-logs", (e) => {
    if (!fromSettings(e)) throw new Error("settings:reveal-logs is only for the Settings window");
    shell.showItemInFolder(log.path);
  });
  ipcMain.handle("settings:about", (e) => {
    if (!fromSettings(e)) throw new Error("settings:about is only for the Settings window");
    app.showAboutPanel();
  });
  ipcMain.handle("settings:copy-diagnostics", (e) => {
    if (!fromSettings(e)) throw new Error("settings:copy-diagnostics is only for the Settings window");
    return writeDiagnostics();
  });
  ipcMain.handle("settings:projects", async (e) => {
    if (!fromSettings(e)) throw new Error("settings:projects is only for the Settings window");
    return projectsWithOverrides();
  });
  ipcMain.handle("settings:set-project", (e, arg: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set-project is only for the Settings window");
    const { path, key, value } = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};
    if (key !== "model" && key !== "defaultMode") throw new Error("A project sets only its model and mode here");
    const change = claudeChangeOf(key, value);
    return inTurn(async () => {
      // Only a folder Claude Code worked in: the window can't name any other folder to write into.
      const project = (await projectsWithOverrides()).find((p) => p.path === path);
      if (!project || !change) throw new Error(`${String(path)} is not one of your projects`);
      await writeClaudeDefault(join(project.path, ".claude", "settings.local.json"), change);
      return projectsWithOverrides();
    });
  });
  ipcMain.handle("settings:open-keys", async (e) => {
    if (!fromSettings(e)) throw new Error("settings:open-keys is only for the Settings window");
    // The system opens only a file that is there: the first Open writes the keys as they are, in turn with Change.
    await inTurn(async () => {
      if (!existsSync(keysFile())) await writeKeyMap(keysFile(), keyMap);
    });
    const failed = await shell.openPath(keysFile());
    if (failed) throw new Error(`Couldn't open ${keysFile()}: ${failed}`);
  });
  ipcMain.handle("settings:get", (e) => {
    if (!fromSettings(e)) throw new Error("settings:get is only for the Settings window");
    return settingsSnapshot();
  });
  ipcMain.handle("settings:take-find", (e) => {
    if (!fromSettings(e)) throw new Error("settings:take-find is only for the Settings window");
    const find = pendingFind;
    pendingFind = null;
    return find;
  });
  ipcMain.handle("settings:repos", (e) => {
    if (!fromSettings(e)) throw new Error("settings:repos is only for the Settings window");
    return inboxRepos(syncedPulls());
  });
  ipcMain.handle("settings:set", (e, key: unknown, value: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set is only for the Settings window");
    const claude = claudeChangeOf(key, value);
    return inTurn(async () => {
      // Against the settings when its turn comes, so two quick changes don't undo each other.
      const keys = keyMapChange(key, value);
      if (claude) await writeClaudeDefault(claudeSettingsFile(), claude);
      else if (key === "launchAtLogin") await setLaunchAtLogin(value);
      else if (keys) await saveKeyMap(keys);
      else if (key === "neverRead") await saveSettings(neverReadChange(value, syncedPulls(), settings.neverRead));
      else await saveSettings(changeOf(key, value, settings));
      await pushSettings();
    });
  });
}

/**
 * Names session `id`'s sidebar row after what its Claude Code session is about: once the process says which session
 * that is, and after each turn, whose spend comes as it ends, when Claude Code has written the prompt and may have
 * named the session anew.
 */
function describeFrom(all: Sessions, id: string, child: SessionProcess): void {
  let claude: string | null = null;
  let asked = 0;
  child.on("message", (data) => {
    const msg = hostMsgOf(data);
    if (msg?.type === "session") claude = msg.id;
    if (!claude || (msg?.type !== "session" && msg?.type !== "spent")) return;
    const n = ++asked;
    // Two reads can overlap (the session's context and a turn's end): only the one asked last names the row.
    describeSession(all, id, claude, () => n === asked);
  });
}

/** Names session `id`'s sidebar row after what its Claude Code session `claude` is about, read from its transcript. */
function describeSession(all: Sessions, id: string, claude: string, latest: () => boolean): void {
  const cwd = all.list().find((s) => s.id === id)?.cwd;
  if (!cwd) return;
  sessionTitle(claude, cwd).then(
    (task) => task && latest() && all.describe(id, task),
    (err: unknown) => log.error(`reading what session ${id} is about`, err),
  );
}

/** The Azure DevOps sign-in (plan M3, R1), kept in the profile with its token encrypted by the OS keychain. */
const devOpsSignIn = () => signInFile(join(app.getPath("userData"), "devops.json"), safeStorage);

/** Who the kept sign-in is, asked of Azure DevOps each time, since a token can be revoked or run out meanwhile. */
async function devOpsState(): Promise<DevOpsState> {
  let via: "token" | "cli" | null = null;
  try {
    const signIn = await devOpsSignIn().read();
    if (!signIn) return { state: "signed-out" };
    via = signIn.kind;
    return { state: "signed-in", via, account: await whoAmI(await authHeader(signIn)), sync: lastSync };
  } catch (err) {
    log.error("reading the Azure DevOps sign-in", err);
    return { state: "error", via, error: err instanceof Error ? err.message : String(err) };
  }
}

/** How the last sync went, for Settings › Accounts; null until the first one ends. */
let lastSync: DevOpsSyncNote | null = null;
/** Your Azure DevOps identity, as the sync now running asked with. */
let devOpsMe: string | null = null;
/** The PR inbox (plan M3, R3), pushed to the window on each change. */
let inbox: Inbox = { state: "signed-out" };
const syncedPulls = () => (inbox.state === "synced" ? inbox.pulls : []);
const seenFile = () => join(app.getPath("userData"), "pull-reviews.json");

function setInbox(next: Inbox): void {
  inbox = next;
  win?.webContents.send(PULLS_CHANGED, inbox);
}

/**
 * The default model's label, kept a minute: asking takes a Claude Code process, and home and the sheet ask as they
 * show. A label only: when Claude Code can't say, the log has why and the picker says "Default model".
 */
const MODEL_LABEL_MS = 60_000;
let modelLabel: { at: number; label: Promise<string | null> } | null = null;

async function readModelLabel(): Promise<string | null> {
  try {
    return await defaultModel(claudeSources(buildSdkEnv(process.env, loadToken())));
  } catch (err) {
    log.warn(`couldn't tell the default model: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** A failed sync keeps the last good pull requests and says why beside them. */
const inboxFailed = (error: string): Inbox =>
  inbox.state === "synced" ? { ...inbox, error } : { state: "failed", error };

/** Each pull request with its first read as it stands now. */
const withReads = (pulls: GroupedPull[]): InboxPull[] => pulls.map((p) => ({ ...p, firstRead: firstReads.stateOf(p) }));

/** Organizations whose pull requests didn't come at all: what was known of them is kept. */
const unread = (failures: SyncFailure[]) => failures.filter((f) => !f.partial).map((f) => f.organization);

async function syncedInbox(result: Synced): Promise<Inbox> {
  const grouped = groupPulls(result.pulls, await readSeen(seenFile()), unread(result.failures));
  await writeSeen(seenFile(), grouped.seen);
  const pulls = withReads(grouped.pulls);
  return { state: "synced", at: result.at.toISOString(), pulls, failures: result.failures, error: null };
}

/** Where Klådler's clones of teammates' repositories and their PR worktrees live (decision 0012). */
const clonesRoot = () => join(app.getPath("userData"), "pull-clones");
/** A read that runs longer than this is stopped and shown as failed. */
const FIRST_READ_MS = 10 * 60_000;

/** One first read in its own process (decision 0007): it answers once and ends. */
function askFirstRead(request: FirstReadRequest): Promise<FirstRead> {
  const host: Host = {
    name: "Claude's first read",
    fork: (cwd) =>
      forkHost(firstReadHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's first read", cwd),
    log,
    timeoutMs: FIRST_READ_MS,
  };
  return askHost(host, request, (value) => {
    const reply = replyOf(value);
    if (reply.type === "read") return reply.read;
    throw new Error(reply.error);
  });
}

/** Checks the pull request out in Klådler's clone, lists its changed files, and asks Claude for a first read. */
async function readPull(pull: GroupedPull): Promise<FirstRead> {
  const signIn = await devOpsSignIn().read();
  if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
  const auth = await authHeader(signIn);
  const cwd = await checkoutPull(clonesRoot(), pull, auth);
  const files = await pullDiff(pull, null, auth, fetch, await pullCache());
  const ask = {
    title: pull.title,
    author: pull.author.name,
    source: pull.source,
    target: pull.target,
    files: files.map(({ path, status, added, removed }) => ({ path, status, added, removed })),
  };
  return askFirstRead({ cwd, ask });
}

/** Claude's next steps on your own pull requests, by head and the threads' comments: a read each, so ask once. */
const nextSteps = new Map<string, Promise<ThreadSuggestion[]>>();

/**
 * Claude's next step for each reviewer's open thread on your own pull request (plan M6 YP5), read-only in Klådler's
 * worktree of the PR like the first read; Settings › Accounts can turn it off. Asked again when the branch moves or a
 * thread gets a comment.
 */
async function suggestNextSteps(pull: InboxPull): Promise<ThreadSuggestion[]> {
  if (!settings.readCode || readable([pull], settings.neverRead).length === 0)
    throw new Error("Settings › Accounts has Claude read no code in this repository");
  const signIn = await devOpsSignIn().read();
  if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
  const auth = await authHeader(signIn);
  // Threads you started yourself are notes to the reviewers, as the author view leaves them out.
  const threads = (await pullThreads(pull, auth, fetch)).filter(
    (t) => (t.status === "active" || t.status === "pending") && t.comments[0]?.author !== pull.author.name,
  );
  if (threads.length === 0) return [];
  const key = `${pull.organization}/${pull.repositoryId}/${pull.id}@${pull.head} ${threads.map((t) => `${t.id}.${t.comments.length}`).join(",")}`;
  const known = nextSteps.get(key);
  if (known !== undefined) return known;
  const read = (async () => {
    const cwd = await checkoutPull(clonesRoot(), pull, auth);
    const files = await pullDiff(pull, null, auth, fetch, await pullCache());
    const ask = {
      title: pull.title,
      source: pull.source,
      target: pull.target,
      files: files.map(({ path, status, added, removed }) => ({ path, status, added, removed })),
      threads: threads.map((t) => ({
        id: t.id,
        path: t.path,
        line: t.line,
        said: t.comments.map((c) => `${c.author}: ${c.text}`),
      })),
    };
    const reply = await askPullHost({ cwd, kind: "threads", ask });
    if (reply.type !== "suggestions") throw new Error("Claude's next steps came back as something else");
    return reply.suggestions;
  })();
  nextSteps.set(key, read);
  // A failed read can be asked again.
  read.catch(() => nextSteps.delete(key));
  return read;
}

/** Claude's reads of pushes, by pull request, head and range, while Klådler runs: one costs a read, so ask once. */
const pushReads = new Map<string, Promise<PushRead>>();

/**
 * Claude's read of one push against an earlier one (plan M3 PC3): what it changed and whether it answers each open
 * thread. Like the first read, it reads only in Klådler's worktree, and Settings › Accounts can turn it off.
 */
function readPush(pull: InboxPull, range: PushRange): Promise<PushRead> {
  if (!settings.readCode || readable([pull], settings.neverRead).length === 0)
    return Promise.reject(new Error("Settings › Accounts has Claude read no code in this repository"));
  const key = `${pull.organization}/${pull.repositoryId}/${pull.id}@${pull.head} ${range.from}-${range.to}`;
  const known = pushReads.get(key);
  if (known !== undefined) return known;
  const read = askPushRead(pull, range);
  pushReads.set(key, read);
  // A failed read can be asked again.
  read.catch(() => pushReads.delete(key));
  return read;
}

async function askPushRead(pull: InboxPull, range: PushRange): Promise<PushRead> {
  const signIn = await devOpsSignIn().read();
  if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
  const auth = await authHeader(signIn);
  if (!(await isLatestPush(pull, range.to, auth, fetch)))
    throw new Error("Claude reads only the latest push: Klådler's copy of the branch is at that one");
  const cwd = await checkoutPull(clonesRoot(), pull, auth);
  const files = await pullDiff(pull, range, auth, fetch, await pullCache());
  const threads = (await pullThreads(pull, auth, fetch)).filter((t) => t.status === "active" || t.status === "pending");
  const ask = {
    title: pull.title,
    author: pull.author.name,
    from: range.from,
    to: range.to,
    files: files.map(({ path, status, added, removed }) => ({ path, status, added, removed })),
    threads: threads.map((t) => ({
      id: t.id,
      path: t.path,
      line: t.line,
      said: t.comments.map((c) => `${c.author}: ${c.text}`),
    })),
  };
  const reply = await askPullHost({ cwd, kind: "push", ask });
  if (reply.type !== "push") throw new Error("Claude's read of a push answered something else");
  return reply.read;
}

/** One of Claude's other reads of a pull request in its own process (decision 0007): it answers once and ends. */
function askPullHost(request: PullAskRequest): Promise<PullAskReply> {
  const name = { push: "Claude's read of a push", question: "Claude's answer", threads: "Claude's next steps" }[
    request.kind
  ];
  const host: Host = {
    name,
    fork: (dir) => forkHost(pullAskHost(root, app.isPackaged ? process.resourcesPath : null), name, dir),
    log,
    timeoutMs: FIRST_READ_MS,
  };
  return askHost(host, request, (value) => {
    const reply = pullAskReplyOf(value);
    if (reply.type === "failed") throw new Error(reply.error);
    return reply;
  });
}

/**
 * Claude's answer to a question about a pull request in the inbox (plan M3 PC4), read-only in Klådler's worktree like
 * the first read, with the questions asked before it in this review. Settings › Accounts can turn it off.
 */
async function askAboutPull(pull: InboxPull, question: string, history: QuestionAsk["history"]): Promise<Answer> {
  if (!settings.readCode || readable([pull], settings.neverRead).length === 0)
    throw new Error("Settings › Accounts has Claude read no code in this repository");
  const signIn = await devOpsSignIn().read();
  if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
  const auth = await authHeader(signIn);
  const cwd = await checkoutPull(clonesRoot(), pull, auth);
  const files = await pullDiff(pull, null, auth, fetch, await pullCache());
  const ask = {
    title: pull.title,
    author: pull.author.name,
    source: pull.source,
    target: pull.target,
    files: files.map(({ path, status, added, removed }) => ({ path, status, added, removed })),
    history,
    question,
  };
  const reply = await askPullHost({ cwd, kind: "question", ask });
  if (reply.type !== "answer") throw new Error("Claude's answer came back as something else");
  return reply.answer;
}

const firstReads = new FirstReads(
  join(app.getPath("userData"), "first-reads.json"),
  (pull) =>
    readPull(pull).catch((err: unknown) => {
      log.error(`Claude's first read of pull request ${pull.id}`, err);
      throw err;
    }),
  () => {
    if (inbox.state === "synced") setInbox({ ...inbox, pulls: withReads(inbox.pulls) });
  },
);

/** After each good sync: reads what waits on you, and removes the worktrees of pull requests no longer open. */
function afterSync(next: Inbox): void {
  if (next.state !== "synced") return;
  // With Code in PRs and branches off Claude reads none, and the reads kept so far are forgotten.
  firstReads.want(settings.readCode ? readable(next.pulls, settings.neverRead) : [], unread(next.failures));
  pruneCheckouts(clonesRoot(), next.pulls).catch((err: unknown) => log.error("removing old PR worktrees", err));
  findNewComments(next.pulls.filter((p) => p.group === "yours")).catch((err: unknown) =>
    log.error("reading new comments on your pull requests", err),
  );
}

const commentsFile = () => join(app.getPath("userData"), "pull-comments.json");
/** New reviewer comments on your own pull requests (plan M6, YP8), as of the last sync; Needs you lists them. */
let freshComments: NewComment[] = [];

/** Everything Needs you holds: the cards and the new comments on your own pull requests (plan M6, YP10). */
const waitingCount = () => needsYou.waiting.length + freshComments.length;

/**
 * New comments after a sync or an open: to the window, into the badge, the Dock icon and the menu bar's count, and an
 * alert for each one a sync just found, by the same settings as a card.
 */
function setComments(next: NewComment[], found = false): void {
  const added = found ? addedComments(freshComments, next) : [];
  const empty = waitingCount() === 0;
  freshComments = next;
  win?.webContents.send(PULLS_COMMENTS_CHANGED, freshComments);
  app.setBadgeCount(settings.dockBadge ? waitingCount() : 0);
  applyDock();
  showTray(needsYou.waiting);
  for (const [i, c] of added.entries()) notifyComment(c, empty && i === 0);
}

/** A reviewer's new comment as a notification while the window is out of sight; a click opens Needs you. */
function notifyComment(c: NewComment, first: boolean): void {
  if (!alert(first)) return;
  const n = new Notification({
    silent: settings.sound === "chime",
    title: `${c.author} commented on !${c.pull}`,
    body: c.text,
  });
  n.on("failed", (_e, error) => log.error("notification failed", error));
  n.on("click", () => jumpTo(null));
  n.show();
}

/**
 * After a sync: your own pull requests' threads, read for comments you haven't seen. A pull request whose threads
 * can't be read keeps the comments it had; the seen ones of pull requests no longer open are forgotten.
 */
async function findNewComments(yours: InboxPull[]): Promise<void> {
  const signIn = await devOpsSignIn().read();
  if (!signIn) return;
  const auth = await authHeader(signIn);
  const seen = await readSeenComments(commentsFile());
  const next: SeenComments = {};
  const fresh: NewComment[] = [];
  for (const pull of yours) {
    const key = commentsKey(pull);
    try {
      const found = newComments(pull, await pullThreads(pull, auth, fetch), seen[key]);
      next[key] = found.seen;
      fresh.push(...found.fresh);
    } catch (err) {
      log.warn(
        `azure devops: couldn't read the threads of !${pull.id} for new comments: ${err instanceof Error ? err.message : String(err)}`,
      );
      if (seen[key]) next[key] = seen[key];
      fresh.push(...freshComments.filter((c) => commentsKey({ ...c, id: c.pull }) === key));
    }
  }
  await writeSeenComments(commentsFile(), next);
  setComments(fresh, true);
}

const devOpsSync = new DevOpsSync(
  () => {
    const path = devOpsSyncPath(root, app.isPackaged ? process.resourcesPath : null);
    if (!existsSync(path))
      throw new Error(`The Azure DevOps sync is not built: ${path} is missing. Run npm run build.`);
    const child = utilityProcess.fork(path, [], { stdio: "pipe", serviceName: "Azure DevOps sync" });
    log.info(`Azure DevOps sync started (pid ${child.pid})`);
    if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => log.info(`azure devops: ${l}`));
    if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => log.warn(`azure devops: ${l}`));
    return child;
  },
  async () => {
    // Asked afresh each time: a CLI token lasts about an hour, and organizations come and go.
    const signIn = await devOpsSignIn().read();
    if (!signIn) throw new Error("Klådler is not signed in to Azure DevOps");
    const auth = await authHeader(signIn);
    const { id, organizations } = await whoAmI(auth);
    devOpsMe = id;
    return { type: "sync", auth, organizations };
  },
  {
    synced(result) {
      lastSync = { at: result.at.toISOString(), pulls: result.pulls.length, failures: result.failures };
      for (const line of result.trace) log.info(`azure devops: ${line}`);
      log.info(`azure devops: ${result.pulls.length} open pull requests`);
      for (const f of result.failures) log.warn(`azure devops: ${f.organization}: ${f.error}`);
      if (!devOpsMe) return;
      // Signed out while this was grouped: the inbox stays signed out.
      const keep = (next: Inbox) => {
        if (!devOpsSync.running) return;
        setInbox(next);
        afterSync(next);
      };
      syncedInbox(result).then(keep, (err: unknown) => {
        const id = log.error("grouping the PR inbox", err);
        keep(inboxFailed(withErrorId(err instanceof Error ? err.message : String(err), id)));
      });
    },
    failed(error) {
      lastSync = { error };
      log.warn(`azure devops: ${error}`);
      setInbox(inboxFailed(error));
    },
  },
);

/** Starts the sync when a sign-in is kept; one that can't be read is shown in Settings › Accounts instead. */
async function startDevOpsSync(): Promise<void> {
  const signIn = await devOpsSignIn()
    .read()
    .catch(() => null);
  if (!signIn) return;
  setInbox({ state: "syncing" });
  devOpsSync.start();
}

/** Settings › Accounts: only the Settings window signs in and out, and it never sees the token again. */
function serveDevOps(): void {
  ipcMain.handle("devops:account", (e) => {
    if (!fromSettings(e)) throw new Error("devops:account is only for the Settings window");
    return devOpsState();
  });
  ipcMain.handle("devops:sign-in", async (e, value: unknown): Promise<DevOpsState> => {
    if (!fromSettings(e)) throw new Error("devops:sign-in is only for the Settings window");
    const signIn = signInOf(value);
    // Kept only once Azure DevOps takes it, so a wrong token never replaces a working sign-in.
    const account = await whoAmI(await authHeader(signIn));
    await devOpsSignIn().write(signIn);
    devOpsSync.start();
    lastSync = null;
    setInbox({ state: "syncing" });
    void devOpsSync.sync();
    return { state: "signed-in", via: signIn.kind, account, sync: null };
  });
  ipcMain.handle("devops:sign-out", (e) => {
    if (!fromSettings(e)) throw new Error("devops:sign-out is only for the Settings window");
    devOpsSync.stop();
    firstReads.stop();
    lastSync = null;
    devOpsMe = null;
    setInbox({ state: "signed-out" });
    return devOpsSignIn().clear();
  });
}

function setMenu(): void {
  const settingsItem = { label: "Settings…", accelerator: "CommandOrControl+,", click: () => openSettings() };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      // The app menu as Electron builds it, with Settings… where macOS puts it.
      ...(process.platform === "darwin"
        ? [
            {
              label: app.name,
              submenu: [
                { role: "about" as const },
                { type: "separator" as const },
                settingsItem,
                { type: "separator" as const },
                { role: "services" as const },
                { type: "separator" as const },
                { role: "hide" as const },
                { role: "hideOthers" as const },
                { role: "unhide" as const },
                { type: "separator" as const },
                { role: "quit" as const },
              ],
            },
            { role: "fileMenu" as const },
          ]
        : [{ label: "File", submenu: [settingsItem, { type: "separator" as const }, { role: "quit" as const }] }]),
      { role: "editMenu" },
      // The View menu without Reload, Reset Zoom and Force Reload: their ⌘R, ⌘0 and ⇧⌘R (Ctrl elsewhere) rename the
      // session, open Needs you and the Review tab, and a menu's key wins over the page's.
      {
        label: "View",
        submenu: [
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          { label: "Reveal logs", click: () => shell.showItemInFolder(log.path) },
          { label: "Copy diagnostics", click: () => void copyDiagnostics() },
          { type: "separator" },
          { label: "Send feedback…", accelerator: "CommandOrControl+Shift+F", click: () => void openFeedback() },
        ],
      },
    ]),
  );
}

app.whenReady().then(async () => {
  // Every window, frame and screen shares the default session: what isn't on the list is refused.
  session.defaultSession.setPermissionRequestHandler((_w, permission, done, d) =>
    done(allowsPermission(permission, d.requestingUrl)),
  );
  session.defaultSession.setPermissionCheckHandler((_w, permission, _origin, d) =>
    allowsPermission(permission, d.requestingUrl ?? ""),
  );
  await loadSettings();
  await followKeyMap();
  serveSettings();
  serveDevOps();
  // Kept reads load before the first sync asks for new ones; without them every waiting PR would be read again.
  await firstReads.load().catch((err: unknown) => log.error("reading first-reads.json", err));
  void startDevOpsSync();
  setMenu();
  const argv = process.argv.slice(app.isPackaged ? 1 : 2);
  try {
    const host = vcHost(vcFolder());
    servePage(join(root, "dist", "renderer"));
    // The window loads the page from Klådler itself once the session takes its tabs.
    // Before the sessions come back, so each one that ran a phase finds its plan again.
    await plans.load().catch((err: unknown) => {
      const id = log.error("reading plans.json", err);
      dialog.showErrorBox(
        "Klådler can't read its plan runs",
        withErrorId(err instanceof Error ? err.message : String(err), id),
      );
    });
    // Before the sessions start, whose first asks would otherwise be written over by the file's.
    await earlier.load(Date.now()).catch((err: unknown) => {
      const id = log.error("reading needs-you-history.json", err);
      dialog.showErrorBox(
        "Klådler can't read Needs you's history",
        withErrorId(`${err instanceof Error ? err.message : String(err)}\n\nIt starts a new one.`, id),
      );
    });
    const all = sessionsFor(host, vcPassThrough(argv));
    sessions = all;
    const { first, failures } = await openSessions(all, argv);
    const showFailures = (title: string, list: string[]) => {
      // Quitting stops the sessions still starting: that is no failure to show.
      if (list.length === 0 || quitting) return;
      dialog.showErrorBox(title, [...list, "Klådler won't try these again on the next launch."].join("\n\n"));
    };
    if (!first) {
      showFailures("Klådler could not start vc", await failures);
      return app.quit();
    }
    // The window doesn't wait for the sessions coming back: they join its sidebar as each one is ready. With none
    // back it stays open, so a session can be started again or a new one started from it.
    void failures.then((list) =>
      showFailures(
        all.list().some((s) => s.state === "running") ? "Some sessions didn't come back" : "No sessions came back",
        list,
      ),
    );
    serveSessions(sessions, first, PAGE_URL);
    serveNeedsYou(PAGE_URL);
    serveReview();
    handoffs = new Handoffs({
      sessions,
      plans,
      ask: (request, parse) => askHost(handoffHostOf(), request, parse),
      yourPulls,
      log,
    });
    serveHandoffs(handoffs);
    servePlans(sessions);
    serveUsage();
    serveFeedback(PAGE_URL);
    servePulls();
    win = createWindow(PAGE_URL);
    applyJump();
    applyDock();
    // Auto follows the system's appearance while the theme is System.
    nativeTheme.on("updated", () => applyDock());
    applyStatusRing();
    // Made hidden once the window has its page, so the first click shows a page that has loaded.
    win.webContents.once("did-finish-load", () => {
      panel ??= createPanel();
    });
  } catch (err) {
    const id = log.error("starting vc", err);
    dialog.showErrorBox(
      "Klådler could not start vc",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
    app.quit();
  }
});
