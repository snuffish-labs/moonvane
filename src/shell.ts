// Klådler: how the shell starts vc, finds its URL, and treats the window. No Electron import here.

import { extname, join, resolve } from "node:path";

/**
 * vc's launcher: `$VC_HOME/bin/vc`; in a packaged app, the `vc` folder in its resources; else this repository's
 * `packages/vc`, which must be built (`npm run vc:build`).
 */
export function vcBin(kladlerRoot: string, env: NodeJS.ProcessEnv, packagedResources: string | null): string {
  const home = env.VC_HOME
    ? resolve(env.VC_HOME)
    : packagedResources
      ? join(packagedResources, "vc")
      : resolve(kladlerRoot, "packages", "vc");
  return join(home, "bin", "vc");
}

/** vc prints this line once it listens (src/server/cli/main.ts). */
const URL_LINE = /^Visual Companion: (http:\/\/127\.0\.0\.1:(\d+)\/)\s*$/m;

/** The app URL from vc's stdout so far, or null until the line is complete. Only loopback is taken. */
export function vcUrlFrom(stdout: string): string | null {
  const [, url, digits] = URL_LINE.exec(stdout) ?? [];
  if (!url) return null;
  const port = Number(digits);
  return port > 0 && port < 65536 ? url : null;
}

/** vc's arguments: the window replaces the browser, so always `--no-open`, then the user's own (`--continue`, …). */
export function vcArgs(extra: readonly string[] = []): string[] {
  return ["--no-open", ...extra.filter((a) => a !== "--no-open")];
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
