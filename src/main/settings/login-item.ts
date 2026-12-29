// Launch at login on Linux (Settings › General): an XDG autostart entry, since Electron's login items cover only macOS
// and Windows. The entry itself is the setting, so the row shows what the desktop will do, not a copy of it.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** One argument of an `Exec` line, quoted as the Desktop Entry spec asks. */
export function quotedExec(arg: string): string {
  return `"${arg.replace(/["`$\\]/g, (c) => `\\${c}`)}"`;
}

/** The autostart entry that opens `exec` at login. */
export function autostartEntry(exec: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=MoonVane",
    `Exec=${quotedExec(exec)}`,
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/** Writes or removes the autostart entry at `file`. */
export async function setAutostart(file: string, exec: string, on: boolean): Promise<void> {
  if (!on) return rm(file, { force: true });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, autostartEntry(exec));
}
