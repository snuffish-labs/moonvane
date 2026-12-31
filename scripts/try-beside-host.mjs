// Opens the packaged MoonVane as the Dock does while a session host runs, in CI on a Mac (.github/workflows/package.yml):
// `APP` is the bundle. macOS brings an app forward that runs already, and the host is one without a window.

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// As macOS names it once it opens it.
const app = realpathSync(process.env.APP);
const program = join(app, "Contents", "MacOS", "MoonVane");
const socket = join(mkdtempSync("/tmp/moonvane-host-"), "s");
const host = spawn(program, [`--session-host=${socket}`, "--no-sandbox"], { stdio: "inherit" });

/** The MoonVanes that run from this bundle and aren't the host. */
const opened = () =>
  execFileSync("ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8" })
    .split("\n")
    .map((row) => row.trim())
    .filter((row) => row.includes(` ${program}`) && !row.includes("--session-host="));

while (!existsSync(socket)) await wait(100);
// It ends when no MoonVane comes.
const line = connect(socket);
console.warn(execFileSync("lsappinfo", ["info", "-app", String(host.pid)], { encoding: "utf8" }));
execFileSync("open", [app]);
let found = [];
for (let tries = 0; tries < 40 && found.length === 0; tries++) {
  await wait(500);
  found = opened();
}
console.warn(found.length > 0 ? found : "Nothing opened.");
assert.equal(host.exitCode, null);
for (const row of found) process.kill(Number.parseInt(row, 10), "SIGKILL");
line.destroy();
host.kill("SIGKILL");
assert.equal(found.length, 1);
process.exit(0);
