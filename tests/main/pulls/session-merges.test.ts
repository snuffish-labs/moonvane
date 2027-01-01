import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PullEnd } from "@moonvane/pulls";
import { expect, it, vi } from "vitest";
import { SessionMerges } from "../../../src/main/pulls/session-merges.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const PULL = { organization: "acme", repositoryId: "r1", id: 48 };

/** One session on the branch `vat`, whose pull request the lists have while `open` says so. */
function started(over: Partial<SessionInfo> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "merges-"));
  const cwd = join(dir, "web");
  execFileSync("git", ["init", "-q", "-b", "vat", cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/web"]);
  const now = { open: null as typeof PULL | null, end: "completed" as PullEnd | "unsure" };
  const session = { id: "s1", link: "l1", cwd, ...over } as SessionInfo;
  const endOf = vi.fn(async () => now.end);
  const log = { error: vi.fn() };
  const launch = () => {
    const told: (string | null)[] = [];
    const merges = new SessionMerges({
      file: join(dir, "session-merges.json"),
      sessions: () => [session],
      branchOf: async () => "vat",
      pulls: {
        hostOf: () => "azure",
        listed: () => now.open && { key: now.open, draft: false, target: "main" },
        endOf,
      },
      onChange: (merged) => told.push(merged),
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
  expect(second.told.filter(Boolean)).toEqual(["l1"]);
  expect(second.merges.of("l1")).toEqual({ pull: PULL, target: "main", at: expect.any(Number) });
  expect(endOf).toHaveBeenCalledOnce();
  const third = launch();
  await third.merges.look("azure");
  // It was merged before this launch, so nothing is new.
  expect(third.told).toEqual([null]);
  expect(third.merges.of("l1")?.pull).toEqual(PULL);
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
  expect(told).toEqual(["l1", null]);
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
