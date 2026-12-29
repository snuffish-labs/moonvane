// The command line tools the guided start needs, and a terminal to sign in with one (plan GS). The page names a tool,
// never a command: what runs is written here.

import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { claudePath, isOnPath } from "@moonvane/core/env";

/** Homebrew's folders, which an app started from the Dock doesn't have on its PATH. */
const HOMEBREW = ["/opt/homebrew/bin", "/usr/local/bin"];

type Computer = { env: NodeJS.ProcessEnv; home: string; exists: (path: string) => boolean };
export type SetupTool = "claude" | "gh" | "az";
/** Where each tool is, as it is run; null when it isn't there. */
export type SetupTools = Record<SetupTool, string | null>;

export function findTools(computer: Computer): SetupTools {
  const { exists } = computer;
  const claude = claudePath(computer);
  const inFolders = (name: string) =>
    isOnPath(name, computer) ? name : (HOMEBREW.map((dir) => join(dir, name)).find(exists) ?? null);
  return {
    claude: (claude.includes(sep) ? exists(claude) : isOnPath(claude, computer)) ? claude : null,
    gh: inFolders("gh"),
    az: inFolders("az"),
  };
}

const SIGN_IN: Record<SetupTool, string> = { claude: "setup-token", gh: "auth login", az: "login" };

const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;

/** What the terminal runs. It waits at the end, since `claude setup-token` prints the token and ends. */
export const signInScript = (tool: SetupTool, path: string) =>
  [
    "#!/bin/sh",
    `${quoted(path)} ${SIGN_IN[tool]}`,
    `printf '\\nGo back to MoonVane when you are done. Press Enter to close this. '`,
    "read -r _",
    "",
  ].join("\n");

/** Terminals on Linux, the desktop's own choice first, each with what comes before the command. */
const LINUX: readonly (readonly [string, ...string[]])[] = [
  ["x-terminal-emulator", "-e"],
  ["gnome-terminal", "--"],
  ["konsole", "-e"],
  ["xfce4-terminal", "-x"],
  ["xterm", "-e"],
];

type Start = (file: string, args: string[]) => Promise<void>;

/** Resolves once it has started; it goes on without MoonVane. */
const start: Start = (file, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

type TerminalDeps = Computer & { platform: NodeJS.Platform; temp: string; start?: Start };

/** Opens a terminal that signs in with `tool`. Rejects with why when the tool or a terminal isn't there. */
export async function openSignIn(tool: unknown, deps: TerminalDeps): Promise<void> {
  if (tool !== "claude" && tool !== "gh" && tool !== "az") throw new Error("That is no tool MoonVane signs in with.");
  const path = findTools(deps)[tool];
  if (path === null) throw new Error(`MoonVane can't find ${tool} on this computer.`);
  // macOS runs a file named .command in Terminal.
  const file = join(await mkdtemp(join(deps.temp, "moonvane-sign-in-")), "sign-in.command");
  await writeFile(file, signInScript(tool, path), { mode: 0o700 });
  const run = deps.start ?? start;
  if (deps.platform === "darwin") return run("/usr/bin/open", ["-a", "Terminal", file]);
  for (const [terminal, ...before] of LINUX) {
    try {
      return await run(terminal, [...before, file]);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }
  throw new Error("MoonVane can't find a terminal to open. Copy the command and run it in yours.");
}
