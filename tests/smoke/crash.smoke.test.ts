import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { SPEAKS } from "@moonvane/core/host-line";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { beforeAll, expect, it, onTestFinished } from "vitest";
import { sessionHosts, smokeHome } from "./smoke-app.js";

const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = mkdtempSync(join(tmpdir(), "moonvane-crash-"));
const ran = join(home, "command.pid");
const claude = join(home, "claude.cjs");
/** What the server was told. */
const heard = join(home, "server-heard");

/**
 * Stands in for Claude Code in the middle of a command: asked to end, it ends that too; else it ends once that has,
 * whoever has gone meanwhile.
 */
const CLAUDE = `#!/usr/bin/env node
const fs = require("node:fs");
const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
process.stdout.on("error", () => {});
if (process.argv.includes("stream-json") && !fs.existsSync(${JSON.stringify(ran)})) {
  const command = require("node:child_process").spawn("sleep", ["60"], { stdio: "ignore" });
  fs.writeFileSync(${JSON.stringify(ran)}, String(command.pid));
  process.on("SIGTERM", () => { command.kill(); process.exit(0); });
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type !== "control_request") return;
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
});
`;

/** Stands in for SSH: a server with one session, whose process there has the number of `decoy`, a process here. */
const sshTo = (decoy: number) => `#!/usr/bin/env node
const say = (word) => process.stdout.write(JSON.stringify({ to: "host", word }) + "\\n");
const said = [{ type: "started", pid: ${decoy}, claude: true }, { type: "ready" }];
say({ type: "hello", speaks: ${SPEAKS}, sessions: [{ id: "1", said }] });
const its = { id: "1", name: "Fix the cart", folder: "/srv/cart", repository: null, state: "idle", since: Date.now(), onlyHere: null };
// As the real one, only once MoonVane hears.
process.stdin.once("data", () =>
  say({ type: "server", name: "north", paused: false, sessions: [{ ...its, place: { id: "/srv/cart", name: "cart" } }] }),
);
process.stdin.on("data", (said) => require("node:fs").appendFileSync(${JSON.stringify(heard)}, said));
process.stdin.on("end", () => process.exit(0));
`;

async function crash(app: ElectronApplication): Promise<void> {
  const ended = once(app.process(), "exit");
  app.process().kill("SIGKILL");
  await ended;
}

let command = 0;
/** Whether it still runs. One that has ended can stay in the list for a while, as Z, until the system clears it. */
const runs = (pid: number) =>
  !/^(?:Z.*)?$/.test(spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim());

function writtenDown(): unknown {
  const file = join(profileDir, "session-processes.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
}

/** Starts MoonVane with a command that runs in its session. */
async function launchWithCommand() {
  // Not in afterEach: what a failure says of the processes comes first.
  onTestFinished(() => {
    if (command > 0 && runs(command)) process.kill(command, "SIGKILL");
  });
  rmSync(ran, { force: true });
  rmSync(join(profileDir, "session-processes.json"), { force: true });
  const app = await launch();
  await expect.poll(() => existsSync(ran) && readFileSync(ran, "utf8"), { timeout: 30_000 }).toBeTruthy();
  command = Number(readFileSync(ran, "utf8"));
  // The session's process and Claude Code's: a crash before both are written down leaves the command running.
  await expect.poll(writtenDown, { timeout: 10_000 }).toHaveLength(2);
  return app;
}

function hostOf(app: ElectronApplication): number {
  const [host] = sessionHosts(app.process().pid);
  if (!host) throw new Error("MoonVane has no session host.");
  return host;
}

const launch = () =>
  electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, PATH: `${home}${delimiter}${env.PATH}`, MOONVANE_CLAUDE: claude },
  });

beforeAll(() => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
});

it("ends the command that a crash of the session host too left running, once MoonVane opens again", async () => {
  const app = await launchWithCommand();
  process.kill(hostOf(app), "SIGKILL");
  await crash(app);
  expect(runs(command)).toBe(true);

  const again = await launch();
  await expect.poll(() => runs(command), { timeout: 30_000 }).toBe(false);
  // Not with app.exit: while its window still opens, Electron can hang on that and never end. Its host would wait on.
  for (const pid of sessionHosts(again.process().pid)) process.kill(pid, "SIGKILL");
  await crash(again);
}, 150_000);

it("ends no process of this computer that has the number of one on your own server", async () => {
  const decoy = spawn("sleep", ["120"], { stdio: "ignore" });
  onTestFinished(() => void decoy.kill());
  writeFileSync(join(home, "ssh"), sshTo(Number(decoy.pid)), { mode: 0o755 });
  writeFileSync(join(profileDir, "settings.json"), JSON.stringify({ serverAddress: "sam@north.example.com" }));
  const shows = async (app: ElectronApplication) =>
    (await app.firstWindow()).getByText("Fix the cart").first().waitFor({ timeout: 30_000 });

  const app = await launchWithCommand();
  await shows(app);
  // What you chose for every session reaches those there too.
  for (const type of ["always", "code-drawings"])
    await expect.poll(() => readFileSync(heard, "utf8")).toContain(`"to":"session","id":"1","msg":{"type":"${type}"`);
  process.kill(hostOf(app), "SIGKILL");
  await crash(app);

  const again = await launch();
  await shows(again);
  // What the crash left of the session here is ended by now, so what was to end has.
  await expect.poll(() => runs(command), { timeout: 30_000 }).toBe(false);
  expect(decoy.exitCode ?? decoy.signalCode).toBeNull();
  for (const pid of sessionHosts(again.process().pid)) process.kill(pid, "SIGKILL");
  await crash(again);
}, 150_000);
