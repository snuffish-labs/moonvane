// Opens the packaged MoonVane as Finder does while a session host runs, in CI on a Mac (.github/workflows/package.yml):
// `APP` is the bundle. macOS brings an app that runs already forward, and the host is one without a window.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// As macOS names it once it opens it.
const app = realpathSync(process.env.APP);
const program = join(app, "Contents", "MacOS", "MoonVane");

/** The MoonVanes that run from this bundle and aren't the host. */
const running = () =>
  spawnSync("ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8" })
    .stdout.split("\n")
    .map((row) => row.trim())
    .filter((row) => row.includes(` ${program}`) && !row.includes("--session-host="));

/** Opens the app, and gives the MoonVanes that run then. */
async function opens(...how) {
  const { status, stderr } = spawnSync("open", [...how, app], { encoding: "utf8" });
  let found = [];
  for (let tries = 0; status === 0 && tries < 20 && found.length === 0; tries++) {
    await wait(500);
    found = running();
  }
  console.warn(`open ${how.join(" ")}: ${status} ${stderr.trim()}\n${found.join("\n") || "Nothing opened."}`);
  return found;
}

/** Ends them, and waits until macOS has them gone. */
async function ends(rows) {
  for (const row of rows) process.kill(Number.parseInt(row, 10), "SIGKILL");
  while (running().length > 0) await wait(100);
  await wait(2_000);
}

// Without a host, so that a runner where nothing can be opened says so.
const alone = await opens();
await ends(alone);

const socket = join(mkdtempSync("/tmp/moonvane-host-"), "s");
const host = spawn(program, [`--session-host=${socket}`, "--no-sandbox"], { stdio: "inherit" });
while (!existsSync(socket)) await wait(100);
// The host ends when no MoonVane comes.
const line = connect(socket);
await wait(3_000);
const unasked = running();
const beside = await opens();
await ends(beside);
// Says more when the one above fails.
const another = await opens("-n");
await ends(another);
const lives = host.exitCode === null && host.signalCode === null;
line.destroy();
host.kill("SIGKILL");
assert.deepEqual(
  { alone: alone.length, unasked: unasked.length, beside: beside.length, another: another.length, lives },
  { alone: 1, unasked: 0, beside: 1, another: 1, lives: true },
);
process.exit(0);
