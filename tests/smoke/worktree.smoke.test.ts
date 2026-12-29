import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { smokeHome } from "./smoke-app.js";

/** Starts sessions in worktrees of their own from home, in the built app and with real git (decision 1601). */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const shop = join(home, "shop-web");
let app: ElectronApplication;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
const total = (folder: string) => readFileSync(join(folder, "total.ts"), "utf8");

beforeAll(async () => {
  mkdirSync(shop);
  // Not a new user, so no guided start covers the window.
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "setup.json"), JSON.stringify({ done: true }));
  git(shop, "init", "-q", "-b", "main");
  writeFileSync(join(shop, "total.ts"), "export const total = 0;\n");
  // Project settings, so each session waits at its trust card and needs no Claude Code.
  writeFileSync(join(shop, "CLAUDE.md"), "# Shop\n");
  writeFileSync(join(shop, ".gitignore"), ".env\n");
  writeFileSync(join(shop, ".worktreeinclude"), ".env\n");
  git(shop, "add", ".");
  git(shop, "commit", "-q", "-m", "First");
  // Somewhere to push to, as Archive keeps a worktree with commits that are nowhere else.
  const origin = join(home, "origin.git");
  git(home, "init", "-q", "--bare", origin);
  git(shop, "remote", "add", "origin", origin);
  git(shop, "push", "-q", "-u", "origin", "main");
  writeFileSync(join(shop, ".env"), "KEY=1\n");
  app = await electron.launch({ args: [root, "--no-sandbox", "--dir", shop], cwd: root, env, timeout: 60_000 });
}, 90_000);

afterAll(async () => {
  await app?.close();
});

type Listed = { id: string; cwd: string; worktreeOf?: { checkout: string; folder: string } };

describe("two sessions in one repository, each in a worktree of its own", () => {
  it("change the same file without seeing each other's change, and Archive loses none of it", async () => {
    const page = await app.firstWindow();
    const list = () =>
      page.evaluate("new Promise((r) => { const off = moonvane.sessions((l) => { off(); r(l); }); })") as Promise<
        Listed[]
      >;
    const start = async (message: string) => {
      const before = new Set((await list()).map((s) => s.id));
      await page.getByRole("button", { name: /^New session/ }).click();
      const home = page.getByRole("region", { name: "New session" });
      await home.getByRole("heading", { name: "What’s next in shop-web?" }).waitFor();
      await home.getByRole("textbox", { name: "Message Claude" }).fill(message);
      await page.keyboard.press("ControlOrMeta+t");
      await home.getByText("Copied to it, as .worktreeinclude asks: .env.").waitFor();
      await home.getByRole("button", { name: /^Send/ }).click();
      await home.waitFor({ state: "detached" });
      const added = (await list()).find((s) => !before.has(s.id));
      if (!added) throw new Error("No session started");
      return added;
    };
    const first = await start("Round the total");
    const second = await start("Add the shipping");
    const branches = () => git(shop, "branch", "--format=%(refname:short)").split("\n");
    expect(branches()).toEqual(["add-the-shipping", "main", "round-the-total"]);
    for (const { cwd, worktreeOf } of [first, second]) {
      expect(cwd.startsWith(join(profileDir, "worktrees", "shop-web-"))).toBe(true);
      expect(worktreeOf).toEqual({ checkout: shop, folder: shop });
      expect(readFileSync(join(cwd, ".env"), "utf8")).toBe("KEY=1\n");
    }
    await page.getByRole("button", { name: /shop-web @ round-the-total/ }).waitFor();

    // What Claude would write in each session's folder.
    writeFileSync(join(first.cwd, "total.ts"), "export const total = 1;\n");
    writeFileSync(join(second.cwd, "total.ts"), "export const total = 2;\n");
    expect([shop, first.cwd, second.cwd].map(total)).toEqual([0, 1, 2].map((n) => `export const total = ${n};\n`));
    expect(git(shop, "status", "--porcelain")).toBe("");

    const archive = (id: string) => page.evaluate(`moonvane.archive(${JSON.stringify(id)})`);
    git(first.cwd, "commit", "-q", "-am", "Round the total");
    expect(await archive(first.id)).toEqual({ stays: "1 commit not pushed" });
    expect(await archive(second.id)).toEqual({ stays: "1 file not committed" });
    expect([first.cwd, second.cwd].map(total)).toEqual([1, 2].map((n) => `export const total = ${n};\n`));

    const third = await start("Drop the shipping");
    expect(await archive(third.id)).toEqual({ branch: "drop-the-shipping" });
    expect(existsSync(third.cwd)).toBe(false);
    expect(branches()).toEqual(["add-the-shipping", "drop-the-shipping", "main", "round-the-total"]);
  }, 90_000);
});
