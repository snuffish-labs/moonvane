import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  const came: number[][] = [];
  const failedMerges: string[] = [];
  const added: (readonly Discussion[])[] = [];
  const hosts: FakeHost[] = [];
  const reading = { readCode: false, readDiscussions: false, neverRead: {} as Record<string, string> };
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
    onMergeFailed: (why) => failedMerges.push(why),
    onComments: (added) => added.length > 0 && came.push(added.map((c) => c.comment)),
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
  return {
    gitHub,
    settings,
    children,
    child,
    say,
    told,
    added,
    logged,
    came,
    failedMerges,
    asked,
    fetched,
    hosts,
    reading,
  };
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
  expect(child().sent).toEqual([{ token: "made-up", tracked: web, opened: [] }]);
  await say(read("501", "501"));
  expect(gitHub.state()).toMatchObject({ read: { account, pulls: { "501": 2 } }, error: null });
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
  expect(asked).toHaveBeenCalledTimes(2);
});

it("opens a draft in a repository you don't track, reads again, and does neither while GitHub is off", async () => {
  const { gitHub, settings, child, say, fetched } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say(read("501"));
  const docs = { id: 777, name: "docs", owner: { login: "harbor" } };
  fetched.mockImplementation(async (url, init) => {
    if (url.endsWith("/docs")) return Response.json(docs);
    return Response.json(init?.method === "POST" ? { number: 518, node_id: "P518" } : []);
  });
  const ask = {
    organization: "harbor",
    repository: "docs",
    source: "typo",
    target: "main",
    title: "Typo",
    description: "",
  };
  const opened = { pull: { organization: "harbor", repositoryId: "777", id: 518 }, already: false };
  expect(await gitHub.openDraft(ask)).toEqual(opened);
  await vi.advanceTimersByTimeAsync(0);
  // GitHub's search doesn't have it for some minutes.
  expect(child().sent.at(-1)).toMatchObject({ opened: ["P518"] });
  expect(child().sent).toHaveLength(2);
  settings.gitHub = false;
  gitHub.follow();
  fetched.mockClear();
  await expect(gitHub.openDraft(ask)).rejects.toThrow("Turn it on in Settings");
  expect(fetched).not.toHaveBeenCalled();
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
    ...{ readSettings: () => ({ readCode: false, readDiscussions: false, neverRead: {} }), reviewFolders: () => [] },
    forkHost: () => new FakeHost("") as unknown as HostProcess,
    ...{ settings: () => settings, token: async () => "made-up", fetch, onChange: () => undefined },
    onComments: () => undefined,
    onMergeFailed: () => undefined,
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

  it("leaves a mention on your own open pull request to its new comments", async () => {
    const { gitHub, say, added } = made({ gitHub: true, tracked: web }, undefined, folder());
    const start = Date.now();
    gitHub.follow();
    await say({ type: "ready" });
    const on = (id: number, group: string) => ({
      ...{ organization: "harbor", repositoryId: "501", id, group, repository: "web", host: "github" },
      ...{ author: { id: "mira", name: "Mira" }, comments: { open: 0, yours: { answered: 0, all: 0 } } },
    });
    const pull = { type: "Pull request", pull: true };
    const found = [7, 8, 9].map((id) => discussion(id, start + 1, pull));
    await say({ ...having([...found, discussion(10, start + 1)]), pulls: [on(7, "yours"), on(8, "waiting")] });
    expect(here(gitHub).discussions.map((d) => d.id)).toEqual([8, 9, 10]);
    expect(added.flat().map((d) => d.id)).toEqual([8, 9, 10]);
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
  async function reviewing({ readCode = false, group = "waiting", extra = {} } = {}) {
    vi.useRealTimers();
    const { dir, base, push, land, fork } = origin();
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
      ...extra,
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
    return { ...made7, profile, dir, land, fork, head: first, listed, sync, pushed, unlisted, now };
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
    await expect(gitHub.suggest(key)).rejects.toThrow("#7 isn't yours");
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

  it("gets your review, unless a push came that you haven't been told of or the CLI is someone else's now", async () => {
    const { gitHub, head, fetched, unlisted } = await reviewing();
    const answer = fetched.getMockImplementation();
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    let login = "sam-l";
    fetched.mockImplementation(async (url, init?: RequestInit) => {
      const path = String(url).replace("https://api.github.com/", "");
      if (path === "user") return Response.json({ ...account, id: login === "sam-l" ? account.id : 99, login });
      if (path === "graphql") return answer?.(url, init) ?? Response.json({});
      if (init?.method === "GET") return Response.json([]);
      sent.push({ url: path, body: JSON.parse(String(init?.body)) });
      return Response.json({ id: 9 });
    });
    await gitHub.iterations(key);
    const comment = { path: "pay.ts", line: 1, removed: false, text: "Why two?", head };
    const review = { comments: [comment], settles: [], vote: "approve" as const, read: head };
    const next = unlisted("Ship it", { "ship.ts": "two\n" });
    const told = await gitHub.post(key, review);
    expect(told).toMatchObject({ posted: 0, newer: { head: next, commits: ["Ship it"], landings: [{ line: 1 }] } });
    expect(sent).toEqual([]);
    login = "mira";
    await expect(gitHub.post(key, { ...review, seen: next })).rejects.toThrow("signed in as mira now");
    login = "sam-l";
    expect(await gitHub.post(key, { ...review, seen: next })).toMatchObject({ posted: 1, error: null });
    expect(sent).toMatchObject([
      { url: "repos/harbor/web/pulls/7/reviews", body: { commit_id: head, comments: [{ line: 1, body: "Why two?" }] } },
    ]);
    // The window's drafts still have it until they are put away.
    expect(await gitHub.postedReviews()).toMatchObject([{ comments: [{ text: "Why two?" }], unsure: null }]);
    await gitHub.postedPutAway();
    expect(await gitHub.postedReviews()).toEqual([]);
  });

  it("gets your comments with no verdict once it no longer asks you, while it is open and you are who began", async () => {
    const { gitHub, head, fetched, unlisted, sync, listed, now } = await reviewing();
    await gitHub.iterations(key);
    const answer = fetched.getMockImplementation();
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    fetched.mockImplementation(async (url, init?: RequestInit) => {
      const path = String(url).replace("https://api.github.com/", "");
      if (path === "user") return Response.json(account);
      if (path === "graphql") return answer?.(url, init) ?? Response.json({});
      if (init?.method === "GET") return Response.json([]);
      // It is listed again while the replies go, but the window hears of it only once they are out.
      if (path.endsWith("/replies")) {
        sync();
        expect(listed()).toBeUndefined();
      }
      sent.push({ url: path, body: JSON.parse(String(init?.body)) });
      return Response.json({ id: 9 });
    });
    const comment = { path: "pay.ts", line: 1, removed: false, text: "Why two?", head };
    const reply = { path: "pay.ts", line: 1, removed: false, text: "Agreed.", thread: 41 };
    const drafts = { comments: [comment, reply], settles: [] };
    const left = { ...key, repository: "web", source: "pay", me: "sam-l" };
    await expect(gitHub.postLeft(left, drafts)).rejects.toThrow("#7 asks you for a review again");
    sync([]);
    expect((await gitHub.leftThreads(left)).map((t) => t.id)).toEqual([41]);
    await expect(gitHub.postLeft({ ...left, me: "mira" }, drafts)).rejects.toThrow("someone else than this review");
    const { head: _, ...unplaced } = comment;
    await expect(gitHub.postLeft(left, { ...drafts, comments: [unplaced] })).rejects.toThrow("which push");
    const next = unlisted("Ship it", { "ship.ts": "two\n" });
    expect(await gitHub.postLeft(left, drafts)).toMatchObject({
      ...{ posted: 0, newer: { head: next, landings: [{ line: 1 }, { line: 1 }] } },
    });
    now.state = "MERGED";
    await expect(gitHub.postLeft(left, { ...drafts, seen: next })).rejects.toThrow("#7 isn't open any more");
    expect(sent).toEqual([]);
    now.state = "OPEN";
    const both = [gitHub.postLeft(left, { ...drafts, seen: next }), gitHub.postLeft(left, { ...drafts, seen: next })];
    const [first, second] = await Promise.allSettled(both);
    expect(first).toMatchObject({ value: { posted: 2, error: null } });
    expect(second).toMatchObject({ reason: { message: "Your drafts on #7 are being posted already" } });
    expect(sent).toMatchObject([
      { url: "repos/harbor/web/pulls/7/reviews", body: { event: "COMMENT", comments: [{ body: "Why two?" }] } },
      { url: "repos/harbor/web/pulls/7/comments/41/replies", body: { body: "Agreed." } },
    ]);
    expect(await gitHub.postedReviews()).toMatchObject([{ comments: [comment, reply], unsure: null, voteless: true }]);
    expect(listed()).toMatchObject({ id: 7 });
  });

  it("says first which leftover comments go in the review's own text, and asks nothing once GitHub is off", async () => {
    const { gitHub, head, fetched, sync, settings } = await reviewing();
    await gitHub.iterations(key);
    sync([]);
    const answer = fetched.getMockImplementation();
    const sent: unknown[] = [];
    fetched.mockImplementation(async (url, init?: RequestInit) => {
      if (String(url).endsWith("/user")) return Response.json(account);
      if (String(url).endsWith("/graphql")) return answer?.(url, init) ?? Response.json({});
      if (init?.method !== "GET") sent.push(JSON.parse(String(init?.body)));
      return Response.json(init?.method === "GET" ? [] : { id: 9 });
    });
    const left = { ...key, repository: "web", source: "pay", me: "sam-l" };
    const far = { path: "elsewhere.ts", line: 90, removed: false, text: "And here?", head };
    const drafts = { comments: [far], settles: [] };
    expect(await gitHub.postLeft(left, drafts)).toMatchObject({ posted: 0, error: null, aside: { head, quoted: 1 } });
    expect(sent).toEqual([]);
    expect(await gitHub.postLeft(left, { ...drafts, seen: head })).toMatchObject({ posted: 1, error: null });
    expect(sent).toMatchObject([{ event: "COMMENT", body: expect.stringContaining("And here?") }]);
    settings.gitHub = false;
    gitHub.follow();
    fetched.mockClear();
    await expect(gitHub.leftThreads(left)).rejects.toThrow("GitHub is turned off in Settings");
    await expect(gitHub.postLeft(left, drafts)).rejects.toThrow("GitHub is turned off in Settings");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("finds a review that got no answer by the login you have now, and waits when GitHub asks to", async () => {
    const { gitHub, head, fetched, child } = await reviewing();
    const answer = fetched.getMockImplementation();
    const reviews: object[] = [];
    fetched.mockImplementation(async (url, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith("/user")) return Response.json({ ...account, login: "sam-lee" });
      if (path.endsWith("/graphql")) return answer?.(url, init) ?? Response.json({});
      if (init?.method === "GET") return Response.json(reviews);
      if (path.endsWith("/replies"))
        return Response.json({ message: "Slow down" }, { status: 403, headers: { "Retry-After": "60" } });
      reviews.push({ id: 9, user: { login: "sam-lee" }, state: "APPROVED" });
      throw new TypeError("fetch failed");
    });
    const comment = { path: "pay.ts", line: 1, removed: false, text: "Why two?", head };
    const reply = { path: "pay.ts", line: 1, removed: false, text: "Agreed.", thread: 41 };
    const review = { comments: [comment, reply], settles: [], vote: "approve" as const, read: head };
    expect(await gitHub.post(key, review)).toMatchObject({ posted: 1, voted: true, unsure: false });
    await expect(gitHub.post(key, review)).rejects.toThrow("asks MoonVane to wait");
    // The sync waits too, so nothing but the question at the start was asked.
    expect(child().sent).toHaveLength(1);
  });

  it("takes only comments when it is yours", async () => {
    const { gitHub } = await reviewing({ group: "yours" });
    const review = { comments: [], settles: [], vote: "approve" as const };
    await expect(gitHub.post(key, review)).rejects.toThrow("only comments on your own");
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
    expect(await gitHub.isOver(pull)).toBe(false);
    expect(gitHub.reviewedIn(cwd)).toMatchObject({ pull: null, ended: null });
    now.state = "MERGED";
    expect(await gitHub.isOver(pull)).toBe(true);
    // Another repository being left out says nothing of this one.
    sync([], ["GitHub left harbor/docs out"]);
    expect(await gitHub.endedOf(pull)).toEqual({ end: "completed", head: now.head });
    expect(gitHub.reviewedIn(cwd)?.ended).toBe("completed");
    expect(existsSync(join(profile, "github", "pull-ends.json"))).toBe(true);
  });

  describe("of your own", () => {
    const own = { author: { id: "sam-l", name: "Sam Lind" }, reviewers: [{ id: "mira", name: "Mira Holm" }] };
    const working = (extra = {}) => reviewing({ group: "yours", extra: { ...own, ...extra } });

    type Said = { id: number; by: string; body: string };
    const nodeOf = (said: Said[], i: number) => ({
      ...{ id: `T${i}`, isResolved: false, path: "pay.ts", line: 1 },
      comments: {
        nodes: said.map(({ id, by, body }) => {
          const at = "2026-12-20T09:00:00Z";
          return { fullDatabaseId: String(id), body, createdAt: at, author: { login: by }, originalCommit: null };
        }),
      },
    });
    const wholeOf = ({ id, by, body, bot }: Said & { bot?: true }) => ({
      ...{ fullDatabaseId: String(id), body, createdAt: `2026-12-20T10:00:${id}Z` },
      author: { __typename: bot ? "Bot" : "User", login: by },
    });
    const mira = { id: 99, login: "mira", name: "Mira Holm" };
    /** The reviewers' threads as GitHub has them now, beside what is asked of it: the writes are kept in `sent`. */
    function threadsOf({ fetched }: Awaited<ReturnType<typeof reviewing>>) {
      const answer = fetched.getMockImplementation();
      const now = { threads: [] as Said[][], whole: [] as (Said & { bot?: true })[], who: account, down: false };
      const sent: { url: string; body: Record<string, unknown> }[] = [];
      const listOf = (query: string) => {
        if (now.down) throw new TypeError("GitHub is down");
        const whole = query.includes(" comments(first: 100, after") ? now.whole.map(wholeOf) : [];
        const nodes = query.includes("reviewThreads(") ? now.threads.map(nodeOf) : whole;
        return Response.json({ data: { repository: { pullRequest: { list: { nodes } } } } });
      };
      fetched.mockImplementation(async (url, init?: RequestInit) => {
        const path = url.replace("https://api.github.com/", "");
        if (path === "user") return Response.json(now.who);
        const body = JSON.parse(String(init?.body));
        if (path !== "graphql" || body.query.startsWith("mutation")) {
          sent.push({ url: path, body: body.variables ?? body });
          return Response.json({ data: { resolveReviewThread: { thread: { isResolved: true } } } });
        }
        return body.query.includes("list:") ? listOf(body.query) : (answer?.(url, init) ?? Response.json({}));
      });
      return Object.assign(now, { sent });
    }

    it("is worked on, answered and asked about only when it is yours", async () => {
      const { gitHub } = await reviewing();
      const reply = { thread: 41, text: "Done.", resolve: true };
      expect(() => gitHub.own(key)).toThrow("#7 isn't yours");
      for (const op of [
        () => gitHub.target(key),
        () => gitHub.fixState(key),
        () => gitHub.bringIn(key),
        () => gitHub.push(key, "a".repeat(40)),
        () => gitHub.reply(key, reply),
        () => gitHub.setWaiting(key, true),
        () => gitHub.markReady(key),
        () => gitHub.merge(key, { head: "a".repeat(40), way: "squash", deleteBranch: false }),
        () => gitHub.suggest(key),
        () => gitHub.seen(key),
      ])
        await expect(op()).rejects.toThrow("#7 isn't yours");
    });

    it("is worked on in no session where Settings says Claude reads no code", async () => {
      const { gitHub } = await working();
      expect(gitHub.own(key)).toBeNull();
      await expect(gitHub.suggest(key)).rejects.toThrow("Settings");
      await expect(gitHub.target(key)).rejects.toThrow("Settings");
    });

    it("has its fixes pushed to the fork that has its branch, and the target brought in from where it goes", async () => {
      const t = await working({ fork: "sam-l/web" });
      const { gitHub, reading, head, land, fork, dir } = t;
      const now = threadsOf(t);
      reading.readCode = true;
      const copy = fork(head);
      const tree = (await gitHub.own(key)?.checkout()) ?? "";
      expect(git(tree, "rev-parse", "HEAD")).toBe(head);
      const main = land({ "ship.ts": "two\n" });
      const ref = await gitHub.target(key);
      expect(git(tree, "rev-parse", ref)).toBe(main);
      git(tree, "merge", "--quiet", "--no-edit", ref);
      expect(await gitHub.fixState(key)).toMatchObject({ behind: 0 });
      expect(await gitHub.unpushed(key)).toMatchObject({ commits: 1 });
      const fixed = git(tree, "rev-parse", "HEAD");
      now.who = mira;
      await expect(gitHub.push(key, fixed)).rejects.toThrow("signed in as mira now");
      expect(git(copy, "rev-parse", "pay")).toBe(head);
      now.who = account;
      await gitHub.push(key, fixed);
      expect(git(copy, "rev-parse", "pay")).toBe(fixed);
      expect(git(dir, "branch", "--list", "pay")).toBe("");
    });

    it("says that nothing can be pushed once its fork is deleted", async () => {
      const { gitHub, reading } = await working({ fork: null });
      reading.readCode = true;
      await expect(gitHub.own(key)?.checkout()).rejects.toThrow("The fork that had pay is deleted");
    });

    it("tells of commits from elsewhere, brings them in, and refuses a push over them", async () => {
      for (const who of ["AUTHOR", "COMMITTER"]) {
        vi.stubEnv(`GIT_${who}_NAME`, "Sam Lind");
        vi.stubEnv(`GIT_${who}_EMAIL`, "sam@example.com");
      }
      const t = await working({ fork: "sam-l/web" });
      const { gitHub, reading, head, fork } = t;
      threadsOf(t);
      reading.readCode = true;
      const copy = fork(head);
      const tree = (await gitHub.own(key)?.checkout()) ?? "";
      writeFileSync(join(tree, "ship.ts"), "fixed\n");
      git(tree, "commit", "--quiet", "-am", "Fix it");
      const elsewhere = mkdtempSync(join(tmpdir(), "gh-elsewhere-"));
      git(elsewhere, "clone", "--quiet", "--branch", "pay", copy, ".");
      writeFileSync(join(elsewhere, "say.ts"), "one\n");
      git(elsewhere, "add", ".");
      git(elsewhere, "commit", "--quiet", "-m", "Say so");
      git(elsewhere, "push", "--quiet", "origin", "pay");
      expect(await gitHub.fixState(key)).toMatchObject({ behind: 1 });
      await expect(gitHub.push(key, git(tree, "rev-parse", "HEAD"))).rejects.toThrow("pay moved on GitHub since");
      await gitHub.bringIn(key);
      expect(existsSync(join(tree, "say.ts"))).toBe(true);
    });

    it("gets your reply, which resolves the thread, and your ask for a new look", async () => {
      const t = await working();
      const now = threadsOf(t);
      now.threads = [[{ id: 41, by: "mira", body: "Why?" }]];
      await t.gitHub.reply(key, { thread: 41, text: "Done.", resolve: true });
      await t.gitHub.setWaiting(key, true);
      expect(now.sent).toEqual([
        { url: "repos/harbor/web/pulls/7/comments/41/replies", body: { body: "Done." } },
        { url: "graphql", body: { thread: "T0" } },
        { url: "repos/harbor/web/issues/7/labels", body: { labels: ["Waiting for Reviewer"] } },
      ]);
      now.who = mira;
      await expect(t.gitHub.reply(key, { thread: 41, text: "Done.", resolve: false })).rejects.toThrow("as mira now");
      expect(now.sent).toHaveLength(3);
    });

    it("is merged once at a time, and its row says it is in the merge queue before the next read does", async () => {
      const merging = { ways: ["squash"], first: "squash", deletesBranch: true, queue: { state: "out" } };
      const { gitHub, fetched, head } = await working({ merging });
      let finish = () => {};
      const answered = new Promise<void>((resolve) => {
        finish = resolve;
      });
      fetched.mockImplementation(async (url, init) => {
        if (url.endsWith("/user")) return Response.json(account);
        if (init?.method !== "PUT") return Response.json({ state: "open", merged: false, head: { sha: head } });
        await answered;
        return Response.json({ status: "enqueued", details: { message: "" } }, { status: 202 });
      });
      const ask = { head, way: null, deleteBranch: false };
      const merged = gitHub.merge(key, ask);
      await expect(gitHub.merge(key, ask)).rejects.toThrow("#7 is being merged already");
      finish();
      expect(await merged).toBe("queued");
      const queue = { state: "in", place: null };
      expect(gitHub.state()).toMatchObject({ read: { open: [{ id: 7, merging: { queue } }] } });
    });

    it("says a merge is sent while GitHub is still at it, and why once it comes to nothing", async () => {
      const merging = { ways: ["squash"], first: "squash", deletesBranch: true, queue: null };
      const { gitHub, fetched, head, failedMerges } = await working({ merging });
      let status: object = { status: "pending", details: { uuid: "u1" } };
      fetched.mockImplementation(async (url, init) => {
        if (url.endsWith("/user")) return Response.json(account);
        if (init?.method === "PUT" || url.includes("/merge-async/")) return Response.json(status, { status: 202 });
        return Response.json({ state: "open", merged: false, head: { sha: head } });
      });
      vi.useFakeTimers();
      const ask = { head, way: "squash" as const, deleteBranch: false };
      const merged = gitHub.merge(key, ask);
      const sent = () => {
        const state = gitHub.state();
        return state.state === "on" && state.read?.open[0]?.merging?.sent;
      };
      // Each try takes the clock on by more than its own time.
      const soon = (check: () => void) =>
        vi.waitFor(() => {
          vi.advanceTimersByTime(1000);
          check();
        });
      await soon(() => expect(sent()).toBe(true));
      expect(await merged).toBe("merging");
      await expect(gitHub.merge(key, ask)).rejects.toThrow("#7 is being merged already");
      expect(failedMerges).toEqual([]);
      status = { status: "failed", details: { message: "A required check failed" } };
      await soon(() => expect(failedMerges).toHaveLength(1));
      expect(failedMerges).toEqual([expect.stringContaining("A required check failed. #7 wasn't merged.")]);
      expect(sent()).toBeUndefined();
      // Merged, it isn't offered again, though its branch is still there: the branch has no such commit here.
      status = { status: "pending", details: { uuid: "u2" } };
      void gitHub.merge(key, { ...ask, deleteBranch: true });
      await soon(() => expect(sent()).toBe(true));
      status = { status: "merged", details: {} };
      await soon(() => expect(failedMerges).toHaveLength(2));
      expect(failedMerges[1]).toContain("#7 is merged, but its branch");
      expect(sent()).toBe(true);
    });

    it("has Claude suggest a next step for each reviewer's open thread, asked again once one is answered", async () => {
      const t = await working();
      const { gitHub, hosts, reading } = t;
      const now = threadsOf(t);
      reading.readCode = true;
      now.threads = [[{ id: 40, by: "sam-l", body: "Look here first." }]];
      expect(await gitHub.suggest(key)).toEqual([]);
      const question = [{ id: 41, by: "review-bot", body: "Why two?" }];
      now.threads.push(question);
      const step = { thread: 41, step: "answer", why: "Say why.", reply: "For cards." };
      const asked = gitHub.suggest(key);
      await vi.waitFor(() => expect(hosts).toHaveLength(1));
      const prompt = JSON.stringify(hosts[0]?.sent[0]);
      expect(prompt).toContain("Why two?");
      expect(prompt).not.toContain("Look here first.");
      hosts[0]?.says({ suggestions: [step] });
      expect(await asked).toMatchObject([{ thread: 41 }]);
      await gitHub.suggest(key);
      expect(hosts).toHaveLength(1);
      question.push({ id: 42, by: "sam-l", body: "For cards." });
      void gitHub.suggest(key);
      await vi.waitFor(() => expect(hosts).toHaveLength(2));
      hosts[1]?.says({ suggestions: [] });
    });

    it("has Claude suggest a step for a person's comment on the whole pull request, until you wrote after it", async () => {
      const t = await working();
      const now = threadsOf(t);
      t.reading.readCode = true;
      now.whole = [{ id: 10, by: "mira", body: "Old question?" }];
      now.whole.push({ id: 11, by: "sam-l", body: "Yes." });
      now.whole.push({ id: 12, by: "size-bot", body: "2 kB more.", bot: true });
      expect(await t.gitHub.suggest(key)).toEqual([]);
      now.whole.push({ id: 13, by: "mira", body: "And in Safari?" });
      void t.gitHub.suggest(key);
      await vi.waitFor(() => expect(t.hosts).toHaveLength(1));
      const prompt = JSON.stringify(t.hosts[0]?.sent[0]);
      expect(prompt).toContain("And in Safari?");
      expect(prompt).not.toMatch(/Old question|2 kB/);
      t.hosts[0]?.says({ suggestions: [] });
    });

    it("brings its reviewers' new comments to Needs you, until you open it", async () => {
      const t = await working();
      const { gitHub, came, sync, profile } = t;
      const now = threadsOf(t);
      const thread = [{ id: 41, by: "mira", body: "Why?" }];
      now.threads = [thread];
      const kept = join(profile, "github", "pull-comments.json");
      // What it had when it was first read counts as seen.
      sync();
      await vi.waitFor(() => expect(readFileSync(kept, "utf8")).toContain("41"));
      expect(gitHub.comments()).toEqual([]);
      thread.push({ id: 42, by: "review-bot", body: "And this?" }, { id: 43, by: "sam-l", body: "Done." });
      sync();
      await vi.waitFor(() => expect(came).toEqual([[42]]));
      expect(gitHub.comments()).toMatchObject([{ pull: 7, thread: 41, comment: 42, text: "And this?" }]);
      now.down = true;
      sync();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(gitHub.comments()).toHaveLength(1);
      now.down = false;
      // GitHub left its repository out, and has it again.
      sync([], ["harbor asks you to sign on again"]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(gitHub.comments()).toHaveLength(1);
      sync();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([gitHub.comments().length, came]).toEqual([1, [[42]]]);
      await gitHub.seen(key);
      expect(gitHub.comments()).toEqual([]);
      sync();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([gitHub.comments(), came]).toEqual([[], [[42]]]);
    });
  });
});
