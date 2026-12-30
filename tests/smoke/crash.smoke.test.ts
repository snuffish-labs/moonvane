import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alive } from "@moonvane/core/process";
import { _electron as electron } from "playwright-core";
import { afterEach, expect, it } from "vitest";
import { smokeHome } from "./smoke-app.js";

const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = mkdtempSync(join(tmpdir(), "moonvane-crash-"));
const ran = join(home, "command.pid");

/** Stands in for Claude Code in the middle of a command: it ends once that has, whoever has gone meanwhile. */
const CLAUDE = `#!/usr/bin/env node
const fs = require("node:fs");
const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
process.stdout.on("error", () => {});
if (process.argv.includes("stream-json") && !fs.existsSync(${JSON.stringify(ran)})) {
  const command = require("node:child_process").spawn("sleep", ["60"], { stdio: "ignore" });
  fs.writeFileSync(${JSON.stringify(ran)}, String(command.pid));
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type !== "control_request") return;
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
});
`;

let command = 0;
afterEach(() => {
  if (command > 0 && alive(command)) process.kill(command, "SIGKILL");
});

it("ends the command that a crash left running, once MoonVane opens again", async () => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  const claude = join(home, "claude.cjs");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
  const launch = () =>
    electron.launch({
      ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
      env: { ...env, MOONVANE_CLAUDE: claude },
    });
  const first = await launch();
  await expect.poll(() => existsSync(ran), { timeout: 30_000 }).toBe(true);
  command = Number(readFileSync(ran, "utf8"));
  await expect.poll(() => existsSync(join(profileDir, "session-processes.json")), { timeout: 10_000 }).toBe(true);
  const crashed = once(first.process(), "exit");
  first.process().kill("SIGKILL");
  await crashed;
  expect(alive(command)).toBe(true);

  const again = await launch();
  await expect.poll(() => alive(command), { timeout: 30_000 }).toBe(false);
  await again.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
}, 150_000);
