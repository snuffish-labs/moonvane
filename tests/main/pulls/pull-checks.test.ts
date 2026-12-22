import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { pullChecks } from "../../../src/main/pulls/pull-checks.js";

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
  project: "shop",
  repository: "web",
  id: 48,
  title: "Rewrite the checkout",
  source: "checkout",
  target: "main",
  url: "https://dev.azure.com/acme/shop/_git/web/pullrequest/48",
  checks: {
    build: "failed",
    policies: { passed: 1, required: 2 },
    list: [
      { id: "7", name: "Build", about: "build", state: "failed", blocking: true },
      { id: "8", name: "Reviewers", about: "votes", state: "passed", blocking: true },
      { id: "9", name: "Build", about: "build", state: "running", blocking: false },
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

describe("the checks of a branch's pull requests", () => {
  it("come from the inbox, and say when a later sync failed", async () => {
    expect(await pullChecks(repo(AZURE), synced([pull], "offline"))).toEqual({
      pulls: [
        {
          id: 48,
          title: "Rewrite the checkout",
          url: pull.url,
          target: "main",
          build: "failed",
          passed: 1,
          required: 2,
          list: [
            { id: "7", name: "Build", about: "build", state: "failed", blocking: true },
            { id: "8", name: "Reviewers", about: "votes", state: "passed", blocking: true },
            { id: "9", name: "Build", about: "build", state: "running", blocking: false },
          ],
        },
      ],
      at,
      syncError: "offline",
    });
  });

  it("cover each target the branch has a pull request to, also one whose checks can't be read", async () => {
    const other = { ...pull, id: 49, target: "develop", checks: { error: "policies: 403" } };
    const { pulls } = await pullChecks(repo(AZURE), synced([other, pull]));
    expect(pulls).toMatchObject([
      { id: 49, target: "develop", error: "policies: 403" },
      { id: 48, target: "main", build: "failed" },
    ]);
  });

  it("are none on a branch without a pull request, unless its organization couldn't be read", async () => {
    const cwd = repo(AZURE, "main");
    const failure = (organization: string) => ({ organization, error: "503", partial: true });
    const inbox = synced([pull]);
    expect(await pullChecks(cwd, inbox)).toMatchObject({ pulls: [] });
    expect(await pullChecks(cwd, { ...inbox, failures: [failure("beta")] } as Inbox)).toMatchObject({ pulls: [] });
    await expect(pullChecks(cwd, { ...inbox, failures: [failure("Acme")] } as Inbox)).rejects.toThrow("503");
  });

  it("say why they can't be known", async () => {
    const cwd = repo(AZURE);
    const github = repo("https://github.com/acme/web.git");
    await expect(pullChecks(github, synced([pull]))).rejects.toThrow("isn't in Azure DevOps");
    await expect(pullChecks(cwd, { state: "signed-out" })).rejects.toThrow("Not signed in");
    await expect(pullChecks(cwd, { state: "syncing" })).rejects.toThrow("Waiting for the first sync");
    await expect(pullChecks(cwd, { state: "failed", error: "refused" })).rejects.toThrow("refused");
    const kept = (error: string | null) => ({ ...synced([pull], error), kept: true }) as Inbox;
    await expect(pullChecks(cwd, kept(null))).rejects.toThrow("Waiting for the first sync");
    await expect(pullChecks(cwd, kept("offline"))).rejects.toThrow("offline");
  });
});
