// The page's side of a session's app (plan LD3): MoonVane's page names a session and one of its servers, never a folder
// or a command.

import { isObject } from "@moonvane/core/json-file";
import type { AppSize } from "@moonvane/core/protocol";
import { APP_SCREENS, type AppPlace } from "../../shared/app-pane.js";
import type { AppPages } from "./app-pages.js";
import type { AppServers } from "./app-servers.js";

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isSize = (value: unknown): value is AppSize => typeof value === "string" && Object.hasOwn(APP_SCREENS, value);

/** Where the page says the app shows; null to take it out of sight. */
export function placeOf(value: unknown): AppPlace | null {
  if (value === null) return null;
  if (isObject(value)) {
    const { x, y, width, height } = value;
    if (isNumber(x) && isNumber(y) && isNumber(width) && isNumber(height) && width > 0 && height > 0)
      return { x, y, width, height };
  }
  throw new Error("The app has no place in the window.");
}

export function serveApp(deps: {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  servers: AppServers;
  pages: AppPages;
  /** The folder of a session that runs on this computer; null for any other. */
  folderOf: (session: string) => string | null;
}): void {
  const { handle, servers, pages } = deps;
  const inFolder = (session: unknown) => {
    const folder = deps.folderOf(String(session));
    if (folder === null) throw new Error("That session has no folder to run an app in.");
    return folder;
  };
  /** The sessions with a server whose page opens once it answers: the first of those you started. */
  const waiting = new Set<string>();
  const showFirst = async (session: string, name: string) => {
    if (waiting.has(session)) return;
    waiting.add(session);
    try {
      const address = await servers.answered(session, name);
      if (address !== null && !pages.page(session)) await pages.go(session, address);
    } finally {
      waiting.delete(session);
    }
  };
  handle("app:servers", (session) => servers.list(String(session), inFolder(session)));
  handle("app:start", async (session, name) => {
    await servers.start(String(session), inFolder(session), String(name));
    await showFirst(String(session), String(name));
  });
  handle("app:stop", (session, name) => servers.stop(String(session), String(name)));
  handle("app:output", (session, name) => servers.output(String(session), String(name)));
  handle("app:page", (session) => pages.page(String(session)));
  handle("app:go", (session, address) => {
    inFolder(session);
    return pages.go(String(session), String(address));
  });
  handle("app:step", (session, how) => pages.step(String(session), how === "back" ? "back" : "reload"));
  handle("app:screen", (session, size) => {
    if (!isSize(size)) throw new Error("There is no such screen.");
    pages.setScreen(String(session), APP_SCREENS[size]);
  });
  handle("app:place", (session, place) => pages.place(String(session), placeOf(place)));
  handle("app:focus", (session) => pages.focus(String(session)));
  handle("app:picture", (session) => pages.picture(String(session)));
  handle("app:close", (session) => pages.close(String(session)));
}
