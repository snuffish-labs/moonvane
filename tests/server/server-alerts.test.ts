// ServerAlertWatcher persistence across restarts and real ended-worktree measurement.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { endedWorktreesIn, ServerAlertWatcher } from "../../src/server/server-alerts.js";

const dirs: string[] = [];
const watchers: ServerAlertWatcher[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "moonvane-alerts-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(watchers.splice(0).map((w) => w.flush()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("measures only ended sessions' worktrees and leaves active ones out", async () => {
  const state = tempDir();
  const root = join(state, "sessions", "worktrees");
  const active = join(root, "active-session");
  const ended = join(root, "ended-session");
  mkdirSync(active, { recursive: true });
  mkdirSync(ended, { recursive: true });
  writeFileSync(join(active, "big.bin"), Buffer.alloc(64 * 1024));
  writeFileSync(join(ended, "old.bin"), Buffer.alloc(16 * 1024));

  const both = await endedWorktreesIn(state, []);
  const onlyEnded = await endedWorktreesIn(state, [active]);
  const none = await endedWorktreesIn(state, [active, ended]);
  expect(onlyEnded).toBeGreaterThan(0);
  expect(onlyEnded).toBeLessThan(both);
  expect(none).toBe(0);
});

it("keeps dismissed restarts and disk notices across a reload, and resets when put right", async () => {
  const state = tempDir();
  const file = join(state, "phone-alerts.json");
  let restarts = 1;
  let disk = { free: 3e9, total: 80e9 };
  const make = () => {
    const watcher = new ServerAlertWatcher(
      file,
      {
        disk: () => disk,
        endedWorktrees: async () => 0,
        providers: async () => ({ claude: { state: "in", as: null }, antigravity: { state: "missing" } }),
        restarts: async () => restarts,
      },
      () => undefined,
    );
    watchers.push(watcher);
    return watcher;
  };

  const first = make();
  const { opened } = await first.check("north", []);
  expect(opened.map((n) => n.id)).toEqual(["server-disk", "server-restart"]);
  expect(first.dismiss("server-restart")).toBeNull();
  expect(first.dismiss("server-disk")).toBeNull();
  await first.flush();

  const second = make();
  await second.load();
  const again = await second.check("north", []);
  expect(again.opened).toEqual([]);
  expect(second.notices("north")).toEqual([]);

  // A new restart wakes it up again.
  restarts = 2;
  const third = await second.check("north", []);
  expect(third.opened.map((n) => n.id)).toEqual(["server-restart"]);
  expect(second.notices("north")[0]?.meta).toBe("restarted 2×");

  // Clean restart (0) and plenty of disk clear everything.
  restarts = 0;
  disk = { free: 40e9, total: 80e9 };
  await second.check("north", []);
  expect(second.notices("north")).toEqual([]);
});

it("alerts per provider only after it was seen signed in, names waiting sessions and healthy peers, and migrates legacy files", async () => {
  const state = tempDir();
  const file = join(state, "phone-alerts.json");
  let claude: { state: "in"; as: string | null } | { state: "out" } = { state: "in", as: "the max plan" };
  let antigravity: { state: "in"; as: string | null } | { state: "out" } = { state: "out" };
  const make = () => {
    const watcher = new ServerAlertWatcher(
      file,
      {
        disk: () => ({ free: 40e9, total: 80e9 }),
        endedWorktrees: async () => 0,
        providers: async () => ({ claude, antigravity }),
        restarts: async () => 0,
      },
      () => undefined,
    );
    watchers.push(watcher);
    return watcher;
  };

  // Antigravity is signed out, but was never signed in on this server: stays quiet.
  const first = make();
  expect((await first.check("north", [])).opened).toEqual([]);
  expect(first.notices("north")).toEqual([]);

  // Sign Antigravity in, then drop Claude while Antigravity stays signed in.
  antigravity = { state: "in", as: "sam@gmail.com" };
  await first.check("north", []);
  claude = { state: "out" };
  const dropped = await first.check("north", [], { claude: 2, antigravity: 1 });
  expect(dropped.opened).toHaveLength(1);
  expect(dropped.opened[0]).toMatchObject({
    id: "server-provider-claude",
    title: "Claude is signed out",
    meta: "2 Claude sessions waiting",
    lines: [
      "Your Claude sessions wait until Claude is signed in again. Antigravity sessions on north keep running.",
      "Sign in from MoonVane, under Settings › Your server. This goes away by itself once it is signed in.",
    ],
  });

  // Drop Antigravity too: independent alert opens, and Claude's line drops the healthy-peer note.
  antigravity = { state: "out" };
  const both = await first.check("north", [], { claude: 2, antigravity: 1 });
  expect(both.opened.map((n) => n.id)).toEqual(["server-provider-antigravity"]);
  expect(first.notices("north").map((n) => n.id)).toEqual(["server-provider-claude", "server-provider-antigravity"]);
  expect(first.notices("north")[0]?.lines[0]).toBe("Your Claude sessions wait until Claude is signed in again.");

  // Dismissing Claude leaves Antigravity active, and survives reload.
  expect(first.dismiss("server-provider-claude")).toBeNull();
  await first.flush();
  const reloaded = make();
  await reloaded.load();
  await reloaded.check("north", [], { claude: 2, antigravity: 1 });
  expect(reloaded.notices("north").map((n) => n.id)).toEqual(["server-provider-antigravity"]);

  // Legacy phone-alerts.json with top-level `claude` migrates cleanly.
  const legacyFile = join(state, "legacy-alerts.json");
  writeFileSync(legacyFile, JSON.stringify({ claude: { since: 1000, notified: true } }));
  const legacy = new ServerAlertWatcher(
    legacyFile,
    {
      disk: () => ({ free: 40e9, total: 80e9 }),
      endedWorktrees: async () => 0,
      providers: async () => ({ claude: { state: "out" }, antigravity: { state: "missing" } }),
      restarts: async () => 0,
    },
    () => undefined,
  );
  watchers.push(legacy);
  await legacy.load();
  expect(legacy.notices("north").map((n) => n.id)).toEqual(["server-provider-claude"]);
});
