import { byBot, type Inbox, type InboxPull } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { describe, expect, it } from "vitest";
import { newsOf, standingHeading, standingOf } from "../../../src/renderer/pulls/detail.js";
import { bothInboxes } from "../../../src/renderer/pulls/host.js";
import { byNext, type NextPull } from "../../../src/renderer/pulls/next.js";
import { azurePulls, gitHubRead } from "../../visual/github-data.js";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const at = "2026-12-16T11:59:00.000Z";
const azure = { state: "synced", at, pulls: azurePulls(NOW), failures: [], error: null } satisfies Inbox;
const read = gitHubRead(NOW);
if (read.state === "off" || !read.read) throw new Error("the example has read GitHub");
const { open } = read.read;
const on = (over: Partial<Extract<GitHubState, { state: "on" }>>): GitHubState => ({ ...read, ...over });
const idsOf = (inbox: Inbox) => (inbox.state === "synced" ? inbox.pulls.map((p) => p.id) : inbox.state);

describe("both places in one inbox", () => {
  it("is Azure DevOps's own while GitHub is off, and its first sync while neither has a list", () => {
    expect(bothInboxes(azure, { state: "off" })).toBe(azure);
    const syncing: Inbox = { state: "syncing" };
    expect(bothInboxes(syncing, on({ read: null }))).toBe(syncing);
  });

  it("says which one is still being read while the other's list shows", () => {
    // Also a retry of Azure DevOps after a failure, which mustn't take GitHub's list away.
    const syncing = bothInboxes({ state: "syncing" }, read);
    expect(syncing).toMatchObject({ state: "synced", pulls: open, reading: "Azure DevOps" });
    expect(bothInboxes(azure, on({ read: null }))).toMatchObject({ pulls: azure.pulls, reading: "GitHub" });
    expect(bothInboxes(azure, on({ read: null, error: "Nope" }))).not.toHaveProperty("reading");
    expect(bothInboxes(azure, read)).not.toHaveProperty("reading");
  });

  it("holds the pull requests of both, and what either couldn't read", () => {
    const failures = [{ organization: "contoso", error: "Nope", partial: false }];
    const both = bothInboxes({ ...azure, failures }, on({ error: "GitHub asks MoonVane to wait" }));
    expect(idsOf(both)).toEqual([...azurePulls(NOW).map((p) => p.id), 214, 209, 217, 87]);
    expect(both).toMatchObject({
      gitHub: "too",
      failures: [...failures, { host: "github", error: "GitHub asks MoonVane to wait", from: at }],
    });
  });

  it("is GitHub's alone without a sign-in to Azure DevOps, also before and without a read", () => {
    const out: Inbox = { state: "signed-out" };
    expect(idsOf(bothInboxes(out, read))).toEqual([214, 209, 217, 87]);
    expect(bothInboxes(out, on({ read: null }))).toEqual({ state: "syncing", gitHub: "alone" });
    const failed = { state: "failed", error: "Run gh auth login", gitHub: "alone" };
    expect(bothInboxes(out, on({ read: null, error: "Run gh auth login" }))).toEqual(failed);
  });

  it("shows GitHub's when Azure DevOps has no list, and says so", () => {
    const failed: Inbox = { state: "failed", error: "503" };
    expect(bothInboxes(failed, on({ read: null }))).toBe(failed);
    const neither = { state: "failed", error: "503", gitHubError: "Run gh auth login" };
    expect(bothInboxes(failed, on({ read: null, error: "Run gh auth login" }))).toEqual(neither);
    expect(bothInboxes(failed, read)).toMatchObject({
      state: "synced",
      pulls: open,
      failures: [{ organization: "Azure DevOps", error: "503" }],
    });
  });
});

describe("a pull request on GitHub in the list", () => {
  const [review, , yours, ready] = open;
  if (!review || !yours || !ready) throw new Error("the example has all three");
  const said = (pull: InboxPull) => {
    const [entry] = byNext([pull], NOW);
    return `${entry?.group}: ${entry?.reason?.text ?? "-"}`;
  };
  const checks = (build: "passed" | "failed" | "running", rule?: "passed" | "running"): InboxPull["checks"] => ({
    build,
    policies: { passed: 0, required: 0 },
    list: [
      { id: "c", name: "test", about: "build", state: build, blocking: false },
      ...(rule ? [{ id: "r", name: "The review it needs", about: "votes" as const, state: rule, blocking: true }] : []),
    ],
  });

  it("asks for a review and not a vote", () => {
    expect(said(review)).toBe("review: Only your review is missing");
    const own = { ...ready, reviewers: [{ id: "mira", name: "Mira K.", vote: 0 as const, required: false }] };
    expect(said(own)).toBe("others: Mira hasn't reviewed");
  });

  it("is stopped by a failed check, and waits for one that runs", () => {
    expect(said({ ...ready, checks: checks("failed") })).toBe("stuck: Build failed");
    expect(said({ ...ready, checks: checks("running") })).toBe("others: Approved, the build is running");
  });

  it("is ready without a reviewer where the branch needs no review, and stuck where it does", () => {
    const alone = { ...ready, reviewers: [] };
    expect(said({ ...alone, checks: checks("passed") })).toBe("ready: Needs no review, build passed");
    expect(said({ ...alone, checks: checks("passed", "running") })).toBe("stuck: No reviewers yet");
    expect(said({ ...alone, checks: { error: "Refused" } })).toBe("stuck: No reviewers yet");
  });

  it("names the checks that failed or run, and calls none optional", () => {
    const check = (name: string, state: "passed" | "failed" | "running") =>
      ({ id: name, name, about: "build", state, blocking: false }) as const;
    const list = [check("test", "failed"), check("lint", "passed"), check("e2e", "running"), check("docs", "running")];
    const failed = { ...ready, checks: { ...checks("failed"), list } };
    const [entry] = byNext([failed], NOW) as [NextPull];
    expect(newsOf(entry)).toMatchObject({
      what: "Build failed",
      more: "test failed on your last push. GitHub decides whether it can be merged anyway.",
    });
    expect(standingOf(entry).map((l) => l.text)).toContain("2 checks are running");
    const [theirs] = byNext([{ ...review, checks: { ...checks("failed"), list } }], NOW) as [NextPull];
    expect(
      standingOf(theirs)
        .slice(1)
        .map((l) => l.text),
    ).toEqual(["Tove approved, and you haven't reviewed", "test failed", "2 checks are running"]);
  });

  it("stands after the updates on Azure DevOps that go together", () => {
    const one = azure.pulls.find(byBot);
    if (!one) throw new Error("the example has a bot's update");
    const old = { ...review, author: one.author, created: "2020-01-01T00:00:00Z" };
    const entries = byNext([old, one, { ...one, id: 1 }], NOW);
    expect(entries.map((e) => [e.group, e.pull.id])).toEqual([
      ["deps", 1],
      ["deps", one.id],
      ["deps", review.id],
    ]);
  });

  it("says how it stands in GitHub's words", () => {
    const [entry] = byNext([review], NOW) as [NextPull];
    expect(standingHeading(entry)).toBe("Checks and reviews");
    expect(standingOf(entry).map((l) => l.text)).toEqual([
      "Tove approved, and you haven't reviewed",
      "Every check passed",
    ]);
  });
});
