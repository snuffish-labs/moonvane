// Klådler: an Electron window around vc. The main process runs each session as vc's session host in a
// utilityProcess in a project folder (src/sessions.ts), serves vc's page itself, and follows each session's cards over
// its process's port so that they reach the user as notifications while the window is hidden, minimised or behind
// another app.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, release } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  AzureDevOps,
  askOf,
  inboxRepos,
  postOf,
  pullKeyOf,
  rangeOf,
  readReply,
  signInFile,
  signInOf,
} from "@kladler/azure-devops";
import type { InboxPull } from "@kladler/azure-devops/protocol";
import { listHistory, recentFolders, sessionTitle } from "@kladler/core/history";
import { askHost, type Host, type HostProcess } from "@kladler/core/host-ask";
import { answerMsgOf, type HostMsg } from "@kladler/core/protocol";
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
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
} from "electron";
import { Alerts, type TrayEntry } from "./alerts.js";
import { dirFromArgv } from "./cli-launch.js";
import { contextMenuFor } from "./context-menu.js";
import { diagnostics, type Versions } from "./diagnostics.js";
import {
  createOpenFileQueue,
  DOCK_RECENT_FOLDERS,
  type DockMenuItem,
  dockFolders,
  dockMenuFor,
  folderFromSecondInstance,
} from "./dock.js";
import { ErrorBannerQueue } from "./error-banner.js";
import { redact } from "./feedback.js";
import { FEEDBACK_REPO, fileIssue, ghToken, sendFeedback } from "./feedback-issue.js";
import { type LineLog, openLineLog, openLog, shownWith, withErrorId } from "./log.js";
import { serveSessions } from "./main-sessions.js";
import { MainSettings } from "./main-settings.js";
import { NeedsYou } from "./needs-you.js";
import { Plans } from "./plans.js";
import { HostRegistry, QuitSequence } from "./quit.js";
import { Reviews } from "./review.js";
import { KILL_MS, SessionPool } from "./session-pool.js";
import { Sessions } from "./sessions.js";
import {
  allowsPermission,
  appLogsDir,
  devOpsSyncPath,
  hasUserDataDirSwitch,
  KnownFolders,
  onWindowClose,
  opensExternally,
  PAGE_CSP,
  PAGE_ORIGIN,
  PAGE_URL,
  PANEL_URL,
  pageFile,
  pinnedUserDataDir,
  readOnlyHost,
  SETTINGS_URL,
  sessionArgs,
  shouldAttachLiveKey,
  staysInSubframe,
  staysInWindow,
  userPresses,
  vcHome,
  vcHost,
} from "./shell.js";
import { spendFile } from "./spend.js";
import { WorkspaceStore } from "./workspace-store.js";

/** This repository: main.js runs from dist/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vcFolder = () => vcHome(root, process.env, app.isPackaged ? process.resourcesPath : null);

/** 1 MB a file, two old files kept: enough for a few days of the main process. */
const LOG_BYTES = 1_000_000;
// Pin the profile and log folders (Klådler on macOS despite the ASCII bundle name; kladler on Linux) unless an
// explicit --user-data-dir isolates the launch.
const explicitProfile = hasUserDataDirSwitch(process.argv, app.commandLine.hasSwitch("user-data-dir"));
const pinnedProfile = pinnedUserDataDir(process.platform, app.getPath("appData"), explicitProfile);
if (pinnedProfile) app.setPath("userData", pinnedProfile);
app.setAppLogsPath(
  appLogsDir(process.platform, app.getPath("home"), join(app.getPath("userData"), "logs"), explicitProfile),
);
const log = openLog(app.getPath("logs"), "main", LOG_BYTES);
log.info(`Klådler ${app.getVersion()} started (${process.platform}, Electron ${process.versions.electron})`);

/** Non-modal runtime error banners pushed to the main window (src/ipc.ts's ErrorsBridge; written in src/preload.cts too). */
const ERRORS_GET = "errors:get";
const ERRORS_CHANGED = "errors:changed";
const ERRORS_DISMISS = "errors:dismiss";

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
    reportError("Klådler hit an error", withErrorId(err instanceof Error ? err.message : String(err), id));
  });
}

/** Push channels main sends to the window and panel; invoke/on channels for sessions live in src/main-sessions.ts. */
const SESSIONS_CHANGED = "sessions:changed";
const WORKSPACES_CHANGED = "workspaces:changed";
const USAGE_WARNING = "usage:warning";
const USAGE_WARNING_CHANGED = "usage:warning-changed";
const HANDOFF_AT = "handoff:at";
const HANDOFF_AT_CHANGED = "handoff:at-changed";
const SPINNER = "look:spinner";
const SPINNER_CHANGED = "look:spinner-changed";
const VIM = "keys:vim";
const VIM_CHANGED = "keys:vim-changed";
const PLAN_CHANGED = "plan:changed";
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
const PULLS_READ = "pulls:read";
const PULLS_ITERATIONS = "pulls:iterations";
const PULLS_PUSH_READ = "pulls:push-read";
const PULLS_ASK = "pulls:ask";
const PULLS_POST = "pulls:post";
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

// Single-instance lock is scoped per userData dir, so isolated --user-data-dir / test launches still run in parallel.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

/** `--dir <path>` or KLADLER_DIR. Everything after `--` goes to vc. */
function projectDir(argv: string[]): string | null {
  return dirFromArgv(argv, process.env.KLADLER_DIR);
}

/** Starts a session in `dir` from an OS entry point (Dock drop, Dock menu, or `kladler .` second instance). */
function openFolderInSession(dir: string): void {
  knownFolders.hand([dir]);
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  if (!sessions) return;
  sessions
    .start(dir, null)
    .then(() => showWindow(), showFailure("Klådler couldn't start a session", `starting a session in ${dir}`));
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
    reportError("Klådler couldn't open the folder", parsed.error);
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
  try {
    const recent = recentFolders(await listHistory(), existsSync, DOCK_RECENT_FOLDERS);
    if (gen !== dockMenuGen) return;
    knownFolders.hand(recent.map((f) => f.path));
    const folders = dockFolders(sessions?.list().map((s) => s.cwd) ?? [], recent, DOCK_RECENT_FOLDERS);
    app.dock.setMenu(Menu.buildFromTemplate(dockMenuTemplate(dockMenuFor(folders))));
  } catch (err) {
    log.warn(`couldn't refresh the Dock menu: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** In the profile, beside the logs' folder: the sessions open when Klådler last ran and their workspaces (plan M2, M8). */
const workspaceStore = new WorkspaceStore({
  file: join(app.getPath("userData"), "open-sessions.json"),
  onChange: (next) => win?.webContents.send(WORKSPACES_CHANGED, next),
  onSaveError: (err) => {
    const id = log.error("saving the open sessions", err);
    reportError(
      "Klådler can't remember its sessions",
      withErrorId(`They won't come back on the next launch. ${err instanceof Error ? err.message : String(err)}`, id),
    );
  },
  onError: (what, err) => {
    const id = log.error(what, err);
    return withErrorId(`${what}: ${err instanceof Error ? err.message : String(err)}`, id);
  },
});
/** What sessions spent each day, for the usage popover. */
const spend = spendFile(join(app.getPath("userData"), "spend.json"));
/** Session display details for Needs you's Earlier history and the Status ring tray. */
function sessionMeta(id: string): { sessionName: string; cwd: string; claudeSession: string | null } {
  const info = sessions?.list().find((s) => s.id === id);
  const cwd = info?.cwd ?? "";
  return {
    sessionName: info?.title ?? info?.task ?? (cwd ? basename(cwd) : `Session ${id}`),
    cwd,
    claudeSession: sessions && info ? sessions.claudeSession(id) : null,
  };
}
/** Plan runs, phase checks and handoffs (plan M4, decision 0017): one deep module owning plans.json, watchers and handoffs. */
const plans = new Plans({
  file: join(app.getPath("userData"), "plans.json"),
  sessions: () => sessions,
  ask: (request, parse) => askHost(handoffHostOf(), request, parse),
  pickPlan: pickPlanFile,
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  yourPulls: () => yourPulls(),
  phaseEnd: () => settingsStore.current.phaseEnd,
  onPlanChanged: (id, view) => win?.webContents.send(PLAN_CHANGED, id, view),
  onPhaseDone: (id, done) => win?.webContents.send(PHASE_DONE, id, done),
  onPhaseNext: (step) => win?.webContents.send(PHASE_NEXT, step),
  onRunError: (err) => {
    const id = log.error("following a plan run", err);
    reportError("Klådler lost track of a plan run", withErrorId(err instanceof Error ? err.message : String(err), id));
  },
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
      "Klådler can't write a session's log",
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
const knownFolders = new KnownFolders(() => sessions?.list().map((s) => s.cwd) ?? []);

/**
 * Each session runs vc's session host in a utilityProcess (plan 0d1, step 2a) on Electron's own Node, so a Finder
 * launch needs no Node on PATH, and Electron reaps it when the app quits.
 */
/** A message from a session's active host about the session itself: turns, trust, spend, phase_done and title. */
function fromHost(all: Sessions, id: string, msg: HostMsg): void {
  if (msg.type === "ready") plans.onHostReady(id);
  if (msg.type === "turn") void reviews.turnStarted(id);
  if (msg.type === "turn" || msg.type === "idle") alerts.onTurn(id, msg.type === "turn");
  if (msg.type === "trust") settingsStore.rememberTrust(msg.cwd, msg.fingerprint);
  if (msg.type === "phase-done") plans.calledDone(id);
  // The popover reads the same file, so a failure here shows there.
  if (msg.type === "spent") spend.add(msg.usd, Date.now()).catch((err: unknown) => log.error("adding spend", err));
  if (msg.type === "session") void needsYou.sessionLearned(id, msg.id);
  if (msg.type === "session" || msg.type === "spent") {
    const claude = all.claudeSession(id);
    if (claude) {
      const n = (describeGen.get(id) ?? 0) + 1;
      describeGen.set(id, n);
      // Two reads (or a read from before a restart) can overlap: only the newest names the row.
      describeSession(all, id, claude, () => describeGen.get(id) === n);
    }
  }
}

function sessionsFor(host: string, extra: string[]): Sessions {
  sessionPool ??= new SessionPool({
    fork: () => {
      if (!existsSync(host)) throw new Error(`vc is not built: ${host} is missing. Run npm run vc:build.`);
      return utilityProcess.fork(host, ["--pool"], {
        stdio: "pipe",
        serviceName: "vc session",
        env: {
          ...process.env,
          KLADLER_PAGE_ORIGIN: PAGE_ORIGIN,
          KLADLER_LIVE_KEY: liveKey,
        },
      });
    },
    makeChannel: () => new MessageChannelMain(),
    onPoolLog: (stream, chunk) => {
      const text = chunk.toString();
      if (stream === "stderr") {
        process.stderr.write(text);
        if (text.trim()) log.warn(`vc session pool: ${text.trimEnd()}`);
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
      const said = `didn't exit within ${KILL_MS / 1000} s of stop, so Klådler sent the pool SIGKILL (pid ${pid})${started}`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
    onHung: (id) => {
      const said = `didn't exit within ${KILL_MS / 1000} s of stop while sibling sessions are running, so Klådler detached it without killing the shared pool`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
  });
  const pool = sessionPool;
  const all: Sessions = new Sessions(
    (cwd, start, id) =>
      pool.spawn(id, cwd, sessionArgs(extra, start), JSON.stringify(settingsStore.current.trustedFolders)),
    {
      forked(id, child) {
        // Any lingering cards from a replaced run leave before the new host posts its list.
        needsYou.onSessionEnded(id);
        // Any in-flight title read from an earlier run of this session id is now stale.
        describeGen.set(id, (describeGen.get(id) ?? 0) + 1);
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
      },
      badMessage(id, data) {
        log.warn(`ignored a message from the session in ${id}: ${JSON.stringify(data).slice(0, 200)}`);
      },
      exited(id) {
        needsYou.onSessionEnded(id);
      },
      changed(list) {
        const activeIds = new Set(list.map((s) => s.id));
        for (const s of list) void reviews.track(s.id, s.cwd);
        reviews.prune(activeIds);
        for (const id of describeGen.keys()) if (!activeIds.has(id)) describeGen.delete(id);
        for (const id of sessionLogs.keys()) if (!activeIds.has(id)) dropSessionLog(id);
        alerts.onSessionsChanged(list);
        win?.webContents.send(SESSIONS_CHANGED, list);
        panel?.webContents.send(SESSIONS_CHANGED, list);
        workspaceStore.syncSessions(all);
        const claudeSessions = list.map((s) => ({ id: s.id, claude: all.claudeSession(s.id) }));
        void plans.sync(claudeSessions);
        void refreshDockMenu();
      },
      died(info) {
        const id = log.error(`session ${info.id} in ${info.cwd} stopped (${info.exitCode})`, info.error);
        reportError("A session stopped", withErrorId(info.error ?? "", id));
      },
    },
  );
  return all;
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
  // Only direct subframe loads initiated by Klådler's own page onto a loopback Live port: never nested frames,
  // fetches, vc's `/cap/` screen routes, or an iframe navigating itself to another loopback port.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["http://127.0.0.1:*/*"] }, (d, done) => {
    const attach = shouldAttachLiveKey({
      url: d.url,
      resourceType: d.resourceType,
      fromMainWindow: win !== null && d.webContents === win.webContents,
      isDirectChild: win !== null && d.frame?.parent === win.webContents.mainFrame,
      initiatorOrigin: d.initiatorOrigin,
    });
    if (attach) return done({ requestHeaders: { ...d.requestHeaders, "x-kladler-live": liveKey } });
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(d.requestHeaders)) {
      if (k.toLowerCase() !== "x-kladler-live") headers[k] = v;
    }
    done({ requestHeaders: headers });
  });
}

/** Hands a web or Claude app link to its app, when `asked` says the user wanted it: the one path every link takes. */
function openInBrowser(target: string, asked: () => boolean): void {
  if (!opensExternally(target))
    return void log.warn(`didn't open ${target}: Klådler opens only web and Claude app links`);
  if (!asked()) return void log.warn(`didn't open ${target}: no click or key press asked for it`);
  shell.openExternal(target).catch(showFailure("Klådler couldn't open the link", `opening ${target}`));
}

/** The OS's menu for text, links and images, which Electron shows only when a window asks for it. */
function attachContextMenu(w: BrowserWindow): void {
  w.webContents.on("context-menu", (_e, params) => {
    const entries = contextMenuFor(params);
    if (entries.length === 0) return;
    const wc = w.webContents;
    const items = entries.map((entry): MenuItemConstructorOptions => {
      if ("separator" in entry) return { type: "separator" };
      const { label, enabled } = entry;
      const click = (): void => {
        switch (entry.action) {
          case "replace-word":
            wc.replaceMisspelling(entry.word);
            break;
          case "add-to-dictionary":
            wc.session.addWordToSpellCheckerDictionary(params.misspelledWord);
            break;
          case "cut":
            wc.cut();
            break;
          case "copy":
            wc.copy();
            break;
          case "paste":
            wc.paste();
            break;
          case "select-all":
            wc.selectAll();
            break;
          case "open-link":
            // The menu click is the user's ask, so no press is needed as for a link the page opens.
            openInBrowser(params.linkURL, () => true);
            break;
          case "copy-link":
            clipboard.writeText(params.linkURL);
            break;
          case "copy-image":
            wc.copyImageAt(params.x, params.y);
            break;
        }
      };
      return { label, enabled, click };
    });
    Menu.buildFromTemplate(items).popup({ window: w });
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
  const open = (target: string) => openInBrowser(target, () => presses.take());
  w.webContents.setWindowOpenHandler(({ url: target }) => {
    open(target);
    return { action: "deny" };
  });
  w.webContents.on("will-navigate", (e, target) => {
    if (staysIn(target)) return;
    e.preventDefault();
    open(target);
  });
  w.webContents.on("will-frame-navigate", (e) => {
    if (e.isMainFrame) return;
    const current = e.frame?.url ?? "";
    if (
      staysInSubframe({
        target: e.url,
        current,
        parentUrl: e.frame?.parent?.url ?? null,
        initiatorUrl: e.initiator?.url ?? null,
        isDirectChild: e.frame?.parent === w.webContents.mainFrame,
        staysIn,
      })
    )
      return;
    e.preventDefault();
    // Only a loaded frame navigating itself can be a user clicking a link; a blank nested iframe never opens a tab.
    if (current !== "" && current !== "about:blank" && current !== "about:srcdoc") open(e.url);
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
  attachContextMenu(w);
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
  w.on("focus", () => alerts.onMainWindowFocused());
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

let tray: Tray | null = null;
/** Generation per session for transcript title reads, so a restart or newer read drops older results. */
const describeGen = new Map<string, number>();

/**
 * The menu bar's Spark. Only macOS recolours a template image for a light or dark menu bar; a Linux panel would draw
 * its black glyph as it is, so it gets the app icon, which reads on both.
 */
function trayIcon(): Electron.NativeImage {
  const icons = join(root, "assets", "icons");
  if (process.platform === "darwin") return nativeImage.createFromPath(join(icons, "trayTemplate.png"));
  return nativeImage.createFromPath(join(icons, "icon.png")).resize({ height: 22 });
}

/** The menu-bar status ring: the Spark, the count of waiting items, and a menu to answer or open them while minimised. */
function showTray(count: number, entries: readonly TrayEntry[]): void {
  if (!tray) return;
  // macOS shows text beside the icon; elsewhere the count is in the tooltip only.
  tray.setTitle(count > 0 ? String(count) : "");
  tray.setToolTip(count > 0 ? `Klådler · ${count} waiting` : "Klådler · nothing waits");
  const items = entries.map((e) => {
    // Off macOS a menu label's `&` marks a mnemonic, so `a && b` would read `a & b`.
    const label = process.platform === "darwin" ? e.label : e.label.replaceAll("&", "&&");
    if (e.kind === "comment") {
      return { label, click: () => jumpTo(null) };
    }
    return {
      label,
      submenu: [
        ...e.answers.map((answer, index) => ({
          label: answer,
          click: () => alerts.answerFromOutside(e.sessionId, e.cardId, index),
        })),
        ...(e.answers.length > 0 ? [{ type: "separator" as const }] : []),
        { label: "Open in Needs you", click: () => jumpTo(e.cardId) },
      ],
    };
  });
  trayMenu = Menu.buildFromTemplate([
    ...(items.length > 0 ? items : [{ label: "Nothing needs you", enabled: false }]),
    { type: "separator" },
    { label: "Answer in a panel", click: () => showPanel() },
    { label: "Open Klådler", click: () => showWindow() },
  ]);
  // On macOS a click opens the panel and a right-click the menu; Linux panels only ever show the menu.
  if (process.platform !== "darwin") tray.setContextMenu(trayMenu);
}

/** Puts the Spark in the menu bar, or takes it out, as Settings › Needs you & alerts has it. */
function applyStatusRing(): void {
  if (!settingsStore.current.statusRing) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (tray) return;
  tray = new Tray(trayIcon());
  tray.on("click", () => showPanel());
  if (process.platform === "darwin") tray.on("right-click", () => trayMenu && tray?.popUpContextMenu(trayMenu));
  alerts.refreshTray();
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
      preload: join(root, "dist", "preload-panel.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  attachContextMenu(w);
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
  if (settingsStore.current.systemJump && !holdJump())
    log.warn(`${JUMP_KEY} is taken by another app, so it won't bring Klådler forward on the next waiting card`);
}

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
  updateTray: (count, entries) => showTray(count, entries),
  showWindow,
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

const needsYou = new NeedsYou(
  {
    opened: (item, first) => alerts.onCardOpened(item, first),
    closed: (item) => alerts.onCardClosed(item),
    changed(waiting, sending) {
      alerts.onQueueChanged(waiting, sending);
      win?.webContents.send(NEEDS_YOU_QUEUE, waiting, sending, settingsStore.current.queueOrder);
      panel?.webContents.send(NEEDS_YOU_QUEUE, waiting, sending, settingsStore.current.queueOrder);
    },
    earlierChanged: (asks) => win?.webContents.send(NEEDS_YOU_EARLIER, asks),
  },
  (sessionId, msg) => sessions?.send(sessionId, msg) ?? false,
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

/** The value's `range`, once `pullKeyOf` has checked the value is an object. */
const rangeIn = (value: unknown) => rangeOf((value as Record<string, unknown>).range);

/** The PR inbox for Klådler's page; the pushes on `PULLS_CHANGED` follow. Each value is checked here, at the edge. */
function servePulls(): void {
  handle(PULLS_GET, () => devOps.state());
  handle(PULLS_DIFF, (value) => devOps.diff(pullKeyOf(value), rangeIn(value)));
  handle(PULLS_LINES, (blob) => {
    if (typeof blob !== "string") throw new Error("A blob id is text");
    return devOps.lines(blob);
  });
  handle(PULLS_THREADS, (value) => devOps.threads(pullKeyOf(value)));
  handle(PULLS_FIX_STATE, (value) => devOps.fixState(pullKeyOf(value)));
  handle(PULLS_PUSH, (value) => devOps.push(pullKeyOf(value)));
  handle(PULLS_RE_REVIEW, (value) => {
    const key = pullKeyOf(value);
    const { text } = value as Record<string, unknown>;
    if (typeof text !== "string" || text.trim() === "") throw new Error("Asking for re-review needs some text");
    return devOps.reReview(key, text);
  });
  ipcMain.handle(PULLS_COMMENTS, (e) => {
    if (!fromPage(e, PAGE_URL) && !fromPanel(e)) throw new Error(`${PULLS_COMMENTS} is only for Klådler's page`);
    return devOps.comments();
  });
  handle(PULLS_SEEN, (value) => devOps.seen(pullKeyOf(value)));
  handle(PULLS_READ, (value) => devOps.readYours(pullKeyOf(value)));
  handle(PULLS_SUGGEST, (value) => devOps.suggest(pullKeyOf(value)));
  handle(PULLS_BRING_IN, (value) => devOps.bringIn(pullKeyOf(value)));
  handle(PULLS_REPLY, (value) => devOps.reply(pullKeyOf(value), readReply(value)));
  handle(PULLS_FIX, async (value) => {
    const cwd = await devOps.fix(pullKeyOf(value));
    knownFolders.hand([cwd]);
    return cwd;
  });
  handle(PULLS_ITERATIONS, (value) => devOps.iterations(pullKeyOf(value)));
  handle(PULLS_PUSH_READ, (value) => {
    const key = pullKeyOf(value);
    const range = rangeIn(value);
    if (!range) throw new Error("Claude reads a push against another one");
    return devOps.readPush(key, range);
  });
  handle(PULLS_ASK, (value) => {
    const key = pullKeyOf(value);
    const { question, history } = askOf(value);
    return devOps.ask(key, question, history);
  });
  handle(PULLS_POST, (value) => devOps.post(pullKeyOf(value), postOf(value)));
  handle("pulls:open-file", (repoKey, path, line) =>
    shell.openExternal(settingsStore.repoFileLink(repoKey, path, line)),
  );
  handle("pulls:repo-checkouts", () => settingsStore.current.repoCheckouts);
}

function serveUsage(): void {
  // The Klådler settings the window reads; the Settings window owns the rest.
  handle(USAGE_WARNING, () => settingsStore.current.usageWarning);
  handle(HANDOFF_AT, () => settingsStore.current.handoffAt);
  handle(SPINNER, () => settingsStore.current.workingSpinner);
  handle(VIM, () => settingsStore.vimKeys());
  handle(USAGE_DAYS, () => spend.days(Date.now()));
}

/** Non-modal runtime error banners for the main window: buffered initial list and dismissal. */
function serveErrors(): void {
  handle(ERRORS_GET, () => errorBanners.list());
  handle(ERRORS_DISMISS, (id) => {
    if (typeof id !== "string") throw new Error("An error id must be a string");
    errorBanners.dismiss(id);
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

/** Every active `askHost` utilityProcess (handoffs, Ask phase N, PR reads and PR questions), killed on quit. */
const readOnlyHosts = new HostRegistry();

/** Forks a host module of Klådler's build in `cwd`, for one ask. */
function forkHost(path: string, name: string, cwd: string): HostProcess {
  if (!existsSync(path)) throw new Error(`${name} is not built: ${path} is missing. Run npm run vc:build.`);
  return readOnlyHosts.track(utilityProcess.fork(path, [], { stdio: "pipe", serviceName: name, cwd }));
}

/**
 * A read-only fork of a session in its own process: it answers once, with the outline (a handoff) or the answer to a
 * question (Ask phase N), and stops itself after 5 minutes (with main's watchdog behind it).
 */
const handoffHostOf = (): Host => ({
  name: "Claude's handoff",
  fork: (cwd) => forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's handoff", cwd),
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
const yourPulls = (): InboxPull[] | null => {
  const inbox = devOps.state();
  return inbox.state === "synced" ? inbox.pulls.filter((p) => p.group === "yours") : null;
};

/** The Needs you queue for the window (plan step 4): read it, answer a card in it, and ⌘J through it. */
function serveNeedsYou(appUrl: string): void {
  const refuse = (e: IpcMainInvokeEvent, what: string) => {
    log.warn(`refused ${what} to ${e.senderFrame?.url ?? "a frame that is gone"}`);
    throw new Error(`Klådler refused ${what}: it may come only from its window.`);
  };
  ipcMain.handle(NEEDS_YOU_GET, (e) =>
    fromPage(e, appUrl) || fromPanel(e)
      ? { waiting: needsYou.waiting, sending: needsYou.sending, order: settingsStore.current.queueOrder }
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
    fromPage(e, appUrl) ? needsYou.earlier : refuse(e, "Needs you's earlier asks"),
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

let sessions: Sessions | null = null;
let sessionPool: SessionPool | null = null;

/** How long quitting waits for sessions to exit cleanly before killing the shared pool process. */
const QUIT_DRAIN_MS = 3_000;
/** How long quitting waits for queued open-sessions.json and settings writes to land on disk. */
const STORE_FLUSH_MS = 2_000;

const quitSequence = new QuitSequence({
  hasPendingAnswers: () => needsYou.sending.length > 0 || needsYou.flushing,
  // A trust answer's "Remember" comes back as a settings write: the quit waits for it, or it is lost.
  // Quits anyway once it has said so: a failed send must not keep the app from quitting.
  flushAnswers: () =>
    needsYou
      .flush(QUIT_FLUSH_MS)
      .then(() => settingsStore.flushed())
      .catch(showFailure("Some answers may not have reached their sessions", "sending held answers on quit"))
      .then(() => undefined),
  beginShutdown: () => {
    quitting = true;
    workspaceStore.freezeForQuit();
    settingsStore.dispose();
    alerts.clearAll();
    readOnlyHosts.dispose();
    devOps.stop();
  },
  drainSessions: () => {
    const active = sessions;
    if (!active) return Promise.resolve();
    return Promise.allSettled(active.list().map((s) => Promise.resolve().then(() => active.stop(s.id)))).then(
      () => undefined,
    );
  },
  disposePool: () => sessionPool?.dispose(),
  flushStores: () => Promise.allSettled([workspaceStore.flushed(), settingsStore.flushed()]).then(() => undefined),
  flushLogs: () => Promise.allSettled([...sessionLogs.values()].map((l) => l.flushed())).then(() => undefined),
  // On the next turn, not in a microtask: Electron ignores a quit until its current quit event handling returns.
  retriggerQuit: () => setImmediate(() => app.quit()),
  unregisterShortcuts: () => globalShortcut.unregisterAll(),
  drainTimeoutMs: QUIT_DRAIN_MS,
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
// A finished turn is seen once any Klådler window is in front: the main one, Settings or the answer panel.
app.on("browser-window-focus", () => alerts.onAnyWindowFocused());
app.on("activate", () => showWindow());
app.on("will-quit", (e) => quitSequence.onWillQuit(e));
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

/** Help › Copy diagnostics: a failure shows in the inline error banner. */
async function copyDiagnostics(): Promise<void> {
  try {
    await writeDiagnostics();
  } catch (err) {
    const id = log.error("copying diagnostics", err);
    reportError(
      "Klådler could not copy diagnostics",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

let settingsWin: BrowserWindow | null = null;

/** Klådler's settings, key map, Claude Code defaults and window look (src/main-settings.ts). */
const settingsStore = new MainSettings({
  settingsFile: join(app.getPath("userData"), "settings.json"),
  keysFile: join(app.getPath("userData"), "keys.json"),
  home: app.getPath("home"),
  appData: app.getPath("appData"),
  platform: process.platform,
  isPackaged: app.isPackaged,
  // An AppImage runs from a temporary mount; the system has to start the AppImage file itself.
  linuxExecPath: process.env.APPIMAGE ?? process.execPath,
  log,
  onError: (title, detail) => reportError(title, detail),
  setThemeSource: (source) => {
    nativeTheme.themeSource = source;
  },
  isDark: () => nativeTheme.shouldUseDarkColors,
  holdJump,
  unregisterJump: () => globalShortcut.unregister(JUMP_KEY),
  applyStatusRing,
  windows: () => BrowserWindow.getAllWindows().map((w) => w.webContents),
  sendSettingsChanged: (snapshot) => settingsWin?.webContents.send("settings:changed", snapshot),
  hasSettingsWindow: () => settingsWin !== null,
  notifyMain: {
    usageWarning: (percent) => win?.webContents.send(USAGE_WARNING_CHANGED, percent),
    handoffAt: (percent) => win?.webContents.send(HANDOFF_AT_CHANGED, percent),
    workingSpinner: (spinner) => win?.webContents.send(SPINNER_CHANGED, spinner),
    vimKeys: (vim) => win?.webContents.send(VIM_CHANGED, vim),
    repoCheckouts: (checkouts) => win?.webContents.send("pulls:repo-checkouts-changed", checkouts),
  },
  onSettingsChanged: () => alerts.onSettingsChanged(),
  onQueueSettingsChanged: () => needsYou.recount(),
  onReadSettingsChanged: () => devOps.readSettingsChanged(),
  syncedPulls,
  loginItem: {
    get: () => app.getLoginItemSettings().openAtLogin,
    set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),
  },
  openPath: (file) => shell.openPath(file),
  listHistory,
});

/** The Settings window (⌘,), one at a time: asking again brings it to the front, searching for `find` if given. */
function openSettings(find?: string): void {
  if (find !== undefined) settingsStore.setPendingFind(find);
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
      preload: join(root, "dist", "preload-settings.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  w.once("ready-to-show", () => w.show());
  openLinksOnPress(w, () => false);
  attachContextMenu(w);
  // Claude Code's file may have changed in the CLI meanwhile.
  // Only logged: the window keeps what it shows, and a banner/dialog would take focus on every return.
  w.on("focus", () =>
    settingsStore.pushSettings().catch((err: unknown) => log.error("refreshing Settings on focus", err)),
  );
  w.on("closed", () => {
    settingsWin = null;
    settingsStore.clearPendingFind();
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
  ipcMain.handle("settings:projects", (e) => {
    if (!fromSettings(e)) throw new Error("settings:projects is only for the Settings window");
    return settingsStore.projects();
  });
  ipcMain.handle("settings:set-project", (e, arg: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set-project is only for the Settings window");
    return settingsStore.setProject(arg);
  });
  ipcMain.handle("settings:open-keys", (e) => {
    if (!fromSettings(e)) throw new Error("settings:open-keys is only for the Settings window");
    return settingsStore.openKeyMap();
  });
  ipcMain.handle("settings:get", (e) => {
    if (!fromSettings(e)) throw new Error("settings:get is only for the Settings window");
    return settingsStore.snapshot();
  });
  ipcMain.handle("settings:take-find", (e) => {
    if (!fromSettings(e)) throw new Error("settings:take-find is only for the Settings window");
    return settingsStore.takePendingFind();
  });
  ipcMain.handle("settings:repos", (e) => {
    if (!fromSettings(e)) throw new Error("settings:repos is only for the Settings window");
    return inboxRepos(syncedPulls());
  });
  ipcMain.handle("settings:set", (e, key: unknown, value: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:set is only for the Settings window");
    return settingsStore.set(key, value);
  });
  ipcMain.handle("settings:pick-repo-checkout", async (e, key: unknown) => {
    if (!fromSettings(e)) throw new Error("settings:pick-repo-checkout is only for the Settings window");
    settingsStore.checkRepoKey(key);
    const options: OpenDialogOptions = {
      title: "Choose local checkout folder",
      properties: ["openDirectory"],
    };
    const r = settingsWin ? await dialog.showOpenDialog(settingsWin, options) : await dialog.showOpenDialog(options);
    const picked = r.canceled ? null : (r.filePaths[0] ?? null);
    if (picked) await settingsStore.setRepoCheckout(key, picked);
    return picked;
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

/** The inbox's pull requests, for Settings › Accounts' Per-repo opt out. */
function syncedPulls(): InboxPull[] {
  const inbox = devOps.state();
  return inbox.state === "synced" ? inbox.pulls : [];
}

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
  forkHost: (cwd) =>
    forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's read of a pull request", cwd),
  readSettings: () => settingsStore.current,
  fetch,
  log: {
    info: (text) => log.info(text),
    warn: (text) => log.warn(text),
    error: (context, err) => withErrorId(err instanceof Error ? err.message : String(err), log.error(context, err)),
  },
});
devOps.onChange((inbox, added) => {
  win?.webContents.send(PULLS_CHANGED, inbox);
  // An empty list still changed the comments: opening a pull request saw some.
  if (added) {
    const comments = devOps.comments();
    win?.webContents.send(PULLS_COMMENTS_CHANGED, comments);
    panel?.webContents.send(PULLS_COMMENTS_CHANGED, comments);
    alerts.onCommentsChanged(comments, added);
  }
});

/** Settings › Accounts: only the Settings window signs in and out, and it never sees the token again. */
function serveDevOps(): void {
  ipcMain.handle("devops:account", (e) => {
    if (!fromSettings(e)) throw new Error("devops:account is only for the Settings window");
    return devOps.account();
  });
  ipcMain.handle("devops:sign-in", (e, value: unknown) => {
    if (!fromSettings(e)) throw new Error("devops:sign-in is only for the Settings window");
    return devOps.signIn(signInOf(value));
  });
  ipcMain.handle("devops:sign-out", (e) => {
    if (!fromSettings(e)) throw new Error("devops:sign-out is only for the Settings window");
    return devOps.signOut();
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
  if (!gotSingleInstanceLock) return;
  // Every window, frame and screen shares the default session: what isn't on the list is refused.
  session.defaultSession.setPermissionRequestHandler((_w, permission, done, d) =>
    done(allowsPermission(permission, d.requestingUrl)),
  );
  session.defaultSession.setPermissionCheckHandler((_w, permission, _origin, d) =>
    allowsPermission(permission, d.requestingUrl ?? ""),
  );
  serveSettings();
  serveDevOps();
  setMenu();
  servePage(join(root, "dist", "renderer"));
  const argv = process.argv.slice(app.isPackaged ? 1 : 2);
  try {
    const host = vcHost(vcFolder());
    // Settings, key map, plans and earlier history live in separate files; loading them together before devOps or
    // sessions start preserves ordering while cutting startup latency.
    await Promise.all([
      settingsStore.loadSettings(),
      settingsStore.followKeyMap(),
      plans.load().catch((err: unknown) => {
        const id = log.error("reading plans.json", err);
        reportError(
          "Klådler can't read its plan runs",
          withErrorId(err instanceof Error ? err.message : String(err), id),
        );
      }),
      needsYou.loadHistory(Date.now()).catch((err: unknown) => {
        const id = log.error("reading needs-you-history.json", err);
        reportError(
          "Klådler can't read Needs you's history",
          withErrorId(`${err instanceof Error ? err.message : String(err)}\n\nIt starts a new one.`, id),
        );
      }),
    ]);
    void devOps.start();
    const all = sessionsFor(host, vcPassThrough(argv));
    sessions = all;
    const pendingOpenFiles = openFiles.ready();
    const launchDir = projectDir(argv) ?? pendingOpenFiles.shift() ?? null;
    if (launchDir) knownFolders.hand([launchDir]);
    const { first, failures } = await workspaceStore.restore(all, {
      dir: launchDir,
      baseDir: process.env.INIT_CWD ?? process.cwd(),
    });
    for (const extraDir of pendingOpenFiles) {
      if (extraDir !== launchDir) openFolderInSession(extraDir);
    }
    const showFailures = (title: string, list: string[]) => {
      // Quitting stops the sessions still starting: that is no failure to show.
      if (list.length === 0 || quitting) return;
      reportError(title, [...list, "Klådler won't try these again on the next launch."].join("\n\n"));
    };
    // The window doesn't wait for the sessions coming back: they join its sidebar as each one is ready. With none
    // back (including a clean install) it opens on Home, so a session can be started from there.
    void failures.then((list) =>
      showFailures(
        all.list().some((s) => s.state === "running") ? "Some sessions didn't come back" : "No sessions came back",
        list,
      ),
    );
    serveSessions({
      ipcMain: {
        on: (channel, listener: (e: IpcMainEvent, ...args: unknown[]) => void) => ipcMain.on(channel, listener),
        handle: (channel, listener: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
          ipcMain.handle(channel, listener),
      },
      handle,
      fromPage: (e) => fromPage(e, PAGE_URL),
      fromPanel,
      makeChannel: () => new MessageChannelMain(),
      sessions,
      first,
      workspaceStore,
      knownFolders,
      reviews,
      plans,
      flushNeedsYou: (id) => needsYou.flush(QUIT_FLUSH_MS, id),
      pickFolder: async () => {
        const options: OpenDialogOptions = {
          title: "Start a session in",
          properties: ["openDirectory", "createDirectory"],
        };
        const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        return r.canceled ? null : (r.filePaths[0] ?? null);
      },
      openSettings,
      openExternal: (url) => shell.openExternal(url),
      settings: {
        openAt: () => settingsStore.current.openAt,
        notifications: () => settingsStore.current.notifications,
        dockBadge: () => settingsStore.current.dockBadge,
        archivedSessions: () => settingsStore.current.archivedSessions,
        toggleTheme: () => settingsStore.toggleTheme(),
        defaultMode: (cwd) => settingsStore.defaultMode(cwd),
        archivePastSession: (id, archived) => settingsStore.archivePastSession(id, archived),
      },
      vcFolder,
      home: app.getPath("home"),
      homedir: homedir(),
      env: process.env,
      platform: process.platform,
      packaged: app.isPackaged,
      notificationsSupported: () => Notification.isSupported(),
      log,
    });
    serveNeedsYou(PAGE_URL);
    serveUsage();
    serveErrors();
    serveFeedback(PAGE_URL);
    servePulls();
    win = createWindow(PAGE_URL);
    applyJump();
    alerts.onSettingsChanged();
    // Auto follows the system's appearance while the theme is System.
    nativeTheme.on("updated", () => alerts.onThemeUpdated());
    applyStatusRing();
    void refreshDockMenu();
    // Made hidden once the window has its page, when Status ring is on, so the first click shows a page that has loaded.
    win.webContents.once("did-finish-load", () => {
      if (settingsStore.current.statusRing) panel ??= createPanel();
    });
  } catch (err) {
    const id = log.error("starting vc", err);
    reportError("Klådler could not start vc", withErrorId(err instanceof Error ? err.message : String(err), id), {
      fatal: true,
    });
    app.quit();
  }
});
