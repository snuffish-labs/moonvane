// Klådler: how the shell starts vc, finds its URL, and treats the window. No Electron import here.

import { join, resolve } from "node:path";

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

/** The WebSocket the main process opens beside the window: vc's own `/ws`, the same Host. */
export function wsUrlOf(appUrl: string): string {
  const u = new URL(appUrl);
  return `ws://${u.host}/ws`;
}

/** vc's arguments: the window replaces the browser, so always `--no-open`, then the user's own (`--continue`, …). */
export function vcArgs(extra: readonly string[] = []): string[] {
  return ["--no-open", ...extra.filter((a) => a !== "--no-open")];
}

/** Whether a top-level navigation stays in the window: only vc's own origin. Anything else opens outside. */
export function staysInWindow(target: string, appUrl: string): boolean {
  try {
    return new URL(target).origin === new URL(appUrl).origin;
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
