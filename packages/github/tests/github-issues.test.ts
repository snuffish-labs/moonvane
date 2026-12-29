// What main asks of GitHub for issues: reading, finding and keeping them.
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostProcess } from "@moonvane/core/host-ask";
import { afterEach, expect, it, vi } from "vitest";
import { GitHub } from "../src/github.js";
import type { IssueRow } from "../src/protocol.js";
import type { SyncChild } from "../src/sync-child.js";
import { issueOnGitHub } from "./issue-on-github.js";

const KEY = { organization: "harbor/web", id: 187 };
const SINCE = new Date("2026-12-18T08:00:00Z");
const list = (...nodes: unknown[]) => ({ nodes });
const ISSUE = {
  ...{ number: 187, title: "Paste coordinates", body: "Paste them.", state: "OPEN", issueType: null, status: null },
  ...{ url: "https://github.com/harbor/web/issues/187", milestone: null, parent: null },
  ...{ createdAt: "2026-12-20T09:00:00Z", updatedAt: "2026-12-21T09:00:00Z" },
  repository: { databaseId: 501, name: "web", owner: { login: "harbor" } },
  author: { login: "tove", name: "Tove N." },
  ...{ closedByPullRequestsReferences: list(), assignees: list(), subIssues: list(), linkedBranches: list() },
  ...{ pulls: { totalCount: 0, nodes: [] }, comments: { pageInfo: { hasNextPage: false }, nodes: [] } },
};
const row = (repositoryId: string, organization: string): IssueRow => ({
  ...{ organization, repositoryId, project: "web", id: 187, type: "Issue", title: "Paste coordinates" },
  ...{ state: "Open", category: "proposed", sprint: "web", changed: "2026-12-20T09:00:00Z", url: "https://x" },
});
const READ = {
  ...{ type: "read", account: { id: 7, login: "sam-l", name: "Sam Lind" }, tracked: ["501"], pulls: [] },
  issues: [row("501", "harbor/web"), row("502", "harbor/api")],
  ...{ missing: [] as string[], missingIssues: [], discussions: { discussions: [], missing: [] } },
  builds: { builds: [], missing: [], unread: [] },
};
const folder = () => mkdtempSync(join(tmpdir(), "github-"));

const running: GitHub[] = [];
afterEach(() => {
  for (const one of running.splice(0)) one.stop();
});

function started(profile = folder(), gitHub = true, get?: typeof fetch, answer?: object) {
  const children: (EventEmitter & { sent: unknown[] })[] = [];
  const searches: string[] = [];
  const errors: string[] = [];
  const said: string[] = [];
  const settings = { gitHub, tracked: { "501": "harbor/web" } as Record<string, string> };
  const hub = new GitHub({
    ...{ profile, settings: () => settings, token: async () => "made-up" },
    forkSync: () => {
      const sent: unknown[] = [];
      const child = Object.assign(new EventEmitter(), {
        sent,
        postMessage: (m: unknown) => sent.push(m),
        kill: () => true,
      });
      children.push(child);
      return child as unknown as SyncChild;
    },
    forkHost: () => {
      if (!answer) throw new Error("Claude isn't asked here");
      const host = Object.assign(new EventEmitter(), {
        kill: () => true,
        postMessage: () => void host.emit("message", { type: "done", result: "", structuredOutput: answer }),
      });
      return host as unknown as HostProcess;
    },
    ...{
      readSettings: () => ({ readCode: true, readDiscussions: true, neverRead: {} }),
      reviewFolders: () => [],
      onComments: () => undefined,
      onMergeFailed: () => undefined,
    },
    fetch:
      get ??
      ((async (_url: string, init: RequestInit) => {
        const { variables } = JSON.parse(String(init.body));
        const viewer = { login: "sam-l" };
        if (!variables.search) return Response.json({ data: { viewer, repository: { issue: ISSUE } } });
        searches.push(variables.search);
        const search = { issueCount: 1, pageInfo: { hasNextPage: false }, nodes: [ISSUE] };
        return Response.json({
          data: { viewer, search, old: { issueCount: 0 } },
          errors: [{ message: "One is hidden." }],
        });
      }) as unknown as typeof fetch),
    onChange: () => undefined,
    log: {
      info: (text) => said.push(text),
      warn: () => undefined,
      error: (what, err) => (errors.push(what), String(err)),
    },
  });
  running.push(hub);
  hub.follow();
  return { hub, settings, children, searches, said, errors, profile };
}

it("keeps your issues and one you opened for the next launch, but not those of a repository you don't track", async () => {
  const { hub, children, profile } = started();
  await hub.load();
  children[0]?.emit("message", READ);
  expect(hub.knownIssue(KEY)).toBeNull();
  expect(await hub.issue(KEY)).toMatchObject({ ...KEY, title: "Paste coordinates", state: "Open" });
  await vi.waitFor(() =>
    expect(JSON.parse(readFileSync(join(profile, "github", "issues.json"), "utf8")).opened).toHaveLength(1),
  );
  const next = started(profile);
  await next.hub.load();
  expect(next.hub.knownIssue(KEY)?.item).toMatchObject({ description: { text: "Paste them." } });
  expect(next.hub.state()).toMatchObject({ read: null, kept: { issues: [{ repositoryId: "501" }] } });
  expect(next.errors).toEqual([]);
});

it("finds issues in the repositories you track alone", async () => {
  const { hub, searches } = started();
  const found = await hub.findIssues({ words: "paste", order: "changed", done: false }, null, null);
  expect(found?.items.map((i) => i.id)).toEqual([187]);
  expect(searches[0]).toContain("(repo:harbor/web)");
});

it("finds issues in one repository when asked for it, never in one you don't track", async () => {
  const { hub, settings, searches } = started();
  settings.tracked = { ...settings.tracked, "502": "harbor/api" };
  const any = { words: "", order: "changed", done: false } as const;
  await hub.findIssues(any, null, "Harbor/API");
  expect(searches[0]).toContain("(repo:harbor/api)");
  expect(await hub.findIssues(any, null, "other/secret")).toBeNull();
  expect(searches).toHaveLength(1);
});

it("asks GitHub for no issue while you don't use it", async () => {
  const { hub, children } = started(folder(), false);
  await expect(hub.issue(KEY)).rejects.toThrow("Turn it on in Settings › Accounts");
  expect(await hub.findIssues({ words: "", order: "changed", done: false }, null, null)).toBeNull();
  hub.readNow();
  expect(children).toEqual([]);
});

it("reads again when asked to", async () => {
  const { hub, children } = started();
  children[0]?.emit("message", { type: "ready" });
  await vi.waitFor(() => expect(children[0]?.sent).toHaveLength(1));
  children[0]?.emit("message", READ);
  hub.readNow();
  await vi.waitFor(() => expect(children[0]?.sent).toHaveLength(2));
});

it("tells the stand-up what GitHub left out, and that the rest is from an earlier read", async () => {
  const { hub, children } = started();
  children[0]?.emit("message", { ...READ, missing: ["harbor wants its own sign-in."] });
  children[0]?.emit("message", { type: "failed", error: "GitHub answered 502", until: null });
  expect((await hub.standUp(SINCE))?.gaps).toEqual([
    "Some issues on GitHub are left out: One is hidden.",
    "Your open issues and pull requests on GitHub are from an earlier read: GitHub answered 502",
    "Some pull requests on GitHub are left out: harbor wants its own sign-in.",
  ]);
});

it("starts without what the last launch kept when its folder can't be read, and logs each", async () => {
  const profile = folder();
  // A file where the folder should be.
  writeFileSync(join(profile, "github"), "");
  const { hub, errors } = started(profile, false);
  await hub.load();
  expect(errors).toContain("making GitHub's folder");
  expect(errors).toContain("reading github/issues.json");
  expect(errors).toContain("reading github/mentions.json");
});

it("writes to an issue with the sign-in you have, and to none while you don't use GitHub", async () => {
  const site = issueOnGitHub();
  const { hub, children } = started(folder(), true, site.get);
  expect(hub.login()).toBeNull();
  children[0]?.emit("message", READ);
  expect(hub.login()).toBe("sam-l");
  expect(await hub.comment(KEY, "On it", null)).toMatchObject({ state: "sent" });
  const move = { what: "state", from: "Todo", to: "In progress", comment: null, filled: [] } as const;
  expect(await hub.change(KEY, { ...move, filled: [] }, [])).toMatchObject({ state: "sent" });
  expect(site.sent.map((s) => s.does)).toEqual(["addComment", "setIssueStatus"]);
  const off = started(folder(), false, site.get).hub;
  await expect(off.comment(KEY, "Again", null)).rejects.toThrow("Turn it on in Settings › Accounts");
  expect(site.sent).toHaveLength(2);
});

it("suggests sub-issues, and makes them only under an issue you have open, then reads again", async () => {
  const site = issueOnGitHub();
  const { hub, children, said } = started(folder(), true, site.get, {
    issues: [{ title: "Take a comma", text: "As in 59,33." }],
  });
  children[0]?.emit("message", { type: "ready" });
  await vi.waitFor(() => expect(children[0]?.sent).toHaveLength(1));
  children[0]?.emit("message", READ);
  const wanted = [{ title: "Take a comma", text: "As in 59,33.", who: "sam-l" }];
  await expect(hub.createSubIssues(KEY, [], wanted)).rejects.toThrow("#187 isn't open");
  await hub.issue(KEY);
  expect(await hub.suggestSubIssues(KEY, true)).toEqual([{ title: "Take a comma", text: "As in 59,33." }]);
  expect(site.sent).toEqual([]);
  expect((await hub.people(KEY)).map((p) => p.id)).toEqual(["mira", "sam-l"]);
  expect(await hub.teammates(KEY)).toEqual([
    { id: "mira", name: "Mira K." },
    { id: "sam-l", name: "Sam Lind", you: true },
  ]);
  expect(await hub.milestones(KEY)).toEqual([
    { kind: "milestone", name: "v2.4", path: "web\\v2.4" },
    { kind: "milestone", name: "v2.5", path: "web\\v2.5" },
  ]);
  expect(await hub.createSubIssues(KEY, [], wanted)).toEqual({ state: "sent", made: [188] });
  expect(said.at(-1)).toMatch(/^github: sub-issues of .+#187 are sent, 1 made$/);
  await vi.waitFor(() => expect(children[0]?.sent).toHaveLength(2));
});

it("drafts a reply and sums up the discussion of an issue you have open, and sends neither", async () => {
  const site = issueOnGitHub();
  const answer = { text: "It takes both.", why: null, path: null, line: null, summary: "Tove wrote first." };
  const { hub, children } = started(folder(), true, site.get, answer);
  children[0]?.emit("message", READ);
  await expect(hub.draftReply(KEY, false)).rejects.toThrow("#187 has to be read again first");
  await hub.issue(KEY);
  expect(await hub.draftReply(KEY, false)).toEqual({ after: 31, text: "It takes both.", from: null });
  expect(await hub.sumUp(KEY, 31)).toEqual({ upTo: 31, text: "Tove wrote first." });
  expect(site.sent).toEqual([]);
});

it("gets no code for a draft while GitHub said to wait", async () => {
  const linked = { number: 9, title: "Paste", url: "https://x", state: "OPEN", headRefOid: "a1" };
  const none = { reviewRequests: { totalCount: 0 }, latestOpinionatedReviews: list() };
  const comment = { fullDatabaseId: "31", body: "Both?", createdAt: SINCE.toISOString(), author: ISSUE.author };
  const issue = {
    ...ISSUE,
    pulls: { totalCount: 1, nodes: [{ ...linked, ...none, repository: ISSUE.repository }] },
    comments: { ...ISSUE.comments, nodes: [comment] },
  };
  const site = vi.fn(async () => Response.json({ data: { viewer: { login: "sam-l" }, repository: { issue } } }));
  const { hub, children } = started(folder(), true, site as unknown as typeof fetch, { text: "It takes both." });
  const pull = { organization: "harbor", repositoryId: "501", repository: "web", id: 9, source: "paste" };
  children[0]?.emit("message", { ...READ, pulls: [pull] });
  await hub.issue(KEY);
  site.mockResolvedValueOnce(Response.json({}, { status: 429, headers: { "retry-after": "600" } }) as never);
  await expect(hub.issue(KEY)).rejects.toThrow("asks MoonVane to wait");
  await expect(hub.draftReply(KEY, false)).rejects.toThrow("asks MoonVane to wait");
});

it("drops a draft that comes after you stopped using GitHub", async () => {
  const { hub, settings, children } = started(folder(), true, issueOnGitHub().get, { text: "It takes both." });
  children[0]?.emit("message", READ);
  await hub.issue(KEY);
  const draft = hub.draftReply(KEY, false);
  settings.gitHub = false;
  hub.follow();
  await expect(draft).rejects.toThrow("sign-in changed while Claude read");
});

it("drops a draft that comes after someone else signed in", async () => {
  const { hub, children } = started(folder(), true, issueOnGitHub().get, { text: "It takes both." });
  children[0]?.emit("message", READ);
  await hub.issue(KEY);
  const draft = hub.draftReply(KEY, false);
  children[0]?.emit("message", { ...READ, account: { id: 8, login: "tove", name: "Tove N." } });
  await expect(draft).rejects.toThrow("sign-in changed while Claude read");
});
