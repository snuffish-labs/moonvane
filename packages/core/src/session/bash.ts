// User `! <cmd>` shell command runner for MoonVane sessions.

import { spawn } from "node:child_process";
import type { BashResult } from "../protocol.js";
import { SESSION_CAPS } from "./caps.js";

export const BASH_TIMEOUT_MS = 120_000;
export const BASH_KILL_GRACE_MS = 3_000;
export const BASH_DRAIN_MS = 200;

export type ShellFn = (command: string, cwd: string, signal: AbortSignal) => Promise<BashResult>;

export function capOutput(s: string, max: number = SESSION_CAPS.message): string {
  return s.length > max ? `…${s.slice(s.length - max)}` : s;
}

/** Formats a `! <cmd>` result for injection into the agent's context on the next turn. */
export function bashContext(result: BashResult): string {
  const status = result.timedOut ? "timed out" : `exit ${result.exitCode ?? "unknown"}`;
  const body = result.output.trim() ? `\n${result.output}` : "";
  return `User ran \`! ${result.command}\` (${status}).${body}`;
}

/** Runs `command` in the user's shell with process-group termination on abort or timeout. */
export const runShell = (
  command: string,
  cwd: string,
  signal: AbortSignal,
  onStart?: (pid: number) => void,
): Promise<BashResult> =>
  new Promise((resolve) => {
    const shell = process.env.SHELL || "/bin/sh";
    const child = spawn(shell, ["-c", command], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
      detached: true,
    });
    if (child.pid !== undefined) onStart?.(child.pid);
    let out = "";
    let timedOut = false;
    let finished = false;
    let exited = false;
    let escalate: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;

    const add = (buf: Buffer) => {
      out = capOutput(out + buf.toString("utf8"), SESSION_CAPS.message * 2);
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);

    const signalGroup = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, sig);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ESRCH") child.kill(sig);
      }
    };

    const kill = () => {
      if (finished || escalate) return;
      signalGroup("SIGTERM");
      escalate = setTimeout(() => signalGroup("SIGKILL"), BASH_KILL_GRACE_MS);
      escalate.unref();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, BASH_TIMEOUT_MS);

    const done = (exitCode: number | null, extra = "") => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(drain);
      signal.removeEventListener("abort", kill);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ command, output: capOutput(out + extra), exitCode, timedOut });
    };

    if (signal.aborted) kill();
    else signal.addEventListener("abort", kill, { once: true });

    child.on("error", (e) => {
      if (!exited) done(null, `${out ? "\n" : ""}${e.message}`);
    });
    child.on("exit", (code) => {
      exited = true;
      drain = setTimeout(() => done(code), BASH_DRAIN_MS);
    });
  });
