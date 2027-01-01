import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { smokeHome } from "./smoke-app.js";

/** A terminal in the built app: a real shell in a process of its own, which the window types in. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = join(home, "project");
let app: ElectronApplication;
let page: Page;
let session: string;

/** A Claude Code that only starts, since a session takes no keys until it has. */
const CLAUDE = `#!${process.execPath}
if (!process.argv.includes("stream-json")) { console.log("2.1.0 (Claude Code)"); process.exit(); }
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type !== "control_request") return;
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  console.log(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } }));
});`;

beforeAll(async () => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  mkdirSync(project);
  const claude = join(home, "claude.cjs");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
  app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, SHELL: "/bin/bash", MOONVANE_CLAUDE: claude },
  });
  page = await app.firstWindow();
  // Less than a test has, so the step that waits is the one that fails.
  page.setDefaultTimeout(10_000);
  session = await page.evaluate("new Promise((done) => moonvane.sessions(([first]) => first && done(first.id)))");
  await page.evaluate(`moonvane.terminal.list("${session}", (list) => { window.terminals = list; })`);
}, 90_000);
afterAll(() => app?.close());

const list = () => page.evaluate("terminals") as Promise<{ id: string; doing: string | null }[]>;

it("runs a program that asks for input in the session's folder, and shows it again to a page that comes later", async () => {
  const id = await page.evaluate(`moonvane.terminal.start("${session}", { cols: 80, rows: 24 })`);
  const show = `window.said = ""; window.leave = moonvane.terminal.show("${id}", (text, owed) => {
    said += text;
    if (owed) moonvane.terminal.read("${id}", owed);
  }, console.error); null`;
  await page.evaluate(show);
  const type = (text: string) => page.evaluate(`moonvane.terminal.write("${id}", ${JSON.stringify(text)})`);
  // The question is in two parts, so the command's own echo isn't taken for it: an answer typed before `read` waits is lost.
  await type(`read -p "Your ""name? " n; echo "$n lives in $PWD"; sleep 60\r`);
  await expect.poll(() => page.evaluate("said")).toContain("Your name? ");
  await type("shop\r");
  await expect.poll(() => page.evaluate("said")).toContain(`shop lives in ${project}`);
  await expect.poll(list).toMatchObject([{ id, doing: "sleep 60" }]);
  await page.evaluate("leave()");
  await page.evaluate(show);
  await expect.poll(() => page.evaluate("said")).toContain(`shop lives in ${project}`);
  await page.evaluate(`moonvane.terminal.end("${id}")`);
  await expect.poll(list).toEqual([]);
});

it("opens under the conversation with one key, keeps the program's keys, and gives Claude what it shows", async () => {
  const box = page.locator("textarea.kd-composer-box");
  await box.click();
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  const rows = terminal.locator(".xterm-rows");
  const hasFocus = (selector: string) => page.evaluate(`document.activeElement.closest("${selector}") !== null`);
  await page.keyboard.press("Control+Shift+T");
  await rows.getByText(/[$#]/).first().waitFor();
  // Esc leaves any other field. Ctrl G then has the shell forget it, or it would be the start of a key there.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+g");
  await page.keyboard.type('read -p "Which one? " n; echo "It is $n"');
  await page.keyboard.press("Enter");
  // A row of its own: the command has these words too, and a ↵ typed before `read` runs doesn't end its line.
  await rows.getByText("Which one?", { exact: true }).waitFor();
  await page.keyboard.type("seven x");
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Enter");
  await rows.getByText("It is seven", { exact: true }).waitFor();
  expect(await hasFocus(".kd-terminal")).toBe(true);

  await terminal.getByRole("button", { name: "Give to Claude" }).click();
  await expect.poll(() => box.inputValue()).toMatch(/^```\n[\s\S]*It is seven\n[\s\S]*\n```\n$/);
  await expect.poll(() => hasFocus(".kd-composer-box")).toBe(true);

  await page.keyboard.press("Control+Shift+T");
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  // It answers a program that asks where the cursor is, once: drawn again, it would type the answer in the shell.
  await page.keyboard.type(`printf "\\033[6n"; read -sd R at; echo "asked \${#at}"`);
  await page.keyboard.press("Enter");
  await rows.getByText(/^asked [4-9]$/).waitFor();
  await page.keyboard.type("sleep 62");
  await page.keyboard.press("Enter");
  await terminal.getByRole("tab", { name: "sleep 62" }).waitFor();
  await page.keyboard.press("Control+Shift+T");
  await terminal.waitFor({ state: "detached" });
  expect(await hasFocus(".kd-composer-box")).toBe(true);

  await page.keyboard.press("Control+Shift+T");
  await rows.getByText("It is seven", { exact: true }).waitFor();
  // The one that ends hands the keyboard to the one shown in its place.
  await terminal.getByRole("button", { name: "New terminal" }).click();
  await terminal.getByRole("tab", { name: "Terminal 2", selected: true }).waitFor();
  await rows.getByText("It is seven", { exact: true }).waitFor({ state: "detached" });
  await rows.getByText(/[$#]/).first().waitFor();
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await rows.getByText("It is seven", { exact: true }).waitFor();
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  // A selection is the terminal's own, so the menu is still MoonVane's.
  const { x = 0, y = 0 } = (await rows.getByText("It is seven", { exact: true }).boundingBox()) ?? {};
  await page.mouse.dblclick(x + 4, y + 8);
  await page.mouse.click(x + 4, y + 8, { button: "right" });
  await page.getByRole("menuitem", { name: "Copy" }).click();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe("It");
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  await page.keyboard.press("Control+c");
  await terminal.getByRole("tab", { name: "Terminal" }).waitFor();
  // Opened from the palette, whose field has gone by the time it folds.
  await page.keyboard.press("Control+Shift+T");
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Jump to a card, a session, a command or a setting").fill("Open the terminal");
  await page.keyboard.press("Enter");
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  await page.keyboard.press("Control+Shift+T");
  await expect.poll(() => hasFocus(".kd-composer-box")).toBe(true);
  await page.keyboard.press("Control+Shift+T");
  await expect.poll(() => hasFocus(".kd-terminal")).toBe(true);
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await terminal.waitFor({ state: "detached" });
  await expect.poll(() => hasFocus(".kd-composer-box")).toBe(true);
});

it("ends its shells as MoonVane quits", async () => {
  const id = await page.evaluate(`moonvane.terminal.start("${session}", { cols: 80, rows: 24 })`);
  await page.evaluate(`moonvane.terminal.write("${id}", ${JSON.stringify(`echo $$ > ${home}/pid; sleep 61\r`)})`);
  await expect.poll(list, { timeout: 5_000 }).toMatchObject([{ doing: "sleep 61" }]);
  const pid = readFileSync(join(home, "pid"), "utf8").trim();
  await app.close();
  const state = () => spawnSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8" }).stdout.trim();
  await expect.poll(state, { timeout: 5_000 }).toMatch(/^(?:Z.*)?$/);
});
