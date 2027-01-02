// Antigravity CLI (`agy`) binary discovery and status inspection (plan MP5).
// Never extracts or reads OAuth tokens from `agy`; Antigravity owns its own sign-in and credentials.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const HOMEBREW = ["/opt/homebrew/bin", "/usr/local/bin"];
const STATUS_TIMEOUT_MS = 5_000;

export type AgyComputer = {
  env: Record<string, string | undefined>;
  home: string;
  exists: (path: string) => boolean;
};

export type AgyStatus = {
  installed: boolean;
  path: string | null;
  version: string | null;
  signedIn: boolean;
  detail: string;
};

function findOnPath(name: string, { env, exists }: Pick<AgyComputer, "env" | "exists">): string | null {
  const dirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, name);
    if (exists(candidate)) return candidate;
  }
  return null;
}

/** Locates the `agy` binary via `MOONVANE_AGY`, `~/.local/bin/agy`, `PATH`, or Homebrew. */
export function agyPath(
  { env, home, exists }: AgyComputer = { env: process.env, home: homedir(), exists: existsSync },
): string {
  const named = env.MOONVANE_AGY?.trim();
  if (named) return named;
  const local = join(home, ".local", "bin", "agy");
  if (exists(local)) return local;
  const onPath = findOnPath("agy", { env, exists });
  if (onPath) return onPath;
  return HOMEBREW.map((dir) => join(dir, "agy")).find(exists) ?? "agy";
}

function execText(
  command: string,
  args: readonly string[],
  env: Record<string, string | undefined>,
): Promise<{ ok: boolean; stdout: string; stderr: string; notFound: boolean }> {
  return new Promise((resolve) => {
    execFile(command, [...args], { env, timeout: STATUS_TIMEOUT_MS }, (err, stdout, stderr) => {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      resolve({
        ok: err === null,
        stdout: String(stdout ?? "").trim(),
        stderr: String(stderr ?? "").trim(),
        notFound: code === "ENOENT",
      });
    });
  });
}

/** Checks whether `agy` is installed and its version, without touching or exporting any OAuth tokens. */
export async function checkAgyStatus(
  opts: { command?: string; env?: Record<string, string | undefined>; exec?: typeof execText } = {},
): Promise<AgyStatus> {
  const env = opts.env ?? process.env;
  const command = opts.command ?? agyPath({ env, home: homedir(), exists: existsSync });
  const run = opts.exec ?? execText;

  const ver = await run(command, ["--version"], env);
  if (ver.notFound) {
    return {
      installed: false,
      path: null,
      version: null,
      signedIn: false,
      detail: "Antigravity CLI (`agy`) is not installed.",
    };
  }
  if (!ver.ok) {
    const msg = ver.stderr || ver.stdout || "Could not run `agy --version`.";
    return { installed: true, path: command, version: null, signedIn: false, detail: msg };
  }
  const version = ver.stdout.split(/\r?\n/)[0]?.trim() || null;

  const auth = await run(command, ["auth", "status"], env);
  const out = `${auth.stdout}\n${auth.stderr}`.trim();
  const explicitlyLoggedOut = /not logged in|unauthenticated|sign in|login required/i.test(out);
  const signedIn = auth.ok && !explicitlyLoggedOut;
  const detail = signedIn
    ? out || "Signed in via Antigravity CLI"
    : explicitlyLoggedOut
      ? "Run `agy auth login` in a terminal to sign in."
      : version
        ? `Antigravity CLI ${version} installed.`
        : "Antigravity CLI installed.";

  return { installed: true, path: command, version, signedIn, detail };
}
