import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { pullChecks } from "../src/pull-checks.js";

function repo(remote: string, branch = "checkout"): string {
  const cwd = mkdtempSync(join(tmpdir(), "pull-checks-"));
  execFileSync("git", ["init", "-q", "-b", branch, cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", remote]);
  return cwd;
}

const AZURE = "https://dev.azure.com/acme/shop/_git/web";
const at = "2026-12-21T22:00:00.000Z";

const pull = {
  organization: "acme",
  repository: "web",
  id: 48,
  title: "Rewrite the checkout",
  source: "checkout",
  url: "https://dev.azure.com/acme/shop/_git/web/pullrequest/48",
  checks: {
    build: "failed",
    policies: { passed: 1, required: 2 },
    list: [
      { name: "Build", state: "failed", blocking: true },
      { name: "Reviewers", state: "passed", blocking: true },
      { name: "Build", state: "running", blocking: false },
    ],
  },
} as unknown as InboxPull;

const synced = (pulls: InboxPull[], error: string | null = null): Inbox => ({
  state: "synced",
  at,
  pulls,
  failures: [],
  error,
});

describe("the checks of a branch's pull request", () => {
  it("come from the inbox, each with an id of its own, and say when a later sync failed", async () => {
    expect(await pullChecks(repo(AZURE), synced([pull], "offline"))).toEqual({
      pull: { id: 48, title: "Rewrite the checkout", url: pull.url },
      build: "failed",
      passed: 1,
      required: 2,
      list: [
        { id: "Build", name: "Build", state: "failed", blocking: true },
        { id: "Reviewers", name: "Reviewers", state: "passed", blocking: true },
        { id: "Build (2)", name: "Build", state: "running", blocking: false },
      ],
      at,
      syncError: "offline",
    });
  });

  it("have no pull request on a branch without one", async () => {
    expect(await pullChecks(repo(AZURE, "main"), synced([pull]))).toMatchObject({
      pull: null,
      build: "none",
      list: [],
    });
  });

  it("say why they can't be known", async () => {
    const cwd = repo(AZURE);
    const github = repo("https://github.com/acme/web.git");
    await expect(pullChecks(github, synced([pull]))).rejects.toThrow("isn't in Azure DevOps");
    await expect(pullChecks(cwd, { state: "signed-out" })).rejects.toThrow("Not signed in");
    await expect(pullChecks(cwd, { state: "syncing" })).rejects.toThrow("Waiting for the first sync");
    await expect(pullChecks(cwd, { state: "failed", error: "refused" })).rejects.toThrow("refused");
    const unread = { ...pull, checks: { error: "policies: 403" } };
    await expect(pullChecks(cwd, synced([unread]))).rejects.toThrow("policies: 403");
  });
});
