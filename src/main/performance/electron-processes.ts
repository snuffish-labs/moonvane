// The processes only Electron knows the owners of (plan PM1): its own, those of the pages, and the drawings in them.

import type { WebContents, WebFrameMain } from "electron";
import type { Page } from "./performance.js";

interface Window {
  isDestroyed(): boolean;
  webContents: Pick<WebContents, "getOSProcessId" | "mainFrame">;
}

/** The windows' pages, the drawings with code in them, and each session's app. */
export function pagesOf(open: {
  main: Window | null;
  panel: Window | null;
  apps: readonly { session: string; contents: Pick<WebContents, "isDestroyed" | "getOSProcessId"> }[];
  isDrawing: (url: string) => boolean;
}): Page[] {
  const pages: Page[] = open.apps.flatMap(({ session, contents }) =>
    contents.isDestroyed() ? [] : [{ pid: contents.getOSProcessId(), owner: { session }, name: "App page" }],
  );
  for (const [window, name] of [
    [open.panel, "Answer panel"],
    [open.main, "Window"],
  ] as const) {
    if (!window || window.isDestroyed()) continue;
    const pid = window.webContents.getOSProcessId();
    const drawings = window.webContents.mainFrame.framesInSubtree.filter(
      (frame: WebFrameMain) => !frame.isDestroyed() && open.isDrawing(frame.url) && frame.osProcessId !== pid,
    );
    for (const { osProcessId } of drawings)
      pages.push({ pid: osProcessId, owner: { part: "drawings" }, name: "Drawing" });
    // The panel can share the window's process, which is then the window's.
    pages.push({ pid, owner: { part: "window" }, name });
  }
  return pages;
}
