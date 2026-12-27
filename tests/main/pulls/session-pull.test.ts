import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AzureDevOps } from "@moonvane/azure-devops";
import type { Inbox } from "@moonvane/azure-devops/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openSessionPull, sessionPull } from "../../../src/main/pulls/session-pull.js";

const dirs: string[] = [];

function git(cwd: string, ...args: string[]) {
  execFileSync("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
    stdio: "pipe",
  });
}

function makeRepo() {
  const base = mkdtempSync(join(tmpdir(), "mv-session-pull-"));
  dirs.push(base);
  const remote = join(base, "remote.git");
  const local = join(base, "local");
  execFileSync("git", ["init", "--bare", "--initial-branch=main", remote], { stdio: "pipe" });
  execFileSync("git", ["clone", remote, local], { stdio: "pipe" });
  writeFileSync(join(local, "README.md"), "hello\n");
  git(local, "add", "README.md");
  git(local, "commit", "-m", "Initial commit");
  git(local, "push", "-u", "origin", "main");
  return { remote, local };
}

const SYNCED: Inbox = {
  state: "synced",
  at: "2026-12-26T10:00:00Z",
  pulls: [],
  failures: [],
  error: null,
};

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** What the strip says while the inbox is `inbox` and Azure DevOps last had `last` from the branch. */
const said = (cwd: string, inbox: Inbox, last: Awaited<ReturnType<AzureDevOps["pullFrom"]>> = null) =>
  sessionPull({ state: () => inbox, pullFrom: async () => last }, cwd);

describe("sessionPull and openSessionPull", () => {
  it("says what the branch has: nothing, your open pull request, or that it is pushed without one", async () => {
    const { local } = makeRepo();
    git(local, "remote", "set-url", "origin", "https://dev.azure.com/shop/Payments/_git/billing");
    // On main itself: ineligible.
    expect(await said(local, SYNCED)).toBeNull();

    // Unpushed feature branch: ineligible.
    git(local, "checkout", "-b", "fix/rounding");
    writeFileSync(join(local, "fix.ts"), "export const x = 1;\n");
    git(local, "add", "fix.ts");
    git(local, "commit", "-m", "Fix rounding on refunds");
    expect(await said(local, SYNCED)).toBeNull();

    // Simulate pushed remote-tracking ref on origin.
    git(local, "update-ref", "refs/remotes/origin/fix/rounding", "HEAD");
    // Signed out: ineligible.
    expect(await said(local, { state: "signed-out" })).toBeNull();

    const withPr = {
      ...SYNCED,
      pulls: [
        {
          organization: "shop",
          project: "Payments",
          projectId: "p1",
          repository: "billing",
          repositoryId: "r1",
          id: 42,
          title: "Fix rounding",
          author: { id: "u1", name: "You" },
          source: "fix/rounding",
          target: "main",
          head: "abc123",
          draft: true,
          created: "2026-12-26T09:00:00Z",
          url: "https://dev.azure.com/shop/Payments/_git/billing/pullrequest/42",
          group: "yours" as const,
          firstRead: null,
          toWorkThrough: null,
          reviewers: [],
          checks: { build: "none" as const, policies: { passed: 0, required: 0 }, list: [] },
          stats: { files: 1, added: 1, removed: 0 },
          comments: { open: 0, yours: { answered: 0, all: 0 } },
          tags: [],
          conflicts: false,
          about: { description: "", workItems: [], titlesError: null },
          me: "u1",
          askedAs: "u1",
        },
      ],
    };
    expect(await said(local, withPr)).toEqual({ open: { organization: "shop", repositoryId: "r1", id: 42 } });
    // A teammate's from the same branch isn't yours to follow, and leaves none to open.
    const theirs = { ...withPr, pulls: withPr.pulls.map((p) => ({ ...p, group: "waiting" as const })) };
    expect(await said(local, theirs)).toBeNull();

    // Pushed non-default Azure DevOps branch with no PR: eligible with pre-filled commit subject.
    expect(await said(local, SYNCED)).toEqual({
      target: {
        organization: "shop",
        project: "payments",
        repository: "billing",
        source: "fix/rounding",
        target: "main",
        commits: 1,
        title: "Fix rounding on refunds",
        description: "",
      },
    });

    // Its commits are all in main: nothing to open one for.
    git(local, "update-ref", "refs/remotes/origin/main", "HEAD");
    expect(await said(local, SYNCED)).toBeNull();
  });

  it("doesn't offer Open PR again for commits whose pull request was merged or closed, until you push more", async () => {
    const { local } = makeRepo();
    git(local, "remote", "set-url", "origin", "https://dev.azure.com/shop/Payments/_git/billing");
    git(local, "checkout", "-b", "fix/rounding");
    git(local, "commit", "--allow-empty", "-m", "Fix rounding");
    git(local, "update-ref", "refs/remotes/origin/fix/rounding", "HEAD");
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: local, encoding: "utf8" }).trim();
    // Squash-merged, so main lacks the branch's own commit.
    const merged = { id: 42, draft: false, head, ended: { how: "merged" as const, at: 1, into: "main" } };
    expect(await said(local, SYNCED, merged)).toBeNull();
    expect(await said(local, SYNCED, { ...merged, ended: { ...merged.ended, how: "closed" } })).toBeNull();
    // Opened since the last sync.
    expect(await said(local, SYNCED, { id: 43, draft: true, head: "older" })).toBeNull();

    // A commit made on the server went in too, which this folder never fetched.
    expect(await said(local, SYNCED, { ...merged, head: "a".repeat(40) })).toBeNull();

    git(local, "commit", "--allow-empty", "-m", "Round the tax too");
    git(local, "update-ref", "refs/remotes/origin/fix/rounding", "HEAD");
    expect(await said(local, SYNCED, merged)).toMatchObject({ target: { source: "fix/rounding" } });
  });

  it("opens a draft PR through devOps.openDraft and refuses without double-sending when one already exists", async () => {
    const { local } = makeRepo();
    git(local, "remote", "set-url", "origin", "https://dev.azure.com/shop/Payments/_git/billing");
    git(local, "checkout", "-b", "fix/rounding");
    writeFileSync(join(local, "fix.ts"), "export const x = 2;\n");
    git(local, "add", "fix.ts");
    git(local, "commit", "-m", "Fix rounding");
    git(local, "update-ref", "refs/remotes/origin/fix/rounding", "HEAD");

    const openDraft = vi.fn().mockResolvedValueOnce({
      pull: { organization: "shop", repositoryId: "r1", id: 99 },
      already: false,
    });
    const readPullsNow = vi.fn().mockResolvedValue(undefined);
    const devOps = { state: () => SYNCED, openDraft, readPullsNow };

    const opened = await openSessionPull(devOps, local, {
      title: "Fix rounding on refunds",
      description: "Handles half-up rounding.",
    });
    expect(opened).toEqual({ organization: "shop", repositoryId: "r1", id: 99 });
    expect(openDraft).toHaveBeenCalledWith({
      organization: "shop",
      project: "payments",
      repository: "billing",
      source: "fix/rounding",
      target: "main",
      title: "Fix rounding on refunds",
      description: "Handles half-up rounding.",
    });
    expect(readPullsNow).toHaveBeenCalledTimes(1);

    openDraft.mockResolvedValueOnce({
      pull: { organization: "shop", repositoryId: "r1", id: 99 },
      already: true,
    });
    await expect(openSessionPull(devOps, local, { title: "Fix rounding", description: "" })).rejects.toThrow(
      /pull request !99 on Azure DevOps already/i,
    );
  });
});
