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
        claude: async () => ({ state: "in", as: null }),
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
