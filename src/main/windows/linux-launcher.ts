// MoonVane's place in a Linux desktop. A dock or taskbar finds a window's icon in the .desktop entry that carries the
// window's app id (`desktopName` in package.json); without that entry it shows a generic icon.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { quotedExec } from "../settings/login-item.js";

/** Says that MoonVane wrote the entry, so one you wrote yourself is left alone. */
const OURS = "X-MoonVane-Launcher=true";

export interface Launcher {
  /** `$XDG_DATA_HOME`, or ~/.local/share. */
  dataHome: string;
  /** The command that starts this MoonVane: the program and its arguments. */
  command: readonly string[];
  /** The icon to show, an absolute path. An AppImage's own files are gone once it quits, so it is copied. */
  icon: string;
  /** The copy's name. A name for each look, since a desktop keeps showing a file it has read. */
  iconName: string;
}

function launcherEntry(command: readonly string[], icon: string): string {
  return [
    `# MoonVane writes this file when it starts. To keep changes of your own, take out the ${OURS} line.`,
    "[Desktop Entry]",
    "Type=Application",
    "Name=MoonVane",
    "Comment=A desktop workspace for Claude Code",
    `Exec=${command.map(quotedExec).join(" ")}`,
    `Icon=${icon}`,
    "StartupWMClass=moonvane",
    "Categories=Development;",
    OURS,
    "",
  ].join("\n");
}

async function readIfThere(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
}

/** Puts the whole file there at once: one cut off halfway would have no `OURS`, and count as yours from then on. */
async function writeWhole(file: string, data: string | Buffer): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.new`, data);
  await rename(`${file}.new`, file);
}

/** Only names who asks for the key that stops Claude (`stop-key.ts`), so no menu shows it. */
function stopKeyEntry(command: readonly string[]): string {
  return [
    `# MoonVane writes this file when it starts, so the desktop knows who asks for the key that stops Claude.`,
    "[Desktop Entry]",
    "Type=Application",
    "Name=MoonVane",
    `Exec=${command.map(quotedExec).join(" ")}`,
    "NoDisplay=true",
    "",
  ].join("\n");
}

/** Writes the entry and its icon, unless the entry is there already or is one you wrote yourself. */
export async function writeLauncher({ dataHome, command, icon, iconName }: Launcher): Promise<void> {
  const keyFile = join(dataHome, "applications", "moonvane-stop-key.desktop");
  const keyEntry = stopKeyEntry(command);
  if ((await readIfThere(keyFile)) !== keyEntry) await writeWhole(keyFile, keyEntry);
  const file = join(dataHome, "applications", "moonvane.desktop");
  const now = await readIfThere(file);
  if (now !== null && !now.split("\n").includes(OURS)) return;
  const copy = join(dataHome, "moonvane", iconName);
  // Read and written, not copied: a build keeps the icon inside its asar, which only reads go through.
  await writeWhole(copy, await readFile(icon));
  const entry = launcherEntry(command, copy);
  // The desktop reads all its entries again when one is written.
  if (now === entry) return;
  await writeWhole(file, entry);
}
