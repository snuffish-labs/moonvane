import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASH_DRAIN_MS,
  BASH_KILL_GRACE_MS,
  BASH_TIMEOUT_MS,
  bashContext,
  capOutput,
  runShell,
} from "../../src/session/bash.js";
import { SESSION_CAPS } from "../../src/session/caps.js";

let dir: string;
/** Processes a test started, killed afterwards in case the runner left one running. */
const pids: number[] = [];

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "kladler-bash-")));
  vi.stubEnv("SHELL", "/bin/sh");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone, as it should be.
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

/** Whether `pid` still runs: a zombie, which has ended but waits for its parent to reap it, doesn't count. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const stat = `/proc/${pid}/stat`;
  return !existsSync(stat) || !/^\d+ \(.*\) Z/.test(readFileSync(stat, "utf8"));
}

/**
 * The pid a command wrote to `file` in the test's folder, once it has. It polls on real time, since `vi.waitFor` would
 * move fake timers on.
 */
async function pidIn(file: string): Promise<number> {
  const path = join(dir, file);
  for (let tries = 0; tries < 250; tries++) {
    const text = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (/^\d+\n$/.test(text)) {
      pids.push(Number(text));
      return Number(text);
    }
    await sleep(20);
  }
  throw new Error(`the command wrote no pid to ${file}`);
}

describe("runShell", () => {
  it("tells the pid of the shell it runs the command in", async () => {
    const started: number[] = [];
    const { output } = await runShell("echo $$", dir, new AbortController().signal, (pid) => started.push(pid));
    expect(started).toEqual([Number(output)]);
  });

  it("runs the command in the folder and gives back its exit code with stdout and stderr in one output", async () => {
    const result = await runShell("pwd; echo to-err >&2; exit 3", dir, new AbortController().signal);
    expect(result).toEqual({
      command: "pwd; echo to-err >&2; exit 3",
      output: `${dir}\nto-err\n`,
      exitCode: 3,
      timedOut: false,
    });
  });

  it("keeps the end of an output longer than a message, after a leading …", async () => {
    const result = await runShell(
      "head -c 50000 /dev/zero | tr '\\0' x; echo; echo the-end",
      dir,
      new AbortController().signal,
    );
    expect(result.exitCode).toBe(0);
    expect(result.output).toHaveLength(SESSION_CAPS.message + 1);
    expect(result.output).toMatch(/^…x+\nthe-end\n$/);
  });

  it("says why a shell that can't start failed, with no exit code", async () => {
    vi.stubEnv("SHELL", join(dir, "no-such-shell"));
    const result = await runShell("echo hi", dir, new AbortController().signal);
    expect(result).toEqual({
      command: "echo hi",
      output: `spawn ${join(dir, "no-such-shell")} ENOENT`,
      exitCode: null,
      timedOut: false,
    });
  });

  it("on abort, ends the command's whole process group, a child it started included", async () => {
    const ctl = new AbortController();
    const run = runShell("echo started; sleep 30 & echo $! > child; wait", dir, ctl.signal);
    const child = await pidIn("child");
    expect(alive(child)).toBe(true);

    ctl.abort();
    const result = await run;

    expect(result).toEqual({ command: expect.any(String), output: "started\n", exitCode: null, timedOut: false });
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 2_000 });
  });

  it("stops a command at once when its signal is already aborted", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const result = await runShell("sleep 30; echo ran", dir, ctl.signal);
    expect(result.exitCode).toBeNull();
    expect(result.output).toBe("");
  });

  it("on timeout, asks the group to stop, and kills it once the grace period is up if it doesn't", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let result: Awaited<ReturnType<typeof runShell>> | undefined;
    // The shell and its sleep ignore SIGTERM, so only SIGKILL ends them.
    void runShell("trap '' TERM; sleep 30 & echo $! > child; wait", dir, new AbortController().signal).then(
      (r) => (result = r),
    );
    const child = await pidIn("child");

    await vi.advanceTimersByTimeAsync(BASH_TIMEOUT_MS + BASH_KILL_GRACE_MS - 1);
    await sleep(300);
    expect(alive(child)).toBe(true);
    expect(result).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 2_000 });
    await vi.waitFor(
      async () => {
        await vi.advanceTimersByTimeAsync(BASH_DRAIN_MS);
        expect(result).toBeDefined();
      },
      { timeout: 2_000 },
    );
    expect(result).toMatchObject({ exitCode: null, timedOut: true });
  });
});

describe("capOutput", () => {
  it("keeps text up to the cap as it is, and only the end of longer text after a leading …", () => {
    expect(capOutput("abc", 3)).toBe("abc");
    expect(capOutput("abcdef", 3)).toBe("…def");
    expect(capOutput("x".repeat(SESSION_CAPS.message))).toHaveLength(SESSION_CAPS.message);
    expect(capOutput(`${"x".repeat(SESSION_CAPS.message)}!`)).toBe(`…${"x".repeat(SESSION_CAPS.message - 1)}!`);
  });
});

describe("bashContext", () => {
  it("tells Claude the command, how it ended and its output", () => {
    expect(bashContext({ command: "ls", output: "a.txt\n", exitCode: 0, timedOut: false })).toBe(
      "User ran `! ls` (exit 0).\na.txt\n",
    );
    expect(bashContext({ command: "make", output: "boom\n", exitCode: 2, timedOut: false })).toBe(
      "User ran `! make` (exit 2).\nboom\n",
    );
  });

  it("says a command timed out, or that its exit is unknown when it was stopped", () => {
    expect(bashContext({ command: "sleep 999", output: "", exitCode: null, timedOut: true })).toBe(
      "User ran `! sleep 999` (timed out).",
    );
    expect(bashContext({ command: "sleep 999", output: "", exitCode: null, timedOut: false })).toBe(
      "User ran `! sleep 999` (exit unknown).",
    );
  });

  it("leaves out an output that is empty or only whitespace", () => {
    expect(bashContext({ command: "true", output: " \n\t", exitCode: 0, timedOut: false })).toBe(
      "User ran `! true` (exit 0).",
    );
  });
});
