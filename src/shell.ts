// Klådler: how the shell starts vc and treats the window. No Electron import here.

import { statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

/**
 * vc's session host module: in `$VC_HOME`; in a packaged app, the `vc` folder in its resources; else this repository's
 * `packages/vc`, which must be built (`npm run vc:build`).
 */
export function vcHost(kladlerRoot: string, env: NodeJS.ProcessEnv, packagedResources: string | null): string {
  const home = env.VC_HOME
    ? resolve(env.VC_HOME)
    : packagedResources
      ? join(packagedResources, "vc")
      : resolve(kladlerRoot, "packages", "vc");
  return join(home, "dist", "server", "cli", "host.js");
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

/** vc's flags that pick where a session starts from; a restart resumes instead, so it drops them. */
const START_FLAGS = new Set(["--fork", "--brief", "--continue", "--force"]);
const TAKES_VALUE = new Set(["--fork", "--brief"]);

/**
 * vc's arguments for restarting a session in place (plan 7b): the launch's own (`--permission-mode` and the rest),
 * without the ones that start it from somewhere, and `--resume` with the Claude Code session it last ran.
 */
export function resumeArgs(extra: readonly string[], sessionId: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < extra.length; i++) {
    const arg = extra[i] ?? "";
    const flag = arg.split("=")[0] ?? arg;
    if (!START_FLAGS.has(flag)) out.push(arg);
    else if (TAKES_VALUE.has(flag) && !arg.includes("=")) i++;
  }
  return [...out, "--resume", sessionId];
}

/** Klådler serves vc's page itself on this origin (plan 0d4a); `app` is registered as a standard, secure scheme. */
export const PAGE_ORIGIN = "app://kladler";
export const PAGE_URL = `${PAGE_ORIGIN}/`;

/**
 * The page's policy, as vc's own server sends it, but its frames are any loopback port: vc's screens and the Live
 * pane each listen on a port of their own, chosen when vc starts.
 */
export const PAGE_CSP =
  "default-src 'self'; frame-src 'self' http://127.0.0.1:*; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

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
  const [, name] = /^\/assets\/(\w[\w.-]*)$/.exec(u.pathname) ?? [];
  const path = u.pathname === "/" ? join(webDist, "index.html") : name ? join(webDist, "assets", name) : null;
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

/** Links the shell hands to the system browser; never file:, javascript: or a custom scheme. */
export function opensExternally(target: string): boolean {
  try {
    const { protocol } = new URL(target);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export type WindowState = { visible: boolean; minimized: boolean; focused: boolean };

/** A card notifies unless the user is looking at the window, where the card already shows. */
export function shouldNotify(w: WindowState): boolean {
  return !w.visible || w.minimized || !w.focused;
}

/**
 * What closing the window does. On macOS it hides (vc and its cards keep running; the Dock icon shows
 * it again), unless the app is quitting. Elsewhere there is no Dock to come back from, so it quits.
 */
export function onWindowClose(platform: NodeJS.Platform, quitting: boolean): "hide" | "quit" {
  return platform === "darwin" && !quitting ? "hide" : "quit";
}
