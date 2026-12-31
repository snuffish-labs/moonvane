import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trustFingerprint } from "@moonvane/core/folder-settings";
import { afterEach, beforeEach, expect, it } from "vitest";
import { trustAskOf, trustedIn } from "../../../src/main/schedule/trust.js";
import type { ScheduleAsk } from "../../../src/shared/schedule.js";

let root: string;
let folder: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "schedule-trust-")));
  folder = join(root, "shop-web");
  mkdirSync(folder);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const ask = () => ({
  ...{ message: "Read them", folder, folders: [], mode: "auto" as const, model: null, worktree: false },
  when: { days: [1], time: "08:00" },
});
const hooks = (command: string) => {
  mkdirSync(join(folder, ".claude"), { recursive: true });
  const settings = { hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } };
  writeFileSync(join(folder, ".claude", "settings.json"), JSON.stringify(settings));
};

it("asks about a folder's settings until you answered for them as they are now", () => {
  expect(trustAskOf(ask(), null, {})).toBeNull();
  hooks("npm test");
  const asks = trustAskOf(ask(), null, {});
  expect(asks).toEqual({ hooks: 1, mcpServers: 0, files: 1, unreadable: 0, fingerprint: trustFingerprint(folder) });
  const trusted = asks?.fingerprint ?? "";
  expect(trustAskOf({ ...ask(), trusted }, null, {})).toBeNull();
  expect(trustAskOf({ ...ask(), trusted: false }, null, {})).toBeNull();
  // Remembered on a trust card before.
  expect(trustAskOf(ask(), null, { [folder]: trusted })).toBeNull();
  hooks("rm -rf build");
  expect(trustAskOf({ ...ask(), trusted }, null, { [folder]: trusted })).toMatchObject({ hooks: 1 });
});

/** `folder` as a repository with all that is in it committed, and a new worktree of it. */
function worktreeOfIt(): string {
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd: folder });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "one");
  const worktree = join(root, "tree");
  git("worktree", "add", "-q", worktree);
  return worktree;
}
const mcp = (dir: string, command: string) =>
  writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { db: { command } } }));

it("goes by your yes in a new worktree while that loads nothing more", () => {
  hooks("npm test");
  const worktree = worktreeOfIt();
  // Not committed, so the worktree is without it.
  mcp(folder, "db");
  const schedule = { ...ask(), worktree: true, trusted: trustFingerprint(folder) };
  const goesBy = (at: string, its: ScheduleAsk) => trustedIn(at, its, trustAskOf(its, null, {}));
  expect(goesBy(folder, schedule)).toBe(schedule.trusted);
  expect(goesBy(worktree, schedule)).toBe(trustFingerprint(worktree));
  expect(goesBy(worktree, { ...schedule, trusted: false })).toBe(false);
  mcp(worktree, "another");
  expect(goesBy(worktree, schedule)).toBeNull();
  mcp(worktree, "db");
  expect(goesBy(worktree, schedule)).toBe(trustFingerprint(worktree));
  // The folder's own changed since the yes.
  hooks("rm -rf build");
  expect(goesBy(worktree, schedule)).toBeNull();
});

it("goes by your yes for a folder inside a repository, also one you remembered on a trust card", () => {
  const web = join(folder, "web");
  mkdirSync(web);
  mcp(folder, "db");
  writeFileSync(join(web, "CLAUDE.md"), "Use tabs.");
  const worktree = join(worktreeOfIt(), "web");
  const its = { ...ask(), folder: web, worktree: true };
  const trusted = trustFingerprint(web);
  expect(trustedIn(worktree, its, trustAskOf(its, null, {}))).toBeNull();
  expect(trustedIn(worktree, { ...its, trusted }, null)).toBe(trustFingerprint(worktree));
  expect(trustedIn(worktree, its, trustAskOf(its, null, { [web]: trusted }))).toBe(trustFingerprint(worktree));
});
