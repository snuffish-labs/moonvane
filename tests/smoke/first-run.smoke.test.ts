import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isMac, smokeHome } from "./smoke-app.js";

/** The built app on a new computer: no profile, no sign-in, no Claude Code (#2329). */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const claude = join(home, "claude");
const setup = join(profileDir, "setup.json");
let app: ElectronApplication;

const launch = () =>
  electron.launch({
    args: [root, "--no-sandbox"],
    cwd: root,
    env: { ...env, MOONVANE_CLAUDE: claude },
    timeout: 60_000,
  });

beforeAll(async () => {
  rmSync(join(home, ".claude"), { recursive: true });
  app = await launch();
}, 90_000);
afterAll(async () => {
  await app?.close();
});

it("welcomes a new user, finds Claude Code once it is there, and is gone for good after Skip setup", async () => {
  let page = await app.firstWindow();
  await page.getByRole("heading", { name: "Welcome to MoonVane" }).waitFor();
  expect(JSON.parse(readFileSync(setup, "utf8"))).toEqual({ done: false });
  // The window behind is out of reach, but not the buttons that close and minimise it, which Linux has in the page.
  expect(await page.locator("main:not([inert]), nav:not([inert]), .kd-titlebar-start:not([inert])").count()).toBe(0);
  if (!isMac) await page.getByRole("button", { name: "Minimize window" }).click({ trial: true });
  await page.keyboard.press("Enter");
  await page.getByText("MoonVane can't find Claude Code on this computer.").waitFor();
  writeFileSync(claude, "#!/bin/sh\n", { mode: 0o755 });
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByText(claude).waitFor();
  await page.getByLabel("2. Paste it here").waitFor();
  await page.getByRole("button", { name: "Skip setup" }).click();
  await page.getByRole("heading", { name: "What should Claude work on?" }).waitFor();
  await expect.poll(() => JSON.parse(readFileSync(setup, "utf8"))).toEqual({ done: true });

  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await page.getByRole("heading", { name: "What should Claude work on?" }).waitFor();
  expect(await page.getByRole("dialog", { name: "Set up MoonVane" }).count()).toBe(0);
}, 120_000);
