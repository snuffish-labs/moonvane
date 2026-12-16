// Klådler: an Electron window around vc. The main process runs each session as vc's session host in a
// utilityProcess in a project folder (src/sessions.ts), serves vc's page itself, and follows each session's cards over
// its process's port so that they reach the user as notifications while the window is hidden, minimised or behind
// another app.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { MainMsg } from "@kladler/core/protocol";
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  MessageChannelMain,
  Notification,
  protocol,
  session,
  shell,
  utilityProcess,
} from "electron";
import { CardWatcher } from "./card-watcher.js";
import { answerFor, noticeFor } from "./cards.js";
import { openLog, withErrorId } from "./log.js";
import { type SessionProcess, Sessions } from "./sessions.js";
import {
  onWindowClose,
  opensExternally,
  PAGE_CSP,
  PAGE_ORIGIN,
  PAGE_URL,
  pageFile,
  projectFolder,
  shouldNotify,
  staysInWindow,
  vcHost,
} from "./shell.js";

/** This repository: main.js runs from dist/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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
/** Open cards by session; the Dock badge shows their sum. */
const cardCounts = new Map<string, number>();

/** `--dir <path>` or KLADLER_DIR, else ask. Everything after `--` goes to vc. */
async function projectDir(argv: string[]): Promise<string | null> {
  const i = argv.indexOf("--dir");
  const dir = i >= 0 ? argv[i + 1] : undefined;
  if (dir) return dir;
  if (process.env.KLADLER_DIR) return process.env.KLADLER_DIR;
  const r = await dialog.showOpenDialog({ title: "Open a project in Klådler", properties: ["openDirectory"] });
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

function vcPassThrough(argv: string[]): string[] {
  const i = argv.indexOf("--");
  return i >= 0 ? argv.slice(i + 1) : [];
}

/**
 * Each session runs vc's session host in a utilityProcess (plan 0d1, step 2a) on Electron's own Node, so a Finder
 * launch needs no Node on PATH, and Electron reaps it when the app quits.
 */
function sessionsFor(host: string, extra: string[]): Sessions {
  // One writer for every session's lines, so two processes never rotate the same file.
  const vcLog = openLog(app.getPath("logs"), "vc", LOG_BYTES);
  return new Sessions(
    (cwd) => {
      if (!existsSync(host)) throw new Error(`vc is not built: ${host} is missing. Run npm run vc:build.`);
      return utilityProcess.fork(host, extra, {
        cwd,
        stdio: "pipe",
        serviceName: "vc session",
        env: { ...process.env, KLADLER_PAGE_ORIGIN: PAGE_ORIGIN, KLADLER_LIVE_KEY: liveKey },
      });
    },
    {
      forked(id, child) {
        // Before the first message: the session posts its open cards as soon as it listens.
        watchCards(id, child);
        log.info(`session ${id} started (pid ${child.pid})`);
        if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => vcLog.info(`session ${id}: ${l}`));
        if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => vcLog.warn(`session ${id}: ${l}`));
        child.stdout?.on("data", (d: Buffer) => process.stdout.write(d));
        child.stderr?.on("data", (d: Buffer) => process.stderr.write(d));
      },
      changed(list) {
        win?.webContents.send(SESSIONS_CHANGED, list);
      },
      died(info) {
        const id = log.error(`session ${info.id} in ${info.cwd} stopped (${info.exitCode})`, info.error);
        if (!quitting) dialog.showErrorBox("A session stopped", withErrorId(info.error ?? "", id));
      },
    },
  );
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

function createWindow(url: string): BrowserWindow {
  const w = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Klådler",
    show: false,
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
  w.webContents.setWindowOpenHandler(({ url: target }) => {
    if (opensExternally(target)) void shell.openExternal(target);
    return { action: "deny" };
  });
  w.webContents.on("will-navigate", (e, target) => {
    if (staysInWindow(target, url)) return;
    e.preventDefault();
    if (opensExternally(target)) void shell.openExternal(target);
  });
  w.on("close", (e) => {
    if (onWindowClose(process.platform, quitting) === "hide") {
      e.preventDefault();
      w.hide();
    }
  });
  w.on("closed", () => (win = null));
  // Showing the window answers nothing; the user answers in the card there.
  w.on("focus", () => clearNotices());
  void w.loadURL(url);
  return w;
}

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function clearNotices(): void {
  for (const n of notices.values()) n.close();
  notices.clear();
}

function watchCards(sessionId: string, child: SessionProcess): void {
  const w = new CardWatcher(
    child,
    {
      opened(card) {
        if (!win || !shouldNotify({ visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() }))
          return;
        // An unsigned dev build gets no notifications on macOS (UNErrorDomain error 1), so the Dock bounces too.
        app.dock?.bounce("informational");
        if (!Notification.isSupported()) return;
        const notice = noticeFor(card);
        const n = new Notification({
          title: notice.title,
          body: notice.body,
          actions: notice.actions.map((text) => ({ type: "button" as const, text })),
        });
        n.on("failed", (_e, error) => log.error("notification failed", error));
        n.on("click", () => showWindow());
        n.on("action", (_e, index) => {
          const open = w.card(card.id);
          const msg = open ? answerFor(open, index) : null;
          if (!msg || !w.answer(msg)) showWindow();
        });
        notices.set(card.id, n);
        n.show();
      },
      closed(id) {
        notices.get(id)?.close();
        notices.delete(id);
      },
      count(n) {
        cardCounts.set(sessionId, n);
        app.setBadgeCount([...cardCounts.values()].reduce((a, b) => a + b, 0));
      },
    },
    (data) => log.warn(`ignored a message from vc's session: ${JSON.stringify(data).slice(0, 200)}`),
  );
}

/** Only the window's top frame on the page's origin may ask for sessions; vc's screens are frames on other ports. */
function fromPage(e: IpcMainEvent | IpcMainInvokeEvent, appUrl: string): boolean {
  const frame = e.senderFrame;
  return (
    win !== null &&
    e.sender === win.webContents &&
    frame === win.webContents.mainFrame &&
    staysInWindow(frame.url, appUrl)
  );
}

/** A session id the page sent, checked where it enters. */
function idOf(arg: unknown): string {
  if (typeof arg !== "string") throw new Error("A session id must be a string");
  return arg;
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
  const handle = (channel: string, fn: (arg: unknown) => unknown) =>
    ipcMain.handle(channel, (e, arg: unknown) => {
      if (!fromPage(e, appUrl)) throw new Error(`${channel} is only for Klådler's page`);
      return fn(arg);
    });
  handle(SESSIONS_LIST, () => sessions.list());
  handle(SESSION_START, (cwd) => {
    if (typeof cwd !== "string") throw new Error("A session's folder must be a string");
    return sessions.start(projectFolder(cwd, app.getPath("home")));
  });
  handle(SESSION_STOP, (id) => sessions.stop(idOf(id)));
  handle(SESSION_RESTART, (id) => sessions.restart(idOf(id)));
}

let sessions: Sessions | null = null;

app.on("before-quit", () => {
  quitting = true;
  clearNotices();
  sessions?.stopAll();
});

app.on("activate", () => showWindow());
app.on("window-all-closed", () => app.quit());

function setMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
      { role: "fileMenu" },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
      { role: "help", submenu: [{ label: "Reveal logs", click: () => shell.showItemInFolder(log.path) }] },
    ]),
  );
}

app.whenReady().then(async () => {
  setMenu();
  const argv = process.argv.slice(app.isPackaged ? 1 : 2);
  const dir = await projectDir(argv);
  if (!dir) return app.quit();
  try {
    const host = vcHost(root, process.env, app.isPackaged ? process.resourcesPath : null);
    servePage(join(root, "dist", "renderer"));
    // The window loads the page from Klådler itself once the session takes its tabs.
    sessions = sessionsFor(host, vcPassThrough(argv));
    const first = await sessions.start(projectFolder(dir, process.env.INIT_CWD ?? process.cwd()));
    serveSessions(sessions, first, PAGE_URL);
    win = createWindow(PAGE_URL);
  } catch (err) {
    const id = log.error("starting vc", err);
    dialog.showErrorBox(
      "Klådler could not start vc",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
    app.quit();
  }
});
