// MoonVane as its own session host: an app without a window that runs every session for the MoonVane that started it.

import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app } from "electron";
import { PAGE_ORIGIN, sessionHost } from "../app/shell.js";

/** This repository: the file runs from dist/main/sessions/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export async function hostSessions(socket: string): Promise<void> {
  const folder = dirname(socket);
  // MoonVane may be gone by then.
  process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
  // Two Chromiums can't share a profile.
  app.setPath("userData", join(folder, "chromium"));
  app.dock?.hide();
  const file = sessionHost(root, app.isPackaged ? process.resourcesPath : null);
  const core = (await import(pathToFileURL(file).href)) as typeof import("@moonvane/core/session-host");
  core.serveSessionHost(socket, PAGE_ORIGIN);
}
