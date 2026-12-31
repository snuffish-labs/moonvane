// Runs git, for everything in core that asks it something.

import { execFile } from "node:child_process";
import { gitProgram } from "./git-program.js";

// Byte limit for one diff; git's output past it is an error, not a silent cut.
const MAX_OUTPUT = 64 * 1024 * 1024;

export async function git(
  cwd: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
  input?: string | Buffer,
  encoding: "utf8" | "base64" = "utf8",
  signal?: AbortSignal,
): Promise<string> {
  const program = await gitProgram();
  return new Promise((resolve, reject) => {
    const child = execFile(
      program,
      ["-C", cwd, "-c", "core.quotePath=false", ...args],
      {
        ...{ encoding, maxBuffer: MAX_OUTPUT, env: env ? { ...process.env, ...env } : process.env },
        ...(signal ? { signal } : {}),
      },
      (err, out, stderr) => {
        // execFile encodes both streams alike, and git's reason is text whatever the output is.
        const why = Buffer.from(stderr, encoding).toString().trim();
        if (err) reject(new Error(`git ${args[0]} failed in ${cwd}: ${why || err.message}`));
        else resolve(out);
      },
    );
    child.stdin?.on("error", () => {
      // A git that stops before it has read it all breaks the pipe: its exit says why, and rejects above.
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

/** Runs git where an exit code of 1 is an answer, not a failure: what it printed, and whether it exited with 0. */
export async function answer(cwd: string, args: string[], signal?: AbortSignal): Promise<{ out: string; ok: boolean }> {
  const program = await gitProgram();
  return new Promise((resolve, reject) => {
    const opts = { encoding: "utf8", maxBuffer: MAX_OUTPUT, ...(signal ? { signal } : {}) } as const;
    execFile(program, ["-C", cwd, "-c", "core.quotePath=false", ...args], opts, (err, out, stderr) => {
      if (!err || err.code === 1) resolve({ out, ok: !err });
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}
