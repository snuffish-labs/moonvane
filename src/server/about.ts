// What the server finds out about itself: which MoonVane it has, and how often systemd had to start that again.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ServerAbout, ServerVersion } from "@moonvane/core/server-control";
import { accountsHere } from "./accounts.js";
import { fromGitHub, newestPackage, versionHere } from "./update.js";

const run = promisify(execFile);

/** What a program says. Null when it can't: a log that only root may read, or no systemd. */
export const said = (program: string, ...given: string[]): Promise<string | null> =>
  run(program, given).then(
    ({ stdout }) => stdout.trimEnd(),
    () => null,
  );

export async function versions(): Promise<ServerVersion> {
  const mine = versionHere();
  return newestPackage(fromGitHub).then(
    ({ version }) => ({ mine, newest: version }),
    (err: Error) => ({ mine, why: err.message }),
  );
}

export const restarts = async (): Promise<number> =>
  Number((await said("systemctl", "show", "moonvane", "--property", "NRestarts", "--value")) ?? 0);

export async function aboutHere(claude: string, agy?: string): Promise<ServerAbout> {
  const [accounts, version, again] = await Promise.all([accountsHere(claude, agy), versions(), restarts()]);
  return { accounts, version, restarts: again };
}
