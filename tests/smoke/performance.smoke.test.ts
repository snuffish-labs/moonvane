import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { smokeHome } from "./smoke-app.js";

/** From the readings to a session that improves MoonVane, through the built app to a stand-in for Claude Code. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = join(home, "moonvane");
const heard = join(home, "heard.json");
let app: ElectronApplication;
let page: Page;

/** A Claude Code that writes down the first message it gets. */
const CLAUDE = `#!${process.execPath}
const say = (m) => console.log(JSON.stringify(m));
if (!process.argv.includes("stream-json")) { console.log("2.1.0 (Claude Code)"); process.exit(); }
if (!process.argv.some((arg) => arg.startsWith("--permission-prompt-tool"))) process.exit();
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") {
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") require("node:fs").writeFileSync(${JSON.stringify(heard)}, JSON.stringify(m.message.content));
});
`;

/** A line of the record from `ago` ms ago. */
const line = (ago: number) => ({
  ...{ at: new Date(Date.now() - ago).toISOString(), build: "0.1.0 abc1234", seconds: 30 },
  parts: { main: { cpu: 0.02, mb: 168 }, window: { cpu: 0.88, mb: 301 } },
  ...{ sessions: {}, processes: [], slow: { times: 0, longest: [] } },
});

beforeAll(async () => {
  const record = join(profileDir, "performance");
  mkdirSync(record, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  // By the local day, and one that began a moment ago has the others in the file before it.
  for (const ago of [90_000, 60_000, 30_000]) {
    const file = join(record, `${new Date(Date.now() - ago).toLocaleDateString("sv-SE")}.jsonl`);
    writeFileSync(file, `${JSON.stringify(line(ago))}\n`, { flag: "a" });
  }
  mkdirSync(join(project, ".git"), { recursive: true });
  const claude = join(home, "claude.cjs");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
  app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, MOONVANE_CLAUDE: claude },
  });
  page = await app.firstWindow();
  await page.evaluate("new Promise((done) => moonvane.sessions((all) => all.length && done(true)))");
}, 90_000);
// Not `close`, which asks first: the stand-in never ends its turn.
afterAll(() => app?.evaluate(({ app }) => app.exit(0)).catch(() => undefined));

it("shows what it uses now, and starts a session from it only where MoonVane's code is", async () => {
  await page.getByRole("button", { name: /^Performance: CPU/ }).click();
  const view = page.getByRole("region", { name: "Performance", exact: true });
  const main = view.locator(".kd-list-row", { has: page.getByRole("button", { name: "Main", exact: true }) });
  // This very app, read from the system a moment ago.
  await expect.poll(() => main.textContent(), { timeout: 15_000 }).toMatch(/\d+ %\d{2,3} MB$/);
  await view.getByRole("button", { name: /^Improve MoonVane with Claude/ }).click();
  await view.getByText("None of the folders you have worked in is a checkout of snuffish-labs/moonvane.").waitFor();
  expect(existsSync(heard)).toBe(false);

  const origin = '[remote "origin"]\n\turl = git@github.com:snuffish-labs/moonvane.git\n';
  writeFileSync(join(project, ".git", "config"), origin);
  await page.keyboard.press("i");
  await expect.poll(() => existsSync(heard), { timeout: 30_000 }).toBe(true);
  const message = JSON.stringify(JSON.parse(readFileSync(heard, "utf8")));
  expect(message).toContain("Look at what MoonVane used of my computer in the last 10 minutes");
  const file = /The readings of that time are in (\S+\.jsonl),/.exec(message)?.[1] ?? "";
  expect(readFileSync(file, "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(3);
  // It reads the record without asking for each file.
  const started = (await page.evaluate("new Promise((done) => moonvane.sessions(done))")) as { folders?: string[] }[];
  expect(started.map(({ folders }) => folders)).toContainEqual([join(profileDir, "performance")]);
}, 90_000);
