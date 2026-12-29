import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { smokeHome } from "./smoke-app.js";

/** A terminal in the built app: a real shell in a process of its own, which the window's page types in. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = join(home, "project");
let app: ElectronApplication;
let page: Page;
let session: string;

beforeAll(async () => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  mkdirSync(project);
  app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, SHELL: "/bin/bash" },
  });
  page = await app.firstWindow();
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
  await type(`read -p "Name? " n; echo "$n lives in $PWD"; sleep 60\r`);
  await expect.poll(() => page.evaluate("said")).toContain("Name? ");
  await type("shop\r");
  await expect.poll(() => page.evaluate("said")).toContain(`shop lives in ${project}`);
  await expect.poll(list).toMatchObject([{ id, doing: "sleep 60" }]);
  await page.evaluate("leave()");
  await page.evaluate(show);
  await expect.poll(() => page.evaluate("said")).toContain(`shop lives in ${project}`);
  await page.evaluate(`moonvane.terminal.end("${id}")`);
  await expect.poll(list).toEqual([]);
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
