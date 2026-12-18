// Klådler: how the shell starts vc and treats the window. No Electron import here.

import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, join, resolve } from "node:path";
import { PERMISSION_MODES, type PermissionMode } from "@kladler/core/protocol";
import { MODELS } from "./claude-settings.js";
import type { SessionStart } from "./sessions.js";

/**
 * vc's folder: `$VC_HOME`; in a packaged app, the `vc` folder in its resources; else this repository's `packages/vc`,
 * which must be built (`npm run vc:build`).
 */
export function vcHome(kladlerRoot: string, env: NodeJS.ProcessEnv, packagedResources: string | null): string {
  return env.VC_HOME
    ? resolve(env.VC_HOME)
    : packagedResources
      ? join(packagedResources, "vc")
      : resolve(kladlerRoot, "packages", "vc");
}

/** vc's session host module, in vc's folder. */
export const vcHost = (vc: string) => join(vc, "dist", "server", "cli", "host.js");

/** vc's module for History (screen counts), in vc's folder; main imports it at run time, as it forks the host. */
export const vcHistory = (vc: string) => join(vc, "dist", "server", "history.js");

/** The Azure DevOps sync process (plan M3, R2): in a packaged app, in its resources; else this repository's build. */
export function devOpsSyncPath(kladlerRoot: string, packagedResources: string | null): string {
  const home = packagedResources
    ? join(packagedResources, "azure-devops")
    : resolve(kladlerRoot, "packages", "azure-devops");
  return join(home, "dist", "sync.js");
}

/**
 * Claude's read-only host process: in a packaged app, in the core package that vc's folder carries; else this
 * repository's build of core (`npm run vc:build` builds it).
 */
export function readOnlyHost(kladlerRoot: string, packagedResources: string | null): string {
  const core = packagedResources
    ? join(packagedResources, "vc", "node_modules", "@kladler", "core")
    : resolve(kladlerRoot, "packages", "core");
  return join(core, "dist", "read-only-host.js");
}

/**
 * The folder a session runs in, as an absolute path. A relative `--dir` is taken from where the user ran `npm start`
 * (`INIT_CWD`), not this repository. A folder that is not there fails here: a utilityProcess given a missing `cwd`
 * crashes Chromium with a bare `chdir` check.
 */
export function projectFolder(dir: string, base: string): string {
  const path = resolve(base, dir);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) throw new Error(`The project folder ${path} does not exist.`);
  if (!stat.isDirectory()) throw new Error(`${path} is a file, not a folder. Open a project folder.`);
  return path;
}

/**
 * A folder path from `folders:dropped`, checked where it enters main: must be an absolute path with no NUL bytes or
 * `..` traversal segments that resolves via `realpathSync` to an existing directory on disk.
 */
export function droppedFolder(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0") || !isAbsolute(raw)) return null;
  if (raw.split(/[/\\]/).includes("..")) return null;
  try {
    const real = realpathSync(raw);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/**
 * The folders main handed the page (picked, dropped, recent, fix worktrees or from History) and the ones its sessions
 * run in: the only folders the page may start a session or run a plan in, or ask Claude Code's settings for. A page
 * that names any other folder is refused, even one that exists.
 */
export class KnownFolders {
  private handed = new Set<string>();

  constructor(private running: () => readonly string[]) {}

  /** Remembers folders as main hands them to the page. */
  hand(paths: readonly string[]): void {
    for (const p of paths) this.handed.add(resolve(p));
  }

  /** The folder `cwd` the page sent, checked: a string, a folder that exists, and one main knows. */
  check(cwd: unknown, base: string): string {
    if (typeof cwd !== "string") throw new Error("A session's folder must be a string");
    const path = projectFolder(cwd, base);
    if (this.handed.has(path) || this.running().includes(path)) return path;
    // A dropped symlink is canonicalized via realpathSync before `hand`: match its real directory too.
    const real = realpathSync(path);
    if (this.handed.has(real) || this.running().includes(real)) return real;
    throw new Error(`${path} isn't a folder you picked, dropped or worked in, so Klådler won't start Claude there.`);
  }
}

/** vc's flags that pick where a session starts from; a restart resumes instead, so it drops them. */
const START_FLAGS = ["--fork", "--brief", "--continue", "--force"];
const TAKES_VALUE = new Set(["--fork", "--brief", "--permission-mode", "--model"]);

/**
 * vc's arguments for one session: the launch's own (after `--`), with the session's permission mode and model from the
 * New session sheet in place of the launch's (step 5), and on a restart `--resume` with the Claude Code session it last
 * ran in place of the flags that start it from somewhere (plan 7b), or History's `--fork` from a past one.
 */
export function sessionArgs(extra: readonly string[], { resume, mode, model, from }: SessionStart): string[] {
  const chosen = [...(mode ? ["--permission-mode", mode] : []), ...(model ? ["--model", model] : [])];
  const drop = new Set([...(resume || from ? START_FLAGS : []), ...chosen.filter((a) => a.startsWith("--"))]);
  const out: string[] = [];
  for (let i = 0; i < extra.length; i++) {
    const arg = extra[i] ?? "";
    const flag = arg.split("=")[0] ?? arg;
    if (!drop.has(flag)) out.push(arg);
    else if (TAKES_VALUE.has(flag) && !arg.includes("=")) i++;
  }
  const origin = resume ? ["--resume", resume] : from ? ["--fork", from] : [];
  return [...out, ...origin, ...chosen];
}

/** A model from the page or the open sessions file, checked where it enters main; null asks for the user's own. */
export function modelOf(model: unknown): (typeof MODELS)[number] | null {
  if (model === null || model === undefined) return null;
  const known = MODELS.find((m) => m === model);
  if (!known) throw new Error(`A session's model must be one of ${MODELS.join(", ")}`);
  return known;
}

/** A permission mode from the page, checked where it enters main; null asks for the user's own default. */
export function modeOf(mode: unknown): PermissionMode | null {
  if (mode === null || mode === undefined) return null;
  const known = PERMISSION_MODES.find((m) => m === mode);
  if (!known) throw new Error(`A session's mode must be one of ${PERMISSION_MODES.join(", ")}`);
  return known;
}

/** Klådler serves vc's page itself on this origin (plan 0d4a); `app` is registered as a standard, secure scheme. */
export const PAGE_ORIGIN = "app://kladler";
export const PAGE_URL = `${PAGE_ORIGIN}/`;
const SETTINGS_PATH = "/settings.html";
/** The Settings window's page (plan M2), a second entry of the same build. */
export const SETTINGS_URL = `${PAGE_ORIGIN}${SETTINGS_PATH}`;
const PANEL_PATH = "/panel.html";
/** The menu-bar answer panel's page (plan M2, N3b2), a third entry. */
export const PANEL_URL = `${PAGE_ORIGIN}${PANEL_PATH}`;
const PAGES: Record<string, string> = {
  "/": "index.html",
  [SETTINGS_PATH]: "settings.html",
  [PANEL_PATH]: "panel.html",
};

/**
 * The page's policy, as vc's own server sends it, but its frames are any loopback port: vc's screens and the Live
 * pane each listen on a port of their own, chosen when vc starts.
 */
export const PAGE_CSP =
  "default-src 'self'; frame-src 'self' http://127.0.0.1:*; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const PAGE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * The file of vc's built page (`webDist`) that a page URL names: `/` is index.html, `/assets/<name>` a built asset.
 * Null for anything else, so nothing outside the build is ever served.
 */
export function pageFile(webDist: string, url: string): { path: string; type: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (`${u.protocol}//${u.host}` !== PAGE_ORIGIN) return null;
  // Shiki and its grammars sit in assets/highlight (decision 0024); no other folder is served.
  const [, name] = /^\/assets\/((?:highlight\/)?\w[\w.-]*)$/.exec(u.pathname) ?? [];
  const page = PAGES[u.pathname] ?? null;
  const path = page ? join(webDist, page) : name ? join(webDist, "assets", name) : null;
  const type = path ? PAGE_TYPES[extname(path)] : undefined;
  return path && type ? { path, type } : null;
}

/**
 * Whether a top-level navigation stays in the window: only the page's own scheme and host. Node gives a URL of a
 * scheme it doesn't know the origin "null", so origins can't be compared here.
 */
export function staysInWindow(target: string, pageUrl: string): boolean {
  try {
    const t = new URL(target);
    const p = new URL(pageUrl);
    return t.protocol === p.protocol && t.host === p.host;
  } catch {
    return false;
  }
}

const BLANK_URLS = new Set(["", "about:blank", "about:srcdoc"]);

function isLoopbackHttp(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port !== "";
  } catch {
    return false;
  }
}

/**
 * Whether a subframe navigation may proceed inside its frame (`will-frame-navigate`):
 * - `about:blank` / `about:srcdoc`, or a URL that stays in the window itself
 * - Same-origin navigation within an already loaded subframe
 * - A direct child frame of the main window loaded by Klådler's own page onto a loopback port (screens and Live)
 * - Initial load of a nested iframe staying on its parent frame's origin
 * Off-origin external URLs, `file:`, and unauthorized `127.0.0.1:*` ports are refused.
 */
export function staysInSubframe(nav: {
  target: string;
  current: string;
  parentUrl: string | null;
  initiatorUrl: string | null;
  isDirectChild: boolean;
  staysIn: (url: string) => boolean;
}): boolean {
  if (BLANK_URLS.has(nav.target) || nav.staysIn(nav.target)) return true;
  const pageInitiated = nav.initiatorUrl !== null && nav.staysIn(nav.initiatorUrl);
  if (nav.isDirectChild && isLoopbackHttp(nav.target)) {
    // The page itself may load or switch its screen/Live iframes; on initial mount Chromium may omit `initiator`.
    if (pageInitiated || (BLANK_URLS.has(nav.current) && nav.initiatorUrl === null)) return true;
  }
  if (!BLANK_URLS.has(nav.current)) return staysInWindow(nav.target, nav.current);
  if (nav.parentUrl !== null && !BLANK_URLS.has(nav.parentUrl)) return staysInWindow(nav.target, nav.parentUrl);
  return false;
}

/**
 * Whether a loopback request gets Klådler's Live key (`x-kladler-live`): only a direct subframe load of the main
 * window initiated by Klådler's own page, and never vc's `/cap/` screen routes or an iframe navigating itself.
 */
export function shouldAttachLiveKey(req: {
  url: string;
  resourceType: string;
  fromMainWindow: boolean;
  isDirectChild: boolean;
  initiatorOrigin: string | undefined;
}): boolean {
  if (!req.fromMainWindow || !req.isDirectChild || req.resourceType !== "subFrame") return false;
  if (req.initiatorOrigin !== PAGE_ORIGIN) return false;
  if (!isLoopbackHttp(req.url)) return false;
  try {
    return !new URL(req.url).pathname.startsWith("/cap/");
  } catch {
    return false;
  }
}

/**
 * Links the shell hands to the system: web pages, and the Claude app's `claude:` links (vc's hand-over page, issue
 * 590). Never file:, javascript: or any other scheme.
 */
export function opensExternally(target: string): boolean {
  try {
    const { protocol } = new URL(target);
    return protocol === "http:" || protocol === "https:" || protocol === "claude:";
  } catch {
    return false;
  }
}

/**
 * Whether a frame on `requestingUrl` gets a web permission: only Klådler's own pages, and only to copy text. vc's
 * screens and the Live pane (loopback frames) and anything they embed get no camera, microphone, location,
 * notifications or any other.
 */
export function allowsPermission(permission: string, requestingUrl: string): boolean {
  return permission === "clipboard-sanitized-write" && staysInWindow(requestingUrl, PAGE_URL);
}

/** How long a press lets a link open: as long as Chromium's own user activation lasts. */
const PRESS_MS = 5000;

/** The part of Electron's mouse and keyboard input events a press is told by. */
type Input = { type: string; key?: string; isAutoRepeat?: boolean };

/**
 * A window's presses, for opening links: a mouse button going down, or Enter (which follows a focused link),
 * in the page or in any of its frames. Space is excluded so typing prose in chat does not arm `window.open`.
 * `take` says whether one came in the last few seconds and uses it up, so a press opens one link at most.
 */
export function userPresses(): { input(e: Input): void; take(): boolean } {
  let at = Number.NEGATIVE_INFINITY;
  return {
    input(e) {
      const key = e.type === "keyDown" && !e.isAutoRepeat && e.key === "Enter";
      if (e.type === "mouseDown" || key) at = Date.now();
    },
    take() {
      const pressed = Date.now() - at < PRESS_MS;
      at = Number.NEGATIVE_INFINITY;
      return pressed;
    },
  };
}

/**
 * What closing the window does. On macOS it hides (vc and its cards keep running; the Dock icon shows
 * it again), unless the app is quitting. Elsewhere there is no Dock to come back from, so it quits.
 */
export function onWindowClose(platform: NodeJS.Platform, quitting: boolean): "hide" | "quit" {
  return platform === "darwin" && !quitting ? "hide" : "quit";
}

/** Whether the launch passed `--user-data-dir` (before any `--` forwarded to vc). */
export function hasUserDataDirSwitch(argv: readonly string[], hasCommandLineSwitch: boolean): boolean {
  if (hasCommandLineSwitch) return true;
  const stop = argv.indexOf("--");
  const own = stop === -1 ? argv : argv.slice(0, stop);
  return own.some((arg) => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="));
}

/**
 * The profile folder to pin `userData` to, or null to keep Electron's own. On macOS the bundle's `productName` is
 * ASCII `Kladler` (issue 566), so pinning `Klådler` keeps existing profiles across upgrades; on Linux an ASCII folder
 * keeps Chromium's state out of `~/.config` itself. An explicit `--user-data-dir` always wins so fresh-profile runs
 * stay isolated.
 */
export function pinnedUserDataDir(
  platform: NodeJS.Platform,
  appData: string,
  explicitUserDataDir: boolean,
): string | null {
  if (explicitUserDataDir) return null;
  if (platform === "darwin") return join(appData, "Klådler");
  if (platform === "linux") return join(appData, "kladler");
  return null;
}

/**
 * Where Klådler writes its log files: `~/Library/Logs/Klådler` on macOS (independent of the ASCII bundle name
 * `Kladler`), and `profileLogs` (`<userData>/logs`) on other platforms or when `--user-data-dir` isolates the run.
 */
export function appLogsDir(
  platform: NodeJS.Platform,
  home: string,
  profileLogs: string,
  explicitUserDataDir: boolean,
): string {
  return platform === "darwin" && !explicitUserDataDir ? join(home, "Library", "Logs", "Klådler") : profileLogs;
}
