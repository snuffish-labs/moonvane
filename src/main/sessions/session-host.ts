// MoonVane as its own session host: an app without a window that runs every session for the MoonVane that started it.

import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app } from "electron";
import { PAGE_ORIGIN, sessionHost } from "../app/shell.js";

/** This repository: the file runs from dist/main/sessions/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/**
 * macOS brings an app that runs already forward instead of opening it, and can take this for MoonVane. `open` starts it
 * outside this process, whose end would else be its end too; one that is open already comes forward.
 */
function openMoonVane(): void {
  const bundle = join(dirname(process.execPath), "..", "..");
  spawn("/usr/bin/open", ["-n", bundle], { stdio: "ignore" }).on("error", (err) =>
    process.stderr.write(`moonvane: the session host can't open MoonVane: ${err.stack}\n`),
  );
}

export async function hostSessions(socket: string): Promise<void> {
  const folder = dirname(socket);
  // MoonVane may be gone by then.
  process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
  // Two Chromiums can't share a profile.
  app.setPath("userData", join(folder, "chromium"));
  app.dock?.hide();
  if (app.isPackaged) app.on("activate", openMoonVane);
  const file = sessionHost(root, app.isPackaged ? process.resourcesPath : null);
  const core = (await import(pathToFileURL(file).href)) as typeof import("@moonvane/core/session-host");
  core.serveSessionHost(socket, PAGE_ORIGIN);
}
