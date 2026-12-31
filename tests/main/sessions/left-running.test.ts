import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { alive } from "@moonvane/core/process";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LeftRunning } from "../../../src/main/sessions/left-running.js";

let dir: string;
let file: string;
let started: ChildProcess[];
let commands: number[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-left-"));
  file = join(dir, "session-processes.json");
  started = [];
  commands = [];
});
afterEach(() => {
  for (const child of started) child.kill("SIGKILL");
  for (const pid of commands) if (alive(pid)) process.kill(pid, "SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

const launch = () =>
  new LeftRunning(file, (err) => {
    throw err;
  });

/** Stands in for Claude Code in the middle of a command: a process that waits for one it started. */
async function claudeInACommand() {
  const child = spawn("sh", ["-c", "sleep 60 & echo $!; wait"], { stdio: ["ignore", "pipe", "ignore"] });
  started.push(child);
  const [said] = await once(child.stdout, "data");
  const command = Number(String(said));
  commands.push(command);
  return { child, pid: child.pid as number, command };
}

it("ends Claude Code and the command it runs, which a crash left", async () => {
  const claude = await claudeInACommand();
  const before = launch();
  before.started(claude.pid);
  await before.flushed();

  const exit = once(claude.child, "exit");
  const ended = await launch().end();
  await exit;
  expect(ended).toEqual([claude.pid, claude.command]);
  // It counts as there until the system has cleared it up, which can take a moment.
  await expect.poll(() => alive(claude.command), { timeout: 10_000 }).toBe(false);
}, 15_000);

it("leaves what runs under a host that goes on, also for the launch after a crash", async () => {
  const [host, other] = [await claudeInACommand(), await claudeInACommand()];
  const before = launch();
  for (const pid of [host.command, other.pid]) before.started(pid);
  await before.flushed();
  const now = launch();
  expect(await now.end([host.pid])).toEqual([other.pid, other.command]);
  await now.flushed();
  expect(alive(host.command)).toBe(true);
  expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject([{ pid: host.command }]);
}, 15_000);

it("leaves another program that got the pid since", async () => {
  const other = await claudeInACommand();
  writeFileSync(file, JSON.stringify([{ pid: other.pid, start: "another start" }]));
  expect(await launch().end()).toEqual([]);
  expect(alive(other.pid)).toBe(true);
});

it("has nothing to end at the first launch, and forgets what has ended by itself", async () => {
  expect(await launch().end()).toEqual([]);
  const [first, second] = [await claudeInACommand(), await claudeInACommand()];
  const processes = launch();
  processes.started(first.pid);
  const exit = once(first.child, "exit");
  first.child.kill("SIGKILL");
  await exit;
  processes.started(second.pid);
  await processes.flushed();
  expect(JSON.parse(readFileSync(file, "utf8")).map((p: { pid: number }) => p.pid)).toEqual([second.pid]);
});
