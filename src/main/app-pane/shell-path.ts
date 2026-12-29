// The PATH your shell has. An app opened from the Dock gets a short one, without Homebrew or nvm, so `npm` isn't there.

import { spawn } from "node:child_process";

const TIMEOUT_MS = 10_000;
/** Around the PATH: what your shell's own files print as it starts goes before it. */
const MARK = "__moonvane_path__";

/** Asks your shell, started as a terminal would. Rejects when it doesn't answer. */
export const shellPath = (shell = process.env.SHELL || "/bin/sh"): Promise<string> =>
  new Promise((resolve, reject) => {
    // Three texts, since `$PATH` with the mark right after it is another variable, and fish has no `${PATH}`.
    const child = spawn(shell, ["-ilc", `printf '%s' "${MARK}" "$PATH" "${MARK}"`], {
      stdio: ["ignore", "pipe", "ignore"],
      // In a group of its own, an interactive shell can't take over the terminal that MoonVane was started from.
      detached: true,
    });
    let said = "";
    const done = (err?: Error) => {
      clearTimeout(timer);
      child.kill("SIGKILL");
      // What the shell's files left running can hold it open for good.
      child.stdout.destroy();
      if (err) reject(err);
    };
    const timer = setTimeout(() => done(new Error(`${shell} took too long to say its PATH.`)), TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      said += text;
      const [, path, after] = said.split(MARK);
      if (path === undefined || after === undefined) return;
      done();
      resolve(path);
    });
    child.once("error", done);
    child.stdout.once("end", () => done(new Error(`${shell} didn't say its PATH.`)));
  });
