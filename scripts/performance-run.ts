// `npm run perf`: the same work each time, to see whether a change made MoonVane use less. Starts the built app in a
// throwaway home with a stand-in for Claude Code (no account, no network), reads what it uses while its sessions are
// idle and while they all answer, and prints what the app's own record (src/main/performance) says of both.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { _electron as electron, type Page } from "playwright-core";
import type { RecordLine } from "../src/main/performance/record.ts";

const SESSIONS = 4;
const root = resolve(import.meta.dirname, "..");

/**
 * A Claude Code that, once told something, answers for as long as it runs: 20 pieces of text a second, with a code
 * block in each paragraph and a finished command after every fourth. The first session's command keeps half a core busy.
 */
const CLAUDE = `#!${process.execPath}
const say = (m) => console.log(JSON.stringify({ session_id: "s" + process.pid, uuid: require("node:crypto").randomUUID(), ...m }));
if (!process.argv.includes("stream-json")) { console.log("2.1.0 (Claude Code)"); process.exit(); }
if (!process.argv.some((arg) => arg.startsWith("--permission-prompt-tool"))) process.exit();
const WORDS = "The refund goes back to the card it came from, and the order keeps its number so support can find it. ".split(/(?<= )/);
const CODE = "\\n\\n\`\`\`ts\\nexport function refund(order: Order): Money {\\n  return order.total - order.fee;\\n}\\n\`\`\`\\n\\n";
const paragraph = [...WORDS, ...WORDS, CODE];
let message = 0;
const event = (event) => say({ type: "stream_event", parent_tool_use_id: null, event });
function answer(piece) {
  if (piece === 0) {
    message++;
    event({ type: "message_start", message: { id: "m" + message, role: "assistant", content: [], usage: {} } });
    event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  }
  if (piece < paragraph.length) {
    event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: paragraph[piece] } });
    return setTimeout(answer, 50, piece + 1);
  }
  event({ type: "content_block_stop", index: 0 });
  const content = [{ type: "text", text: paragraph.join("") }];
  if (message % 4 === 0) content.push({ type: "tool_use", id: "t" + message, name: "Bash", input: { command: "npm test" } });
  say({ type: "assistant", parent_tool_use_id: null, message: { id: "m" + message, role: "assistant", content } });
  event({ type: "message_stop" });
  if (message % 4 === 0) {
    const result = { type: "tool_result", tool_use_id: "t" + message, content: "ok\\n".repeat(200) };
    say({ type: "user", parent_tool_use_id: null, message: { role: "user", content: [result] } });
  }
  setTimeout(answer, 50, 0);
}
const HALF = "setInterval(() => { const until = performance.now() + 50; while (performance.now() < until); }, 100)";
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") {
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user" && message === 0) {
    say({ type: "system", subtype: "init", cwd: process.cwd(), tools: [], mcp_servers: [], model: "stand-in", permissionMode: "default", slash_commands: [], apiKeySource: "none" });
    if (JSON.stringify(m).includes("busy")) {
      const child = require("node:child_process").spawn(process.execPath, ["-e", HALF]);
      process.on("exit", () => child.kill());
      process.on("SIGTERM", () => process.exit());
    }
    answer(0);
  }
}).on("close", () => process.exit());
`;

/** Every line of the record in this profile. */
function linesOf(profile: string): RecordLine[] {
  const folder = join(profile, "performance");
  const text = readdirSync(folder).map((file) => readFileSync(join(folder, file), "utf8"));
  return text.flatMap((day) => day.trim().split("\n")).map((line) => JSON.parse(line) as RecordLine);
}

/** The next `count` lines that cover only what happens from now on, so not the one that is half done. */
async function nextLines(profile: string, count: number): Promise<RecordLine[]> {
  const now = new Date().toISOString();
  for (;;) {
    const later = linesOf(profile).filter(({ at }) => at > now);
    if (later.length > count) return later.slice(1, count + 1);
    await wait(500);
  }
}

async function startSession(page: Page, text: string): Promise<void> {
  await page.getByRole("button", { name: /^New session/ }).click();
  const start = page.getByRole("region", { name: "New session" });
  await start.getByRole("textbox", { name: "Message Claude" }).fill(text);
  await start.getByRole("button", { name: /^Send/ }).click();
  await start.waitFor({ state: "detached" });
}

const mean = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;

/** A line for each part of the app and one for the sessions together: CPU in per cent of one core, memory in MB. */
export function table(idle: readonly RecordLine[], working: readonly RecordLine[]): string {
  const both = [idle, working];
  const names = [...new Set(both.flat().flatMap(({ parts }) => Object.keys(parts)))];
  const cells = (of: (line: RecordLine) => { cpu: number; mb: number }[]) =>
    both.flatMap((lines) => {
      const sums = (key: "cpu" | "mb") => mean(lines.map((line) => of(line).reduce((sum, its) => sum + its[key], 0)));
      return [`${(sums("cpu") * 100).toFixed(1)} %`, `${sums("mb").toFixed(0)} MB`];
    });
  const rows = [
    ["", "CPU, idle", "Memory, idle", "CPU, answering", "Memory, answering"],
    ...names.map((name) => [name, ...cells(({ parts }) => (parts[name] ? [parts[name]] : []))]),
    ["all sessions", ...cells(({ sessions }) => Object.values(sessions))],
  ];
  const slow = working.reduce((sum, line) => sum + line.slow.times, 0);
  return [
    ...rows.map((row) => row.map((cell, at) => (at === 0 ? cell.padEnd(14) : cell.padStart(20))).join("")),
    `Slow moments while they answered: ${slow}`,
  ].join("\n");
}

async function run(): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "moonvane-perf-"));
  const project = join(home, "project");
  const profile =
    process.platform === "darwin"
      ? join(home, "Library", "Application Support", "MoonVane")
      : join(home, ".config", "moonvane");
  for (const folder of [join(home, ".claude"), project, join(profile, "performance")])
    mkdirSync(folder, { recursive: true });
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "stand-in-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  writeFileSync(join(profile, "settings.json"), "{}");
  const claude = join(home, "claude.cjs");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
  // Nothing of the user's own: no login, no GitHub token, no keyring.
  const env = {
    ...{ PATH: process.env.PATH ?? "", DISPLAY: process.env.DISPLAY ?? "", XAUTHORITY: process.env.XAUTHORITY ?? "" },
    ...{ HOME: home, XDG_CONFIG_HOME: join(home, ".config"), MOONVANE_CLAUDE: claude },
    // macOS finds the home folder without HOME, so Electron would open the user's real profile.
    CFFIXED_USER_HOME: home,
  };
  const args = [root, ...(process.platform === "linux" ? ["--no-sandbox"] : []), "--dir", project];
  const app = await electron.launch({ args, cwd: root, env, timeout: 60_000 });
  try {
    const page = await app.firstWindow();
    const started = page.evaluate("new Promise((done) => moonvane.sessions((all) => all.length && done(true)))");
    await started;
    for (let at = 1; at < SESSIONS; at++) await page.evaluate(`moonvane.start(${JSON.stringify(project)})`);
    process.stdout.write(`${SESSIONS} idle sessions, for about a minute\n`);
    await wait(10_000);
    const idle = await nextLines(profile, 1);
    process.stdout.write(`${SESSIONS} more that answer, for about two minutes\n`);
    for (let at = 0; at < SESSIONS; at++)
      await startSession(page, at === 0 ? "Refund the order, busy" : "Refund the order");
    const working = await nextLines(profile, 2);
    process.stdout.write(`\n${working[0]?.build}\n${table(idle, working)}\n`);
  } finally {
    // Quitting would ask first, since the sessions still answer.
    const ended = new Promise((done) => app.process().once("exit", done));
    await app.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    await ended;
    rmSync(home, { recursive: true, force: true });
  }
}

if (import.meta.main) await run();
