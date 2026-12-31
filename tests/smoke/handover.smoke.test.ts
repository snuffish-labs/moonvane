import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alive } from "@moonvane/core/process";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterEach, beforeAll, expect, it } from "vitest";
import { sessionHosts, smokeHome } from "./smoke-app.js";

/** The built app, quit for a new build or killed in the middle of a turn, with a stand-in for Claude Code. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = mkdtempSync(join(tmpdir(), "moonvane-handover-"));
const claude = join(home, "claude.cjs");
/** The turn ends once this is there. */
const go = join(home, "go");
/** What each stand-in that a session ran was started with, one a line. */
const starts = join(home, "starts");
/** What it was told, one a line, with the process that heard it. */
const told = join(home, "told");

const CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const SESSION = "11111111-1111-4111-8111-111111111111";
const say = (m) => console.log(JSON.stringify({ session_id: SESSION, uuid: require("node:crypto").randomUUID(), ...m }));
if (!process.argv.includes("stream-json")) { console.log("2.1.0 (Claude Code)"); process.exit(); }
if (!process.argv.some((arg) => arg.startsWith("--permission-prompt-tool"))) process.exit();
const resumed = process.argv.join(" ").includes(SESSION);
fs.appendFileSync(${JSON.stringify(starts)}, JSON.stringify({ pid: process.pid, resumed }) + "\\n");
let message = 0;
const answer = (text) => {
  message++;
  say({ type: "assistant", parent_tool_use_id: null, message: { id: "m" + message, role: "assistant", content: [{ type: "text", text }] } });
};
const ends = () => {
  if (!fs.existsSync(${JSON.stringify(go)})) return setTimeout(ends, 50);
  answer(resumed ? "There are as many as before." : "All of it is counted.");
  say({ type: "result", subtype: "success", is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: "", total_cost_usd: 0, usage: {} });
};
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") {
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    fs.appendFileSync(${JSON.stringify(told)}, process.pid + " " + JSON.stringify(m.message.content) + "\\n");
    say({ type: "system", subtype: "init", cwd: process.cwd(), tools: [], mcp_servers: [], model: "stand-in", permissionMode: "default", slash_commands: [], apiKeySource: "none" });
    answer("I count the files.");
    ends();
  }
}).on("close", () => process.exit());
`;

const apps: ElectronApplication[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.evaluate((electron) => electron.app.exit(0)).catch(() => undefined);
});

async function launch() {
  const app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, MOONVANE_CLAUDE: claude },
  });
  apps.push(app);
  return { app, page: await app.firstWindow() };
}

async function crash(app: ElectronApplication): Promise<void> {
  const ended = once(app.process(), "exit");
  app.process().kill("SIGKILL");
  await ended;
}

const startsSoFar = () =>
  existsSync(starts)
    ? readFileSync(starts, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { pid: number; resumed: boolean })
    : [];

const write = async (page: Page, text: string) => {
  const box = page.getByRole("textbox", { name: "Message Claude" });
  await box.fill(text);
  await box.press("Enter");
};

beforeAll(() => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
});

it("goes on with a turn in a new build, and moves the session there once that is over", async () => {
  const { app, page } = await launch();
  await write(page, "Count the files.");
  await page.getByText("I count the files.").waitFor();
  const [host] = sessionHosts(app.process().pid);
  const [first] = startsSoFar();
  if (!host || !first) throw new Error("No session runs.");

  // It waits in the window for the turn to end, and is sent once by the next one.
  await write(page, "Then the folders.");
  await expect.poll(() => existsSync(join(profileDir, "waiting-messages.json"))).toBe(true);
  const gone = once(app.process(), "exit");
  await app.evaluate((electron) => electron.app.quit());
  const goesOn = page.getByRole("button", { name: "Quit, it goes on" });
  await goesOn.waitFor();
  // It can close the window before Playwright has the click's end.
  void goesOn.click().catch(() => undefined);
  await gone;
  expect([alive(host.pid), alive(first.pid)]).toEqual([true, true]);

  const next = await launch();
  await next.page.getByText("I count the files.").waitFor();
  const inOldBuild = next.page.getByText("In the build you left. It moves here when the turn ends.");
  await inOldBuild.waitFor();
  expect(startsSoFar()).toEqual([first]);
  writeFileSync(go, "");
  await next.page.getByText("All of it is counted.").first().waitFor();
  await expect.poll(startsSoFar, { timeout: 20_000 }).toEqual([first, { pid: expect.any(Number), resumed: true }]);
  await expect.poll(() => alive(host.pid) || alive(first.pid), { timeout: 15_000 }).toBe(false);
  const heard = readFileSync(told, "utf8").trim().split("\n");
  expect(heard.map((line) => line.startsWith(`${first.pid} `))).toEqual([true, true]);
  expect(heard[1]).toContain("Then the folders.");
  expect(await inOldBuild.count()).toBe(0);
  // It goes on in the new build's own host, which an ordinary quit ends.
  await write(next.page, "Count them again.");
  await next.page.getByText("There are as many as before.").waitFor();
  const [own] = sessionHosts(next.app.process().pid);
  const [, moved] = startsSoFar();
  if (!own || !moved) throw new Error("The session didn't move.");
  const quits = once(next.app.process(), "exit");
  await next.app.evaluate((electron) => electron.app.quit());
  await quits;
  await expect.poll(() => alive(own.pid) || alive(moved.pid), { timeout: 15_000 }).toBe(false);
}, 150_000);

it("goes on with a turn when MoonVane crashes, but not when it crashes again at once", async () => {
  for (const file of [go, starts, told]) rmSync(file, { force: true });
  const { app, page } = await launch();
  await write(page, "Count the files.");
  await page.getByText("I count the files.").first().waitFor();
  const [host] = sessionHosts(app.process().pid);
  const first = startsSoFar().at(-1);
  if (!host || !first) throw new Error("No session runs.");
  await crash(app);

  const next = await launch();
  await next.page.getByRole("button", { name: "Stop", exact: false }).first().waitFor();
  expect([alive(host.pid), alive(first.pid)]).toEqual([true, true]);
  expect(startsSoFar().at(-1)).toEqual(first);
  await crash(next.app);
  expect([alive(host.pid), alive(first.pid)]).toEqual([true, true]);

  await launch();
  await expect.poll(() => alive(host.pid) || alive(first.pid), { timeout: 20_000 }).toBe(false);
  await expect.poll(() => startsSoFar().at(-1)?.pid, { timeout: 20_000 }).not.toBe(first.pid);
}, 150_000);
