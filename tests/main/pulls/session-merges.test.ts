import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PullEnd } from "@moonvane/pulls";
import { describe, expect, it, vi } from "vitest";
import { SessionMerges } from "../../../src/main/pulls/session-merges.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const PULL = { organization: "acme", repositoryId: "r1", id: 48 };

/** One session on the branch `vat`, whose pull request the lists have while `open` says so. */
function started(over: Partial<SessionInfo> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "merges-"));
  const cwd = join(dir, "web");
  execFileSync("git", ["init", "-q", "-b", "vat", cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/web"]);
  const now = {
    open: null as typeof PULL | null,
    target: "main",
    branch: "vat",
    end: "completed" as PullEnd | "unsure",
    head: null as string | null,
  };
  const session = { id: "s1", link: "l1", cwd, ...over } as SessionInfo;
  const endOf = vi.fn(async () => (now.end === "unsure" ? ("unsure" as const) : { end: now.end, head: now.head }));
  const log = { error: vi.fn() };
  const launch = () => {
    const told: (boolean | undefined)[] = [];
    const merges: SessionMerges = new SessionMerges({
      file: join(dir, "session-merges.json"),
      sessions: () => [session],
      branchOf: async () => now.branch,
      pulls: {
        hostOf: () => "azure",
        listed: () => now.open && { key: now.open, draft: false, target: now.target },
        endOf,
      },
      onChange: () => told.push(merges.of("l1")?.marks),
      log,
    });
    return { merges, told };
  };
  return { cwd, now, endOf, log, launch };
}

it("tells that a session's pull request was merged once it left the list, also after a restart and without its folder", async () => {
  const { cwd, now, endOf, launch } = started();
  const first = launch();
  await first.merges.look("azure");
  now.open = PULL;
  await first.merges.look("azure");
  expect(first.told).toEqual([]);
  now.open = null;
  rmSync(cwd, { recursive: true });
  const second = launch();
  await second.merges.look("github");
  expect(endOf).not.toHaveBeenCalled();
  await second.merges.look("azure");
  await second.merges.look("azure");
  expect(second.told).toEqual([undefined, true]);
  expect(second.merges.of("l1")).toEqual({ pull: PULL, target: "main", at: expect.any(Number), marks: true });
  expect(endOf).toHaveBeenCalledOnce();
  const third = launch();
  await third.merges.look("azure");
  // It still marks the session done after a restart, and only until it did.
  expect(third.merges.of("l1")).toMatchObject({ pull: PULL, marks: true });
  third.merges.counted("l1");
  await third.merges.look("azure");
  const fourth = launch();
  await fourth.merges.look("azure");
  expect(fourth.merges.of("l1")).toEqual({ pull: PULL, target: "main", at: expect.any(Number) });
});

it("asks again when the host can't say, and says nothing of one that was closed", async () => {
  const { now, endOf, launch } = started();
  const { merges, told } = launch();
  now.open = PULL;
  await merges.look("azure");
  now.open = null;
  now.end = "unsure";
  await merges.look("azure");
  now.end = "abandoned";
  await merges.look("azure");
  await merges.look("azure");
  expect(told).toEqual([]);
  expect(merges.of("l1")).toBeUndefined();
  expect(endOf).toHaveBeenCalledTimes(2);
});

it("takes it back once the branch has a new pull request", async () => {
  const { now, launch } = started();
  const { merges, told } = launch();
  now.open = PULL;
  await merges.look("azure");
  now.open = null;
  await merges.look("azure");
  now.open = { ...PULL, id: 49 };
  await merges.look("azure");
  expect(told).toEqual([true, undefined]);
  expect(merges.of("l1")).toBeUndefined();
});

it("leaves the session of a pull request you review alone", async () => {
  const { now, endOf, launch } = started({ pull: { ...PULL, repository: "web", source: "vat", title: "VAT" } });
  const { merges } = launch();
  now.open = PULL;
  await merges.look("azure");
  now.open = null;
  await merges.look("azure");
  expect(endOf).not.toHaveBeenCalled();
});

it("says nothing of a pull request from the main branch, which every session there is on", async () => {
  const { cwd, now, endOf, launch } = started();
  execFileSync("git", ["-C", cwd, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/vat"]);
  const { merges } = launch();
  now.open = PULL;
  await merges.look("azure");
  now.open = null;
  await merges.look("azure");
  expect(endOf).not.toHaveBeenCalled();
});

it("says the branch it was merged into, also when that changed while it was open", async () => {
  const { now, launch } = started();
  const { merges } = launch();
  now.open = PULL;
  now.target = "vat-base";
  await merges.look("azure");
  now.target = "main";
  await merges.look("azure");
  now.open = null;
  await merges.look("azure");
  expect(merges.of("l1")?.target).toBe("main");
});

describe("once the session goes on with other work", () => {
  /** The session, whose pull request was merged, unless `open`. */
  async function merged(open = false) {
    const all = started();
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", all.cwd, "-c", "user.name=a", "-c", "user.email=a@example.com", ...args]);
    git("commit", "-q", "--allow-empty", "-m", "VAT");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    const { merges } = all.launch();
    all.now.open = PULL;
    await merges.look("azure");
    all.now.open = null;
    if (!open) await merges.look("azure");
    return { ...all, git, merges };
  }

  it("keeps the merge while it is on that branch or back on the main one", async () => {
    const { now, merges } = await merged();
    await merges.turnEnded("s1");
    now.branch = "main";
    await merges.turnEnded("s1");
    expect(merges.of("l1")?.pull).toEqual(PULL);
  });

  it("forgets it after a new commit, and on another branch", async () => {
    const one = await merged();
    one.git("commit", "-q", "--allow-empty", "-m", "More");
    await one.merges.turnEnded("s1");
    expect(one.merges.of("l1")).toBeUndefined();
    const two = await merged();
    two.now.branch = "refunds";
    await two.merges.turnEnded("s1");
    expect(two.merges.of("l1")).toBeUndefined();
  });

  it("doesn't ask how one ended that it left open behind it", async () => {
    const { now, endOf, merges } = await merged(true);
    now.branch = "refunds";
    await merges.look("azure");
    expect(endOf).not.toHaveBeenCalled();
  });

  it("doesn't mark the session merged when a commit was made between the merge and the first look", async () => {
    const one = await merged(true);
    one.now.head = one.git("rev-parse", "HEAD").toString().trim();
    one.git("commit", "-q", "--allow-empty", "-m", "After merge");
    await one.merges.look("azure");
    expect(one.merges.of("l1")).toBeUndefined();
    // Forgotten once it went on, so later syncs don't ask the host again.
    await one.merges.look("azure");
    expect(one.endOf).toHaveBeenCalledOnce();
  });

  it("forgets it after a new commit even when origin/<target> is gone", async () => {
    const one = await merged();
    one.git("update-ref", "-d", "refs/remotes/origin/main");
    await one.merges.turnEnded("s1");
    expect(one.merges.of("l1")?.pull).toEqual(PULL);
    one.git("commit", "-q", "--allow-empty", "-m", "More");
    await one.merges.turnEnded("s1");
    expect(one.merges.of("l1")).toBeUndefined();
  });
});
