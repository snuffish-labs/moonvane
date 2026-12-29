// What Settings › Servers and plugins shares (plan LD12): Claude Code's own command, which makes each change, and its
// files, which MoonVane only reads.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { claudePath } from "@moonvane/core/env";
import { isObject } from "@moonvane/core/json-file";

/** The official marketplace alone lists 5 MB of plugins, and Node stops a command at 1 MB by itself. */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** Longer than the two minutes Claude Code gives a marketplace to be cloned. */
const TIMEOUT_MS = 150_000;

/** Runs Claude Code in `cwd` with `input` on its stdin, and gives what it wrote. Rejects with what it said was wrong. */
export type RunClaude = (args: string[], cwd: string, input?: string) => Promise<string>;

export const runClaude =
  (env: () => NodeJS.ProcessEnv): RunClaude =>
  (args, cwd, input = "") =>
    new Promise((resolve, reject) => {
      const child = execFile(
        claudePath(),
        args,
        { cwd, env: env(), timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT },
        (err, stdout, stderr) => {
          if (err) reject(new Error(stderr.trim().replace(/^× /, "") || err.message));
          else resolve(stdout);
        },
      );
      // Claude Code may end before it has read it all, and its own answer says why.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    });

/** A Claude Code file; null when there is none. */
export async function readClaudeFile(file: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if (isObject(err) && err.code === "ENOENT") return null;
    throw err;
  }
  try {
    const read: unknown = JSON.parse(text);
    if (isObject(read)) return read;
  } catch {
    // Said below, with the file's name.
  }
  throw new Error(`${file} isn't valid JSON.`);
}
