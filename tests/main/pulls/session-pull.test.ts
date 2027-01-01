import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AzureDevOps } from "@moonvane/azure-devops";
import type { Inbox } from "@moonvane/azure-devops/protocol";
import { type GitHub, NoDrafts } from "@moonvane/github";
import type { GitHubState } from "@moonvane/github/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { landingPulls } from "../../../src/main/coordinator/landing-pulls.js";
import { openSessionPull, sessionPull } from "../../../src/main/pulls/session-pull.js";

// A test here runs git up to some sixty times, which passes vitest's own five seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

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

type Azure = Parameters<typeof landingPulls>[0];
type OnGitHub = Parameters<typeof landingPulls>[1];

/** The pull requests of both hosts, while Azure DevOps has `inbox` and GitHub is `gitHub`; `asked` answers what is asked of them now. */
function hosts(
  inbox: Inbox,
  {
    gitHub = { state: "off" },
    tracked = [],
    ...asked
  }: {
    gitHub?: GitHubState;
    tracked?: string[];
    azureLast?: Awaited<ReturnType<AzureDevOps["pullFrom"]>>;
    gitHubLast?: Awaited<ReturnType<GitHub["pullFrom"]>>;
    openDraft?: ReturnType<typeof vi.fn<AzureDevOps["openDraft"]>>;
  } = {},
) {
  const { openDraft = vi.fn<AzureDevOps["openDraft"]>(), azureLast = null, gitHubLast = null } = asked;
  const both = { openDraft, isOver: async () => false };
  const devOps: ReturnType<Azure> = {
    ...{ ...both, state: () => inbox, reaches: () => inbox.state !== "signed-out", endedOf: async () => null },
    pullFrom: async () => azureLast,
  };
  const onGitHub: ReturnType<OnGitHub> = {
    ...{ ...both, state: () => gitHub, endedOf: async () => null, pullFrom: async () => gitHubLast },
  };
  return landingPulls(
    () => devOps,
    () => onGitHub,
    () => tracked,
  );
}

/** What the strip says while the inbox is `inbox` and Azure DevOps last had `last` from the branch. */
const said = (cwd: string, inbox: Inbox, azureLast: Awaited<ReturnType<AzureDevOps["pullFrom"]>> = null) =>
  sessionPull(hosts(inbox, { azureLast }), cwd);

/** A checkout on a branch with one commit that is on `origin`, which is at `address`. */
function pushedBranch(address: string) {
  const { local } = makeRepo();
  git(local, "remote", "set-url", "origin", address);
  git(local, "checkout", "-b", "fix/rounding");
  git(local, "commit", "--allow-empty", "-m", "Fix rounding");
  git(local, "update-ref", "refs/remotes/origin/fix/rounding", "HEAD");
  return local;
}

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
    expect(await said(local, withPr)).toEqual({
      open: { key: { organization: "shop", repositoryId: "r1", id: 42 }, draft: true },
    });
    // A teammate's from the same branch isn't yours to follow, and leaves none to open.
    const theirs = { ...withPr, pulls: withPr.pulls.map((p) => ({ ...p, group: "waiting" as const })) };
    expect(await said(local, theirs, { id: 42, draft: false, head: "abc123" })).toBeNull();

    // Pushed non-default Azure DevOps branch with no PR: eligible with pre-filled commit subject.
    expect(await said(local, SYNCED)).toEqual({
      target: {
        host: "azure",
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

    const openDraft = vi.fn<AzureDevOps["openDraft"]>().mockResolvedValueOnce({
      pull: { organization: "shop", repositoryId: "r1", id: 99 },
      already: false,
    });
    const pulls = hosts(SYNCED, { openDraft });

    const opened = await openSessionPull(pulls, local, {
      title: "Fix rounding on refunds",
      description: "Handles half-up rounding.",
    });
    expect(opened).toEqual({ pull: { organization: "shop", repositoryId: "r1", id: 99 } });
    expect(openDraft).toHaveBeenCalledWith({
      organization: "shop",
      project: "payments",
      repository: "billing",
      source: "fix/rounding",
      target: "main",
      title: "Fix rounding on refunds",
      description: "Handles half-up rounding.",
    });

    openDraft.mockResolvedValueOnce({
      pull: { organization: "shop", repositoryId: "r1", id: 99 },
      already: true,
    });
    await expect(openSessionPull(pulls, local, { title: "Fix rounding", description: "" })).rejects.toThrow(
      /pull request !99 in Azure DevOps already/i,
    );
  });

  it("says the same of a branch on GitHub, tracked or not, once you use GitHub", async () => {
    const local = pushedBranch("git@github.com:Harbor/web.git");
    const on: GitHubState = { state: "on", read: null, error: null };
    const signedOut: Inbox = { state: "signed-out" };
    expect(await sessionPull(hosts(signedOut), local)).toBeNull();

    const target = {
      ...{ host: "github", repository: "harbor/web", source: "fix/rounding", target: "main", commits: 1 },
      ...{ title: "Fix rounding", description: "" },
    };
    const tracked = ["Harbor/web"];
    expect(await sessionPull(hosts(signedOut, { gitHub: on, tracked }), local)).toEqual({ target });
    expect(await sessionPull(hosts(signedOut, { gitHub: on }), local)).toEqual({
      target: { ...target, untracked: "harbor/web" },
    });

    // The list never brings one of a repository you don't track, so what GitHub says now is shown.
    const key = { organization: "harbor", repositoryId: "501", id: 518 };
    const gitHubLast = { key, repository: "Harbor/web", draft: true, head: "a".repeat(40), ended: false };
    expect(await sessionPull(hosts(signedOut, { gitHub: on, gitHubLast }), local)).toEqual({
      open: { key, draft: true, untracked: "harbor/web" },
    });
    expect(await sessionPull(hosts(signedOut, { gitHub: on, gitHubLast, tracked }), local)).toBeNull();
    const ended = { ...gitHubLast, ended: true };
    expect(await sessionPull(hosts(signedOut, { gitHub: on, gitHubLast: ended }), local)).toBeNull();
  });

  it("follows where the branch was pushed: another address than it is fetched from, and a fork's pull request", async () => {
    const local = pushedBranch("https://github.com/harbor/web.git");
    git(local, "remote", "set-url", "--push", "origin", "https://github.com/ada/web.git");
    const on: GitHubState = { state: "on", read: null, error: null };
    const signedOut: Inbox = { state: "signed-out" };
    expect(await sessionPull(hosts(signedOut, { gitHub: on }), local)).toMatchObject({
      target: { repository: "ada/web" },
    });
    const key = { organization: "harbor", repositoryId: "501", id: 518 };
    const gitHubLast = { key, repository: "harbor/web", draft: false, head: "a".repeat(40), ended: false };
    // Its number leads to where it is, not to the fork.
    expect(await sessionPull(hosts(signedOut, { gitHub: on, gitHubLast }), local)).toEqual({
      open: { key, draft: false, untracked: "harbor/web" },
    });
    const tracked = ["harbor/web"];
    expect(await sessionPull(hosts(signedOut, { gitHub: on, gitHubLast, tracked }), local)).toEqual({
      open: { key, draft: false },
    });
  });

  it("opens a draft on GitHub, and one ready for review only when asked after no draft was allowed", async () => {
    const local = pushedBranch("https://github.com/harbor/web.git");
    const openDraft = vi
      .fn<AzureDevOps["openDraft"]>()
      .mockRejectedValueOnce(new NoDrafts("harbor/web doesn't allow draft pull requests."));
    const pulls = hosts({ state: "signed-out" }, { gitHub: { state: "on", read: null, error: null }, openDraft });
    const text = { title: "Fix rounding", description: "" };
    expect(await openSessionPull(pulls, local, text)).toEqual({
      noDrafts: "harbor/web doesn't allow draft pull requests.",
    });
    const ask = { organization: "harbor", repository: "web", source: "fix/rounding", target: "main", ...text };
    expect(openDraft).toHaveBeenLastCalledWith(ask);
    const pull = { organization: "harbor", repositoryId: "501", id: 518 };
    openDraft.mockResolvedValue({ pull, already: false });
    expect(await openSessionPull(pulls, local, { ...text, ready: true })).toEqual({ pull });
    expect(openDraft).toHaveBeenLastCalledWith({ ...ask, ready: true });

    openDraft.mockResolvedValue({ pull, already: true });
    await expect(openSessionPull(pulls, local, text)).rejects.toThrow("#518 on GitHub already, so nothing was sent");
    openDraft.mockClear();
    // It may go into another branch than the default one, which GitHub would take a second one beside.
    const gitHubLast = { key: pull, repository: "harbor/web", draft: true, head: "a".repeat(40), ended: false };
    const open = hosts(
      { state: "signed-out" },
      { gitHub: { state: "on", read: null, error: null }, openDraft, gitHubLast },
    );
    await expect(openSessionPull(open, local, text)).rejects.toThrow("has an open pull request on GitHub already");
    await expect(openSessionPull(pulls, local, { ...text, title: "t".repeat(257) })).rejects.toThrow("256 characters");
    expect(openDraft).not.toHaveBeenCalled();
  });
});
