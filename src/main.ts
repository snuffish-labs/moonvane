// Klådler: an Electron window around vc. The main process starts `vc --no-open` in a project folder,
// loads its URL, and keeps a socket of its own to vc so that cards reach the user as notifications
// while the window is hidden, minimised or behind another app.

import { type ChildProcess, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, Menu, Notification, shell } from "electron";
import WebSocket from "ws";
import { CardWatcher } from "./card-watcher.js";
import { answerFor, noticeFor } from "./cards.js";
import { openLog, withErrorId } from "./log.js";
import {
  onWindowClose,
  opensExternally,
  shouldNotify,
  staysInWindow,
  vcArgs,
  vcBin,
  vcUrlFrom,
  wsUrlOf,
} from "./shell.js";

/** This repository: main.js runs from dist/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** 1 MB a file, two old files kept: enough for a few days of the main process. */
const LOG_BYTES = 1_000_000;
// On Linux, Electron takes userData to be ~/.config itself when the app's name has a letter like å, and Chromium's
// profile (cookies, local storage, caches) lands loose in ~/.config. An ASCII folder of its own keeps it together.
if (process.platform !== "darwin") app.setPath("userData", join(app.getPath("appData"), "kladler"));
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

let win: BrowserWindow | null = null;
let vc: ChildProcess | null = null;
let watcher: CardWatcher | null = null;
let quitting = false;
/** Notifications still on screen, by card id: closed when the card closes, and kept from garbage collection. */
const notices = new Map<string, Notification>();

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
 * Starts vc and resolves its URL. vc runs on Electron's own Node (ELECTRON_RUN_AS_NODE), so a Finder
 * launch needs no Node on PATH; KLADLER_NODE names another Node binary.
 */
function startVc(cwd: string, extra: string[]): Promise<string> {
  const node = process.env.KLADLER_NODE ?? process.execPath;
  const env = { ...process.env, ...(process.env.KLADLER_NODE ? {} : { ELECTRON_RUN_AS_NODE: "1" }) };
  const child = spawn(
    node,
    [vcBin(root, process.env, app.isPackaged ? process.resourcesPath : null), ...vcArgs(extra)],
    {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  vc = child;
  log.info(`vc started in ${cwd} (pid ${child.pid})`);
  const vcLog = openLog(app.getPath("logs"), "vc", LOG_BYTES);
  if (child.stdout) createInterface({ input: child.stdout }).on("line", (line) => vcLog.info(line));
  if (child.stderr) createInterface({ input: child.stderr }).on("line", (line) => vcLog.warn(line));
  let err = "";
  child.stderr?.on("data", (d: Buffer) => {
    process.stderr.write(d);
    err = (err + d.toString()).slice(-2000);
  });
  return new Promise((resolve, reject) => {
    let out = "";
    child.stdout?.on("data", (d: Buffer) => {
      process.stdout.write(d);
      out += d.toString();
      const url = vcUrlFrom(out);
      if (url) resolve(url);
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      vc = null;
      log.info(`vc exited (${code})`);
      reject(new Error(err.trim() || `vc exited (${code}) before it printed its URL`));
      if (!quitting) app.quit();
    });
  });
}

function createWindow(url: string): BrowserWindow {
  const w = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Klådler",
    show: false,
    webPreferences: {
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

function watchCards(url: string): void {
  const socket = new WebSocket(wsUrlOf(url));
  const w = new CardWatcher(socket, {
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
      app.setBadgeCount(n);
    },
  });
  socket.on("error", (err) => log.error("card socket", err));
  watcher = w;
}

app.on("before-quit", () => {
  quitting = true;
  watcher?.close();
  clearNotices();
  // vc denies open cards and closes Claude Code on SIGTERM (src/server/cli/lifecycle.ts).
  vc?.kill("SIGTERM");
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
    const url = await startVc(dir, vcPassThrough(argv));
    win = createWindow(url);
    watchCards(url);
  } catch (err) {
    const id = log.error("starting vc", err);
    dialog.showErrorBox(
      "Klådler could not start vc",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
    app.quit();
  }
});
