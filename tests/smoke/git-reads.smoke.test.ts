import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isMac, smokeHome } from "./smoke-app.js";

/**
 * How many `git` processes the main process starts for a session, in the built app with real git. Starting a process
 * blocks the main process for a few ms, and your message and Claude's words pass through it, so a count that grows is
 * a wait that grows. A count hardly depends on the computer, where a time does.
 */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = join(home, "shop-web");
const mod = isMac ? "Meta" : "Control";
let app: ElectronApplication;
let page: Page;

beforeAll(async () => {
  mkdirSync(join(project, "src"), { recursive: true });
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  writeFileSync(join(project, "src", "total.ts"), "export const total = 0;\n");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", project, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]);
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "First");
  // The stand-in of `npm run tasks`: it answers at once, so the count is MoonVane's own.
  const claude = join(home, "claude.mjs");
  const standIn = readFileSync(join(root, "scripts", "task-run-claude.mjs"), "utf8");
  writeFileSync(claude, `#!${process.execPath}\n${standIn}`, { mode: 0o755 });
  app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, MOONVANE_CLAUDE: claude },
  });
  page = await app.firstWindow();
  await page.locator("textarea.kd-composer-box:not([disabled])").first().waitFor();
  await app.evaluate(() => {
    const { ChildProcess } = process.getBuiltinModule("node:child_process");
    const counts = globalThis as { gitStarts?: number };
    counts.gitStarts = 0;
    // Every way to start a process ends in this method of Node's own, which its types leave out.
    const everyProcess = ChildProcess.prototype as unknown as { spawn(options: { file: string }): unknown };
    const start = everyProcess.spawn;
    everyProcess.spawn = function (options) {
      if (/(^|[\\/])git(\.exe)?$/.test(options.file)) counts.gitStarts = (counts.gitStarts ?? 0) + 1;
      return start.call(this, options);
    };
  });
}, 90_000);
// Not `close`, which would ask first while a session works.
afterAll(() => app?.evaluate(({ app }) => app.exit(0)).catch(() => undefined));

const started = () => app.evaluate(() => (globalThis as { gitStarts?: number }).gitStarts ?? 0);

/** The count once the reads that an event set off have ended: none started for a second. */
async function settled(): Promise<number> {
  let last = await started();
  for (let quiet = 0; quiet < 4; ) {
    await page.waitForTimeout(250);
    const now = await started();
    quiet = now === last ? quiet + 1 : 0;
    last = now;
  }
  return last;
}

async function write(words: string): Promise<void> {
  await page.keyboard.insertText(words);
  await page.keyboard.press("Enter");
  await page.locator(".kd-session-view", { hasText: `Answered: ${words}` }).waitFor();
}

// Today's counts are 20 to 23 and 6 to 12, and were 28 on a busy CI machine: readers share an answer only when they ask
// at the same moment. A reader that asks git by itself adds to them: before the readers shared, they were 41 and 20.
it("starts no more git processes for a new session and for a turn's end than it does today", async () => {
  const before = await settled();
  await page.keyboard.press(`${mod}+n`);
  await write("First task");
  const afterStart = await settled();
  await write("Second thing");
  const afterTurn = await settled();
  expect(afterStart - before).toBeLessThanOrEqual(34);
  expect(afterTurn - afterStart).toBeLessThanOrEqual(17);
}, 60_000);
