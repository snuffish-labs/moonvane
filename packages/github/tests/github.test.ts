import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostProcess } from "@moonvane/core/host-ask";
import { ViewedFiles } from "@moonvane/pulls";
import { type Discussion, newsOf } from "@moonvane/pulls/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHub } from "../src/github.js";
import type { GitHubState } from "../src/protocol.js";
import { SYNC_EVERY, type SyncChild, type SyncRequest } from "../src/sync-child.js";
import { git, origin } from "./origin.js";

/** Stands in for the utilityProcess: records what main sends, and lets a test answer or end it. */
class FakeChild extends EventEmitter {
  sent: SyncRequest[] = [];
  killed = false;
  postMessage(msg: SyncRequest) {
    this.sent.push(msg);
  }
  kill() {
    this.killed = true;
    return true;
  }
}

/** Stands in for Claude's read-only host: records what it is asked, and lets a test answer. */
class FakeHost extends EventEmitter {
  sent: unknown[] = [];
  constructor(readonly cwd: string) {
    super();
  }
  postMessage(msg: unknown) {
    this.sent.push(msg);
  }
  kill() {
    return true;
  }
  says(structuredOutput: unknown) {
    this.emit("message", { type: "done", result: "", structuredOutput });
  }
}

const account = { id: 7, login: "sam-l", name: "Sam Lind" };
const read = (...repositories: string[]) => ({
  type: "read",
  account,
  tracked: ["501"],
  pulls: repositories.map((repositoryId) => ({ repositoryId })),
  issues: repositories.map((repositoryId) => ({ repositoryId })),
  missing: [],
  missingIssues: [],
  discussions: { discussions: [], missing: [] },
  builds: { builds: [], missing: [], unread: [] },
});

function made(
  settings: { gitHub: boolean; tracked: Record<string, string> },
  token = async () => "made-up",
  profile = "/nowhere",
) {
  const children: FakeChild[] = [];
  const told: GitHubState[] = [];
  const logged: string[] = [];
  const added: (readonly Discussion[])[] = [];
  const hosts: FakeHost[] = [];
  const reading: { readCode: boolean; neverRead: Record<string, string> } = { readCode: false, neverRead: {} };
  const asked = vi.fn(token);
  const fetched = vi.fn(async (url: string, _init?: RequestInit) =>
    Response.json(url.endsWith("/user") ? account : []),
  );
  const gitHub = new GitHub({
    profile,
    settings: () => settings,
    token: asked,
    forkSync: () => {
      const child = new FakeChild();
      children.push(child);
      return child as unknown as SyncChild;
    },
    forkHost: (cwd) => {
      const host = new FakeHost(cwd);
      hosts.push(host);
      return host as unknown as HostProcess;
    },
    readSettings: () => reading,
    reviewFolders: () => [],
    fetch: fetched as unknown as typeof fetch,
    onChange: (state, news) => {
      told.push(state);
      added.push(news);
    },
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: (context, err) => {
        logged.push(context);
        return String(err);
      },
    },
  });
  const child = () => children.at(-1) as FakeChild;
  const say = async (data: unknown) => {
    child().emit("message", data);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { gitHub, settings, children, child, say, told, added, logged, asked, fetched, hosts, reading };
}

const web = { "501": "harbor/web" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("asks GitHub nothing, and gh for no token, until you say it may use the sign-in", () => {
  const { gitHub, children, asked } = made({ gitHub: false, tracked: web });
  gitHub.follow();
  expect(gitHub.state()).toEqual({ state: "off" });
  expect(children).toEqual([]);
  expect(asked).not.toHaveBeenCalled();
});

it("reads the repositories you track, then again every few minutes with a token of its own", async () => {
  const { gitHub, child, say, asked, told } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  expect(told).toEqual([{ state: "on", read: null, error: null }]);
  await say({ type: "ready" });
  expect(child().sent).toEqual([{ token: "made-up", tracked: web }]);
  await say(read("501", "501"));
  expect(gitHub.state()).toMatchObject({ read: { account, pulls: { "501": 2 } }, error: null });
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
  expect(asked).toHaveBeenCalledTimes(2);
});

it("drops a repository you stop tracking at once, and reads one you add after the read on its way", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  settings.tracked = { ...web, "502": "harbor/api" };
  gitHub.follow();
  expect(child().sent).toHaveLength(1);
  await say(read("501"));
  expect(child().sent[1]?.tracked).toEqual({ ...web, "502": "harbor/api" });
  // What the read didn't cover has no count, so it isn't taken for nothing.
  expect(gitHub.state()).toMatchObject({ read: { pulls: { "501": 1 } } });
  settings.tracked = { "502": "harbor/api" };
  expect(gitHub.state()).toMatchObject({ read: { pulls: {}, issues: [] } });
});

it("gives the stand-up your issues and your own pull requests, and says what it lacks and why", async () => {
  const { gitHub, say, settings, fetched, reading } = made({ gitHub: true, tracked: web });
  const since = new Date("2026-12-18T08:00:00Z");
  settings.gitHub = false;
  gitHub.follow();
  expect(await gitHub.standUp(since)).toBeNull();
  settings.gitHub = true;
  gitHub.follow();
  fetched.mockResolvedValue(new Response("", { status: 502 }));
  expect((await gitHub.standUp(since))?.gaps).toEqual([
    "What changed in your issues on GitHub is left out: GitHub answered 502",
    "Your open issues and pull requests on GitHub are left out: they aren't read yet.",
  ]);
  await say({ type: "ready" });
  const pull = (id: number, group: string) => ({
    organization: "harbor",
    repositoryId: "501",
    id,
    group,
    comments: { open: 0 },
  });
  await say({ ...read("501"), pulls: [pull(1, "yours"), pull(2, "review")] });
  const search = { pageInfo: { hasNextPage: false }, nodes: [] };
  fetched.mockImplementation(async () => Response.json({ data: { viewer: { login: "sam-l" }, search } }));
  const stand = await gitHub.standUp(since);
  expect(stand).toMatchObject({ changed: [], open: [{ repositoryId: "501" }], gaps: [] });
  expect(stand?.pulls.map((p) => p.id)).toEqual([1]);
  await say({ ...read("501"), issues: null, missingIssues: ["GitHub answered 502"] });
  expect(await gitHub.standUp(since)).toMatchObject({
    open: [{ repositoryId: "501" }],
    gaps: ["Some of your open issues on GitHub are left out or from an earlier read: GitHub answered 502"],
  });
  await say({ ...read("501"), pulls: [pull(1, "yours")] });
  // Claude may not read that repository, so not its pull requests' names either.
  reading.neverRead = { "harbor/501": "harbor/web" };
  expect((await gitHub.standUp(since))?.pulls).toEqual([]);
});

it("forgets what it read when you stop using it, also what was still on its way", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  settings.gitHub = false;
  gitHub.follow();
  expect(child().killed).toBe(true);
  await say(read("501"));
  expect(gitHub.state()).toEqual({ state: "off" });
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(1);
});

it("keeps what it read when the next read fails, and says why", async () => {
  let signedIn = true;
  const { gitHub, child, say } = made({ gitHub: true, tracked: web }, async () => {
    if (signedIn) return "made-up";
    throw new Error("The GitHub CLI isn't signed in.");
  });
  gitHub.follow();
  await say({ type: "ready" });
  await say(read("501"));
  signedIn = false;
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(gitHub.state()).toMatchObject({
    read: { pulls: { "501": 1 } },
    error: "The GitHub CLI isn't signed in.",
  });
  signedIn = true;
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
});

it("waits as long as GitHub asks for, also when you tick another repository", async () => {
  const { gitHub, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say({ type: "failed", error: "Wait", until: Date.now() + 2 * SYNC_EVERY });
  gitHub.follow();
  await vi.advanceTimersByTimeAsync(2 * SYNC_EVERY - 1000);
  expect(child().sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(child().sent).toHaveLength(2);
});

it("asks GitHub nothing else while it waits, and waits when the answer to that says so", async () => {
  const { gitHub, say, child, asked, fetched } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say(read("501"));
  fetched.mockResolvedValueOnce(Response.json({}, { status: 429, headers: { "retry-after": "600" } }));
  await expect(gitHub.repositories()).rejects.toThrow("asks MoonVane to wait");
  const before = [asked.mock.calls.length, fetched.mock.calls.length];
  await expect(gitHub.account()).rejects.toThrow("asks MoonVane to wait");
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect([asked.mock.calls.length, fetched.mock.calls.length, child().sent.length]).toEqual([...before, 1]);
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
  expect(await gitHub.account()).toEqual(account);
});

it("starts the process again when it dies or sends what can't be read", async () => {
  const { gitHub, children, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "news" });
  expect(child().killed).toBe(true);
  child().emit("exit", 1);
  expect(gitHub.state()).toMatchObject({ error: expect.stringContaining("exit code 1") });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(children).toHaveLength(2);
  await say({ type: "ready" });
  expect(child().sent).toHaveLength(1);
});

it("forgets how long to wait when you start to use GitHub anew, perhaps as someone else", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say({ type: "failed", error: "Wait", until: Date.now() + 10 * SYNC_EVERY });
  settings.gitHub = false;
  gitHub.follow();
  settings.gitHub = true;
  gitHub.follow();
  await say({ type: "ready" });
  expect(child().sent).toHaveLength(1);
});

it("tries to start the process again when you do, after it couldn't", () => {
  const forkSync = vi.fn<() => SyncChild>(() => {
    throw new Error("The GitHub sync is not built");
  });
  const settings = { gitHub: true, tracked: web };
  const gitHub = new GitHub({
    ...{ profile: "/nowhere", log: { info: () => undefined, warn: () => undefined, error: String } },
    ...{ readSettings: () => ({ readCode: false, neverRead: {} }), reviewFolders: () => [] },
    forkHost: () => new FakeHost("") as unknown as HostProcess,
    ...{ settings: () => settings, token: async () => "made-up", fetch, onChange: () => undefined },
    forkSync,
  });
  gitHub.follow();
  expect(gitHub.state()).toMatchObject({ error: "The GitHub sync is not built" });
  forkSync.mockReturnValue(new FakeChild() as unknown as SyncChild);
  gitHub.follow();
  expect(forkSync).toHaveBeenCalledTimes(2);
});

describe("what waits for you", () => {
  const MIN = 60_000;
  const discussion = (id: number, at: number, more: object = {}) => ({
    ...{ organization: "harbor/web", project: "web", repositoryId: "501", id, type: "Issue", title: `Issue ${id}` },
    comments: [{ id: 1, author: { name: "Mira" }, created: new Date(at).toISOString(), mentionsYou: true }],
    ...{ waits: "you", with: { name: "Mira" }, url: "https://x" },
    comment: { id: 1, author: { name: "Mira" }, text: "@sam-l?", created: new Date(at).toISOString() },
    ...more,
  });
  const failed = (id: number, more: object = {}) => ({
    ...{ organization: "harbor/web", project: "web", repositoryId: "501", repository: "web", id, pipeline: "Checks" },
    ...{ branch: "fix", pull: null, items: [], commit: "a".repeat(40), finished: `2026-12-2${id}T09:00:00Z` },
    ...{ url: `https://x/${id}`, step: { name: "test", log: "##[error]1", cut: false, page: "" } },
    ...more,
  });
  const having = (discussions: object[], builds: object[] = [], unread: object[] = []) => ({
    ...read("501"),
    discussions: { discussions, missing: [] },
    builds: { builds, missing: unread.length > 0 ? ["Runs in harbor/web couldn't be read"] : [], unread },
  });
  const here = (gitHub: GitHub) => {
    const state = gitHub.state();
    if (state.state !== "on" || !state.read) throw new Error("Nothing was read");
    return state.read;
  };
  const folder = () => mkdtempSync(join(tmpdir(), "moonvane-waits-"));

  it("tells of a mention once, and not of one from before MoonVane used the sign-in", async () => {
    const { gitHub, say, added } = made({ gitHub: true, tracked: web }, undefined, folder());
    const start = Date.now();
    gitHub.follow();
    await say({ type: "ready" });
    await vi.advanceTimersByTimeAsync(MIN);
    // Written while the first read was on its way.
    const both = [discussion(1, start - MIN), discussion(2, start + MIN / 2)];
    await say(having(both));
    expect(here(gitHub).discussions.map((d) => [d.id, d.mention])).toEqual([
      [1, "old"],
      [2, "new"],
    ]);
    await vi.advanceTimersByTimeAsync(SYNC_EVERY);
    await say(having(both));
    expect(added.filter((a) => a.length > 0).map((a) => a.map((d) => d.id))).toEqual([[2]]);
  });

  it("sets a mention aside until it is put back", async () => {
    const { gitHub, say } = made({ gitHub: true, tracked: web }, undefined, folder());
    const start = Date.now();
    await gitHub.load();
    gitHub.follow();
    await say({ type: "ready" });
    await say(having([discussion(1, start + 1)]));
    vi.useRealTimers();
    const what = { organization: "harbor/web", id: 1, comment: 1 };
    await gitHub.setAside({ ...what, aside: true });
    expect(here(gitHub).discussions[0]?.mention).toBe("aside");
    await gitHub.setAside({ ...what, aside: false });
    expect(here(gitHub).discussions[0]?.mention).toBe("new");
    await expect(gitHub.setAside({ ...what, comment: 9, aside: true })).rejects.toThrow("#1 has changed since");
  });

  it("keeps what it had when a read couldn't get it, and says why", async () => {
    const { gitHub, say } = made({ gitHub: true, tracked: web }, undefined, folder());
    gitHub.follow();
    await say({ type: "ready" });
    await say(having([discussion(1, 0)], [failed(1)]));
    const refused = { error: "GitHub answered 502" };
    await say({ ...read("501"), discussions: refused, builds: refused });
    expect(here(gitHub)).toMatchObject({
      ...{ discussions: [{ id: 1 }], missingDiscussions: ["GitHub answered 502"] },
      ...{ builds: [{ id: 1 }], missingBuilds: ["GitHub answered 502"] },
    });
    await say(having([], [], [{ repositoryId: "501", run: null }]));
    expect(here(gitHub)).toMatchObject({ discussions: [], builds: [{ id: 1 }] });
    // One run that couldn't be read keeps no other: this one was read again, and Checks has passed since.
    await say(having([], [failed(1), failed(2, { pipeline: "Lint" })]));
    await say(having([], [failed(1)], [{ repositoryId: "501", run: { pipeline: "Lint", branch: "fix" } }]));
    expect(here(gitHub).builds.map((b) => b.id)).toEqual([2, 1]);
    await say(having([], [], [{ repositoryId: "501", run: { pipeline: "Lint", branch: "fix" } }]));
    expect(here(gitHub).builds.map((b) => b.id)).toEqual([2]);
    await say(having([]));
    expect(here(gitHub).builds).toEqual([]);
  });

  it("has Claude say why a run failed, where Settings lets it read the code", async () => {
    const { gitHub, say, reading, hosts } = made({ gitHub: true, tracked: web }, undefined, folder());
    gitHub.follow();
    await say({ type: "ready" });
    await say(having([], [failed(1)]));
    expect(here(gitHub).builds[0]?.cause).toBeNull();
    Object.assign(reading, { readCode: true, neverRead: { "harbor/501": "web" } });
    gitHub.readSettingsChanged();
    expect(here(gitHub).builds[0]?.cause).toBeNull();
    Object.assign(reading, { neverRead: {} });
    vi.useRealTimers();
    gitHub.readSettingsChanged();
    expect(here(gitHub).builds[0]?.cause).toEqual({ state: "reading" });
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
    // Not in a clone: the log is all it gets.
    expect(hosts[0]?.cwd).toContain("moonvane-run-");
  });

  it("forgets it all when you turn GitHub off", async () => {
    const { gitHub, say, settings } = made({ gitHub: true, tracked: web }, undefined, folder());
    gitHub.follow();
    await say({ type: "ready" });
    await say(having([discussion(1, 0)], [failed(1)]));
    settings.gitHub = false;
    gitHub.follow();
    settings.gitHub = true;
    gitHub.follow();
    await say(read("501"));
    expect(here(gitHub)).toMatchObject({ discussions: [], builds: [] });
  });
});

it("stops for good at quit", async () => {
  const { gitHub, children, child } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  gitHub.stop();
  child().emit("exit", 0);
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(children).toHaveLength(1);
});

it("says who the CLI is signed in as and which repositories there are, each with a token of its own", async () => {
  const { gitHub, asked } = made({ gitHub: false, tracked: {} });
  expect(await gitHub.account()).toEqual(account);
  expect(await gitHub.repositories()).toEqual({ repositories: [], hidden: false });
  expect(asked).toHaveBeenCalledTimes(2);
});

it("starts without what it kept when that can't be read, and says so in the log", async () => {
  vi.useRealTimers();
  const profile = mkdtempSync(join(tmpdir(), "gh-profile-"));
  mkdirSync(join(profile, "github"));
  for (const file of ["pull-viewed.json", "pull-ends.json"]) writeFileSync(join(profile, "github", file), "[]");
  const { gitHub, logged } = made({ gitHub: true, tracked: web }, undefined, profile);
  await gitHub.load();
  expect(logged.toSorted()).toEqual(["reading github/pull-ends.json", "reading github/pull-viewed.json"]);
});

describe("a pull request in the list", () => {
  const key = { organization: "harbor", repositoryId: "501", id: 7 };

  /** MoonVane with pull request 7 read, whose commits a repository standing in for GitHub's has. */
  async function reviewing({ readCode = false, group = "waiting" } = {}) {
    vi.useRealTimers();
    const { dir, base, push } = origin();
    const first = push(base, "Pay by card", { "pay.ts": "two\n" });
    const profile = mkdtempSync(join(tmpdir(), "gh-profile-"));
    const made7 = made({ gitHub: true, tracked: web }, undefined, profile);
    const { gitHub, child, fetched, reading } = made7;
    reading.readCode = readCode;
    await gitHub.load();
    const now = { head: first, state: "OPEN" };
    const asked = { path: "pay.ts", line: 1 };
    const why = { fullDatabaseId: "41", body: "Why?", createdAt: "", originalCommit: { oid: first } };
    fetched.mockImplementation(async (_url, init?: RequestInit) => {
      const threads = String(init?.body).includes("reviewThreads(");
      const pullRequest = {
        state: now.state,
        headRefOid: now.head,
        baseRefOid: base,
        timelineItems: { nodes: [] },
        list: { nodes: threads ? [{ ...asked, comments: { nodes: [why] } }] : [] },
      };
      return Response.json({ data: { repository: { pullRequest } } });
    });
    gitHub.follow();
    child().emit("message", { type: "ready" });
    const pull = () => ({
      ...{ ...key, project: "harbor", repository: "web", host: "github", title: "Pay by card" },
      ...{
        author: { id: "mira", name: "Mira Holm" },
        source: "pay",
        target: "main",
        head: now.head,
        me: "sam-l",
        group,
      },
      about: { description: "", workItems: [], titlesError: null },
      comments: { open: 1, yours: { answered: 0, all: 0 } },
    });
    const sync = (pulls: unknown[] = [pull()], missing: string[] = []) =>
      child().emit("message", {
        type: "read",
        account,
        tracked: ["501"],
        pulls,
        issues: [],
        missing,
        missingIssues: [],
        discussions: { discussions: [], missing: [] },
        builds: { builds: [], missing: [], unread: [] },
      });
    sync();
    const listed = () => {
      const state = gitHub.state();
      return state.state === "on" ? state.read?.open[0] : undefined;
    };
    /** A push came, and the list has it. */
    const pushed = (message: string, files: Record<string, string>) => {
      unlisted(message, files);
      sync();
      return now.head;
    };
    /** A push came, and the list hasn't it yet. */
    const unlisted = (message: string, files: Record<string, string>) => {
      now.head = push(now.head, message, files);
      return now.head;
    };
    return { ...made7, dir, profile, head: first, listed, sync, pushed, unlisted, now };
  }

  it("is only one it read", async () => {
    const { gitHub } = await reviewing();
    await expect(gitHub.diff({ ...key, id: 8 }, null)).rejects.toThrow("isn't in the list any more");
  });

  it("has its files, their lines and its threads, on the push each was written on", async () => {
    const { gitHub, head } = await reviewing();
    const [file] = await gitHub.diff(key, null);
    expect(file).toMatchObject({ path: "pay.ts", added: 1, removed: 1 });
    const blob = file?.blob ?? "";
    expect(gitHub.hasBlob(blob)).toBe(true);
    expect(gitHub.hasBlob("made-up")).toBe(false);
    expect(await gitHub.lines(blob)).toEqual(["two"]);
    expect(await gitHub.image(blob)).toBe(Buffer.from("two\n").toString("base64"));
    await expect(gitHub.lines("made-up")).rejects.toThrow("No diff has that version of a file");
    expect(await gitHub.iterations(key)).toMatchObject([{ id: 1, head }]);
    expect(await gitHub.threads(key)).toMatchObject([{ id: 41, path: "pay.ts", line: 1, iteration: 1 }]);
  });

  it("has the places a name in its code may be declared, once its code is here", async () => {
    const { gitHub, reading, pushed } = await reviewing();
    pushed("Add pay", { "pay.ts": "export function pay() {}\n" });
    expect(await gitHub.definitions(key, { name: "pay", path: "pay.ts" })).toEqual({ state: "no-clone" });
    reading.readCode = true;
    await gitHub.review(key)?.checkout();
    const found = await gitHub.definitions(key, { name: "pay", path: "pay.ts" });
    expect(found).toMatchObject({ state: "found", files: [{ path: "pay.ts" }] });
  });

  it("counts the files you viewed again after a push, before you open it", async () => {
    const { gitHub, listed, pushed } = await reviewing();
    const [file] = await gitHub.diff(key, null);
    await gitHub.markViewed(key, [{ path: "pay.ts", blob: file?.blob ?? null }], true);
    pushed("Add a test", { "pay.test.ts": "one\n" });
    await vi.waitFor(() => expect(listed()?.viewed).toEqual({ seen: 1, files: 2 }));
  });

  it("counts the files you viewed, also after the next launch", async () => {
    const { gitHub, listed, profile } = await reviewing();
    const [file] = await gitHub.diff(key, null);
    await gitHub.markViewed(key, [{ path: "pay.ts", blob: file?.blob ?? null }], true);
    expect(listed()?.viewed).toEqual({ seen: 1, files: 1 });
    const kept = new ViewedFiles(join(profile, "github", "pull-viewed.json"));
    await kept.load();
    expect(kept.of(key)).toEqual(gitHub.viewedFiles(key));
  });

  const aRead = { summary: "Pays by card.", order: [] };

  it("is read by Claude in a worktree of its own once it waits on you, and a review session is told what it said", async () => {
    const { gitHub, hosts, listed, head } = await reviewing({ readCode: true });
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
    expect(git(hosts[0]?.cwd ?? "", "rev-parse", "HEAD")).toBe(head);
    expect(hosts[0]?.sent[0]).toMatchObject({
      what: "Claude's first read",
      prompt: expect.stringContaining("- pay.ts (modified"),
    });
    expect(gitHub.reviewContext(key)).toBeNull();
    hosts[0]?.says(aRead);
    await vi.waitFor(() => expect(listed()?.firstRead).toMatchObject({ state: "read" }));
    expect(gitHub.reviewContext(key)).toContain("Pays by card.");
  });

  it("is read next once you show its review again", async () => {
    const { gitHub, hosts, listed, sync, dir, head } = await reviewing({ readCode: true });
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
    const seven = listed();
    for (const id of [8, 9]) git(dir, "update-ref", `refs/pull/${id}/head`, head);
    sync([seven, { ...seven, id: 8 }, { ...seven, id: 9 }]);
    gitHub.readNext({ ...key, id: 9 });
    hosts[0]?.says(aRead);
    await vi.waitFor(() => {
      const state = gitHub.state();
      const open = state.state === "on" ? (state.read?.open ?? []) : [];
      expect(open.map((p) => p.firstRead?.state)).toEqual(["read", "queued", "reading"]);
    });
  });

  it("isn't read, nor reviewed in a session, where Settings says no", async () => {
    const { gitHub, hosts, reading, listed } = await reviewing();
    expect(gitHub.review(key)).toBeNull();
    expect(() => gitHub.readAgain(key)).toThrow("Settings");
    await expect(gitHub.readPush(key, { from: 0, to: 1 })).rejects.toThrow("Settings");
    expect(() => gitHub.readYours(key)).toThrow("#7 isn't yours");
    Object.assign(reading, { readCode: true, neverRead: { "harbor/501": "harbor/web" } });
    gitHub.readSettingsChanged();
    expect(gitHub.mayRead(key)).toBe(false);
    expect(listed()?.firstRead).toBeNull();
    reading.neverRead = {};
    gitHub.readSettingsChanged();
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
  });

  it("says why Claude couldn't read it, and is read again when you ask", async () => {
    const { gitHub, hosts, listed, logged } = await reviewing({ readCode: true });
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
    hosts[0]?.emit("message", { type: "failed", error: "Claude is over its limit" });
    await vi.waitFor(() => expect(listed()?.firstRead).toMatchObject({ state: "failed" }));
    expect(logged).toEqual(["Claude's first read of pull request #7"]);
    gitHub.readAgain(key);
    await vi.waitFor(() => expect(hosts).toHaveLength(2));
  });

  it("is reviewed in a session in a worktree at its head, which no writing session may use", async () => {
    const { gitHub, reading, head } = await reviewing();
    reading.readCode = true;
    const session = gitHub.review(key);
    await session?.checkout();
    const cwd = session?.cwd ?? "";
    expect(git(cwd, "rev-parse", "HEAD")).toBe(head);
    expect(gitHub.isTeammates(cwd)).toBe(true);
    expect(gitHub.isTeammates(tmpdir())).toBe(false);
    expect(gitHub.reviewedIn(cwd)).toMatchObject({ key, pull: { title: "Pay by card" }, ended: null, synced: true });
  });

  it("is reviewed in no session when it is yours, and read once you open it", async () => {
    const { gitHub, hosts } = await reviewing({ readCode: true, group: "yours" });
    expect(() => gitHub.review(key)).toThrow("#7 is yours");
    expect(hosts).toEqual([]);
    gitHub.readYours(key);
    await vi.waitFor(() => expect(hosts).toHaveLength(1));
  });

  it("moves a review's worktree to a push, and says what it changed and which threads it answers", async () => {
    const { gitHub, hosts, reading, head, pushed } = await reviewing();
    reading.readCode = true;
    const session = gitHub.review(key);
    await session?.checkout();
    await gitHub.iterations(key);
    const next = pushed("Count twice", { "pay.ts": "three\n" });
    expect(gitHub.branchOf(key)).toEqual({ head: next, syncedAt: gitHub.readAt() });
    const told = gitHub.branchNews(key, head);
    const ofPush = () => hosts.find((h) => (h.sent[0] as { what: string }).what === "Claude's read of the push");
    await vi.waitFor(() => expect(ofPush()).toBeDefined());
    expect(git(session?.cwd ?? "", "rev-parse", "HEAD")).toBe(next);
    ofPush()?.says({
      summary: "Counts to three.",
      threads: [{ thread: 41, answered: "yes", note: "Said.", reply: "" }],
    });
    const news = await told;
    expect(news).toMatchObject({ head: next, push: { iteration: 2, answered: 1, threads: 1, by: "Jonas Berg" } });
    expect(newsOf(news?.text ?? "")).toEqual({
      title: "Push 2 came",
      said: "Counts to three.\n\nThe open threads:\n\n- pay.ts:1, answered: Said.",
    });
  });

  it("tells a review that opens again that its code is at the latest push, and reads only that one", async () => {
    const { gitHub, reading, head, pushed } = await reviewing();
    reading.readCode = true;
    await gitHub.iterations(key);
    const next = pushed("Count twice", { "pay.ts": "three\n" });
    const news = await gitHub.branchNews(key, null);
    expect(news).toMatchObject({ head: next, push: null, text: expect.stringContaining("#7 is open again") });
    expect(git(gitHub.review(key)?.cwd ?? "", "rev-parse", "HEAD")).toBe(next);
    await expect(gitHub.readPush(key, { from: 0, to: 1 })).rejects.toThrow("Claude reads only the latest push");
    expect(next).not.toBe(head);
  });

  it("has Claude read a push the list hasn't yet at that push's own code", async () => {
    const { gitHub, hosts, reading, unlisted } = await reviewing();
    reading.readCode = true;
    await gitHub.iterations(key);
    const next = unlisted("Count twice", { "pay.ts": "three\n" });
    const read = gitHub.readPush(key, { from: 1, to: 2 });
    const ofPush = () => hosts.find((h) => (h.sent[0] as { what: string }).what === "Claude's read of the push");
    await vi.waitFor(() => expect(ofPush()).toBeDefined());
    expect(git(ofPush()?.cwd ?? "", "rev-parse", "HEAD")).toBe(next);
    ofPush()?.says({ summary: "Counts to three.", threads: [] });
    await read;
  });

  it("is asked how it ended once it left the list, and that is kept", async () => {
    const { gitHub, profile, sync, now, reading } = await reviewing();
    reading.readCode = true;
    const cwd = gitHub.review(key)?.cwd ?? "";
    const pull = { ...key, repository: "web" };
    expect(await gitHub.endOf(pull)).toBeNull();
    sync([], ["GitHub left harbor/web out"]);
    expect(await gitHub.endOf(pull)).toBe("unsure");
    sync([]);
    expect(await gitHub.endOf(pull)).toBe("left");
    expect(gitHub.reviewedIn(cwd)).toMatchObject({ pull: null, ended: null });
    now.state = "MERGED";
    expect(await gitHub.endOf(pull)).toBe("completed");
    expect(gitHub.reviewedIn(cwd)?.ended).toBe("completed");
    expect(existsSync(join(profile, "github", "pull-ends.json"))).toBe(true);
  });
});
