import { describe, expect, it } from "vitest";
import { RateLimited } from "../../src/api/ask.js";
import { readPulls } from "../../src/pulls/pulls.js";

const WEB = { "501": "harbor/web" };
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const by = (login: string, name: string | null = null) => ({ login, name });
const list = (...nodes: unknown[]) => ({ nodes });
const passed = { __typename: "CheckRun", id: "c1", name: "test", status: "COMPLETED", conclusion: "SUCCESS" };
const checks = (...contexts: unknown[]) => list({ commit: { statusCheckRollup: { contexts: list(...contexts) } } });

const pull = (number: number, extra: object = {}) => ({
  id: `P${number}`,
  number,
  title: `Pull ${number}`,
  body: "Why.",
  url: `https://github.com/harbor/web/pull/${number}`,
  createdAt: `2026-12-0${number}T09:00:00Z`,
  isDraft: false,
  mergeable: "MERGEABLE",
  state: "OPEN",
  headRefName: "feature/pay",
  headRefOid: HEAD,
  baseRefName: "main",
  additions: 3,
  deletions: 1,
  changedFiles: 2,
  author: by("jonas", "Jonas Berg"),
  repository: { databaseId: 501, name: "web", owner: { login: "harbor" } },
  labels: list(),
  closingIssuesReferences: list(),
  reviewRequests: list(),
  latestReviews: list(),
  latestOpinionatedReviews: list(),
  reviewThreads: list(),
  commits: checks(),
  ...extra,
});
type Made = ReturnType<typeof pull>;

/** GitHub standing in: `where` says which search finds a pull request, by its number, and in which repository. */
function github(pulls: Made[], where: Record<string, [number, number?][]> = {}) {
  const asked: { query: string; variables: Record<string, unknown> }[] = [];
  const found = { "review-requested:@me": pulls.map((p): [number, number?] => [p.number]), ...where };
  const get = (async (url: string, init: RequestInit) => {
    if (url.includes("/user/teams")) return Response.json([{ slug: "pay", organization: { login: "harbor" } }]);
    const ask = JSON.parse(String(init.body));
    if (ask.query.includes("repository(owner")) return Response.json({ data: { at0: { databaseId: 501 } } });
    asked.push(ask);
    if (ask.variables.ids) {
      const nodes = ask.variables.ids.map((id: string) => pulls.find((p) => `P${p.number}` === id) ?? null);
      return Response.json({ data: { nodes } });
    }
    const all = Object.entries(found).find(([words]) => ask.variables.search.endsWith(words))?.[1] ?? [];
    // One on each page, so every page has to be asked for.
    const at = Number(ask.variables.after ?? 0);
    const one = all[at];
    const nodes = one ? [{ id: `P${one[0]}`, repository: { databaseId: one[1] ?? 501 } }] : [];
    const pageInfo = { hasNextPage: at + 1 < all.length, endCursor: String(at + 1) };
    return Response.json({ data: { search: { pageInfo, nodes } } });
  }) as unknown as typeof fetch;
  return { asked, get };
}
const read = async (pulls: Made[], where?: Record<string, [number, number?][]>) =>
  (await readPulls(WEB, "sam-l", "made-up", github(pulls, where).get)).pulls;
const one = async (extra: object) => (await read([pull(1, extra)]))[0];

describe("your pull requests on GitHub", () => {
  it("say which fork has their branch, and whether it is there still", async () => {
    expect(await one({})).not.toHaveProperty("fork");
    const fork = { isCrossRepository: true, headRepository: { nameWithOwner: "sam-l/web" } };
    expect(await one(fork)).toMatchObject({ fork: "sam-l/web" });
    expect(await one({ ...fork, headRepository: null })).toMatchObject({ fork: null });
    const { pulls, missing } = await readPulls(
      WEB,
      "sam-l",
      "made-up",
      github([pull(1, { ...fork, headRepository: { nameWithOwner: "sam-l/../web?x" } })]).get,
    );
    expect([pulls, missing]).toEqual([[], [expect.stringContaining("isn't one")]]);
  });

  it("say which of their reviewers is a bot", async () => {
    const latest = (...of: [string, string][]) =>
      list(...of.map(([login, __typename]) => ({ state: "COMMENTED", author: { ...by(login), __typename } })));
    const found = await one({ latestReviews: latest(["review-bot", "Bot"], ["mira", "User"]) });
    expect(found?.reviewers.map((r) => [r.id, r.bot])).toEqual([
      ["review-bot", true],
      ["mira", undefined],
    ]);
  });

  it("are those of every search and page in the repositories you track, each once, newest first", async () => {
    const { asked, get } = github([pull(1), pull(2), pull(3), pull(4)], {
      "author:@me": [[1], [3, 777]],
      "review-requested:@me": [[2], [1]],
      "reviewed-by:@me": [[4]],
    });
    const { pulls, missing } = await readPulls(WEB, "sam-l", "made-up", get);
    expect(pulls.map((p) => p.id)).toEqual([4, 2, 1]);
    expect(missing).toEqual([]);
    // What is in a repository you don't track isn't read further.
    expect(asked.at(-1)?.variables.ids).not.toContain("P3");
  });

  it("has one you just opened before the search finds it, only from you and a repository you track", async () => {
    const mine = { author: by("sam-l") };
    const elsewhere = { repository: { databaseId: 777, name: "docs", owner: { login: "harbor" } } };
    const { get } = github(
      [pull(1, mine), pull(2), pull(3, { ...mine, ...elsewhere }), pull(4, { ...mine, state: "MERGED" })],
      {
        "review-requested:@me": [],
      },
    );
    const { pulls } = await readPulls(WEB, "sam-l", "made-up", get, ["P1", "P2", "P3", "P4"]);
    expect(pulls.map((p) => [p.id, p.group])).toEqual([[1, "yours"]]);
  });

  it("asks GitHub nothing while you track no repository", async () => {
    const { asked, get } = github([pull(1)]);
    expect(await readPulls({}, "sam-l", "made-up", get)).toEqual({ tracked: [], pulls: [], missing: [] });
    expect(asked).toEqual([]);
  });

  it("say how each may be merged, and where it stands with the merge queue", async () => {
    const repository = (extra: object) => ({ databaseId: 501, name: "web", owner: { login: "harbor" }, ...extra });
    const ways = { squashMergeAllowed: true, rebaseMergeAllowed: true, viewerDefaultMergeMethod: "REBASE" };
    const plain = await one({ repository: repository({ ...ways, deleteBranchOnMerge: true }) });
    expect(plain?.merging).toEqual({ ways: ["squash", "rebase"], first: "rebase", deletesBranch: true, queue: null });
    // What you used last may not be allowed any more.
    const gone = await one({ repository: repository({ ...ways, viewerDefaultMergeMethod: "MERGE" }) });
    expect(gone?.merging).toMatchObject({ first: "squash", deletesBranch: false });

    const cannot = async (viewerPermission: string | null) =>
      (await one({ repository: repository({ ...ways, viewerPermission }) }))?.merging?.cannot;
    expect(await Promise.all(["READ", "TRIAGE", "WRITE", "MAINTAIN", "ADMIN", null].map(cannot))).toEqual([
      ...[true, true],
      ...[undefined, undefined, undefined, undefined],
    ]);

    const queueOf = async (extra: object) => (await one({ isMergeQueueEnabled: true, ...extra }))?.merging?.queue;
    expect(await queueOf({})).toEqual({ state: "out" });
    expect(await queueOf({ mergeQueueEntry: { position: 2 } })).toEqual({ state: "in", place: 2 });
    const thrown = (reason: string | null) =>
      queueOf({ timelineItems: list({ __typename: "RemovedFromMergeQueueEvent", reason }) });
    expect(await thrown("failed_checks")).toEqual({ state: "thrown", why: "checks failed" });
    expect(await thrown("MERGE_CONFLICT")).toEqual({ state: "thrown", why: "merge conflict" });
    expect(await thrown(null)).toEqual({ state: "thrown", why: null });
    // A push since, or a new try, is what counts.
    expect(await queueOf({ timelineItems: list({ __typename: "PullRequestCommit" }) })).toEqual({ state: "out" });
  });

  it("leaves out one merged since the search was made", async () => {
    expect(await read([pull(1, { state: "MERGED" })])).toEqual([]);
  });

  it("carries what the list shows", async () => {
    const it = await one({
      isDraft: true,
      mergeable: "CONFLICTING",
      labels: list({ name: "payments" }),
      closingIssuesReferences: list({
        number: 12,
        title: "Cards fail",
        url: "https://github.com/harbor/web/issues/12",
      }),
    });
    expect(it).toMatchObject({
      host: "github",
      organization: "harbor",
      repository: "web",
      repositoryId: "501",
      author: { id: "jonas", name: "Jonas Berg" },
      draft: true,
      conflicts: true,
      head: HEAD,
      stats: { files: 2, added: 3, removed: 1 },
      tags: ["payments"],
      about: {
        description: "Why.",
        workItems: [{ id: 12, title: "Cards fail", url: "https://github.com/harbor/web/issues/12" }],
      },
    });
  });

  it("doesn't count its author, who answered in a thread, as a reviewer", async () => {
    const answered = { state: "COMMENTED", commit: { oid: HEAD }, author: by("jonas") };
    expect((await one({ latestReviews: list(answered) }))?.reviewers).toEqual([]);
  });

  it("says whether its branch needs a review, and has it", async () => {
    const needs = async (reviewDecision: string | null) => {
      const checks = (await one({ reviewDecision }))?.checks;
      if (!checks || "error" in checks) throw new Error("its checks are read");
      return [checks.list.filter((c) => c.about === "votes").map((c) => c.state), checks.policies];
    };
    expect(await needs(null)).toEqual([[], { passed: 0, required: 0 }]);
    expect(await needs("APPROVED")).toEqual([["passed"], { passed: 1, required: 1 }]);
    expect(await needs("REVIEW_REQUIRED")).toEqual([["running"], { passed: 0, required: 1 }]);
  });

  it("doesn't wait for one who reviewed it with only a comment", async () => {
    const reviews = [{ state: "COMMENTED", commit: { oid: HEAD }, author: by("mira") }];
    expect((await one({ latestReviews: list(...reviews) }))?.reviewers).toMatchObject([{ id: "mira", declined: true }]);
  });

  it("knows an author whose account is gone as ghost", async () => {
    expect((await one({ author: null }))?.author).toEqual({ id: "ghost", name: "ghost" });
  });

  it.each([
    ["a branch that git would read as something else", { headRefName: "--upload-pack=x" }],
    ["a commit that isn't one", { headRefOid: "HEAD" }],
    [
      "an owner that would leave the clones folder",
      { repository: { databaseId: 1, name: "web", owner: { login: ".." } } },
    ],
  ])("leaves out one with %s, says so, and lists the others", async (_what, extra) => {
    const { pulls, missing } = await readPulls(WEB, "sam-l", "made-up", github([pull(1, extra), pull(2)]).get);
    expect(pulls.map((p) => p.id)).toEqual([2]);
    expect(missing).toEqual([
      expect.stringMatching(/^https:\/\/github.com\/harbor\/web\/pull\/1 can't be read\. GitHub sent/),
    ]);
  });
});

describe("what a pull request on GitHub asks of you", () => {
  const you = { asCodeOwner: false, requestedReviewer: by("sam-l") };
  const team = { asCodeOwner: true, requestedReviewer: { combinedSlug: "harbor/pay", name: "Pay" } };
  const reviewed = (state: string, oid: string) => ({ state, commit: { oid }, author: by("sam-l") });
  const place = async (extra: object) => {
    const p = await one(extra);
    return [p?.group, p?.askedAs];
  };

  it("is a review while you or your team is asked, also asked again after one", async () => {
    expect(await place({ reviewRequests: list(you) })).toEqual(["waiting", "sam-l"]);
    expect(await place({ reviewRequests: list(team) })).toEqual(["waiting", "harbor/pay"]);
    const before = { latestReviews: list(reviewed("APPROVED", HEAD)) };
    expect(await place({ ...before, reviewRequests: list(you) })).toEqual(["waiting", "sam-l"]);
  });

  it("is a review when your team is asked again, and names your team among those asked", async () => {
    const other = { asCodeOwner: false, requestedReviewer: { combinedSlug: "harbor/docs", name: "Docs" } };
    const again = { latestReviews: list(reviewed("COMMENTED", HEAD)), reviewRequests: list(other, team) };
    expect(await place(again)).toEqual(["waiting", "harbor/pay"]);
    // Asked of a team you aren't in, and found only since you reviewed it.
    const reviewedOnly = { "review-requested:@me": [], "reviewed-by:@me": [[1]] } as Record<string, [number][]>;
    expect((await read([pull(1, { ...again, reviewRequests: list(other) })], reviewedOnly))[0]?.group).toBe("reviewed");
  });

  it("is nothing once you reviewed, also with only a comment, until a push comes", async () => {
    expect(await place({ latestReviews: list(reviewed("COMMENTED", HEAD)) })).toEqual(["reviewed", "sam-l"]);
    expect(await place({ latestReviews: list(reviewed("APPROVED", OLD)) })).toEqual(["updated", "sam-l"]);
  });

  it("is yours when you wrote it", async () => {
    expect(await place({ author: by("sam-l") })).toEqual(["yours", null]);
  });

  it("keeps an approval that a comment came after, and shows who is still asked", async () => {
    const p = await one({
      reviewRequests: list(team, { asCodeOwner: false, requestedReviewer: null }),
      latestReviews: list(reviewed("COMMENTED", HEAD), { state: "CHANGES_REQUESTED", author: by("mira", "Mira") }),
      latestOpinionatedReviews: list(
        { state: "APPROVED", author: by("sam-l") },
        { state: "CHANGES_REQUESTED", author: by("mira") },
      ),
    });
    expect(p?.reviewers).toEqual([
      { id: "harbor/pay", name: "Pay", vote: 0, required: true },
      { id: "sam-l", name: "sam-l", vote: 10, required: false },
      { id: "mira", name: "Mira", vote: -5, required: false },
    ]);
  });
});

describe("your own pull request that moved since it was approved", () => {
  it("carries what came after, or why that isn't known", async () => {
    const approved = {
      state: "APPROVED",
      submittedAt: "2026-12-16T11:00:00Z",
      commit: { oid: OLD },
      author: by("mira"),
    };
    const found = await one({ author: by("sam-l"), latestOpinionatedReviews: list(approved), commits: list() });
    expect(found?.late).toEqual({ error: "GitHub doesn't list the commit it was approved at" });
    expect(await one({ author: by("sam-l") })).not.toHaveProperty("late");
  });
});

describe("a pull request's checks and comments on GitHub", () => {
  const build = async (state: string | null, ...contexts: unknown[]) => {
    const statusCheckRollup = state && { state, contexts: list(...contexts) };
    return (await one({ commits: list({ commit: { statusCheckRollup } }) }))?.checks;
  };

  it("say what GitHub says of them all, and where each one stands", async () => {
    const skipped = { ...passed, id: "c2", conclusion: "SKIPPED" };
    const running = { ...passed, id: "c3", status: "IN_PROGRESS", conclusion: null };
    const old = { __typename: "StatusContext", id: "s1", context: "ci/old", state: "FAILURE" };
    expect(await build(null)).toMatchObject({ build: "none", list: [] });
    expect(await build("PENDING", { ...old, state: "PENDING" })).toMatchObject({ build: "running" });
    // One that isn't in the list may have failed.
    expect(await build("FAILURE", passed)).toMatchObject({ build: "failed", list: [{ state: "passed" }] });
    expect(await build("FAILURE", skipped, running, old)).toMatchObject({
      list: [{ state: "passed" }, { state: "running" }, { name: "ci/old", state: "failed" }],
    });
  });

  it("name the GitHub Actions run and the job a check is of, and none for another service's", async () => {
    const at = (detailsUrl: string | null) => ({ ...passed, conclusion: "FAILURE", detailsUrl });
    const job = at("https://github.com/harbor/web/actions/runs/17000000001/job/48000000002");
    const said = await build("FAILURE", job, at("https://scan.example/actions/runs/1/job/2"), at(null));
    if (!said || "error" in said) throw new Error("It has checks");
    expect(said.list.map((p) => [p.build, p.job])).toEqual([
      [17000000001, 48000000002],
      [undefined, undefined],
      [undefined, undefined],
    ]);
  });

  it("are said to be cut when there are more than one read takes", async () => {
    const reviewThreads = { nodes: [], pageInfo: { hasNextPage: true } };
    const { missing } = await readPulls(WEB, "sam-l", "made-up", github([pull(1, { reviewThreads })]).get);
    expect(missing).toEqual(["harbor/web #1 has over 100 checks or threads. MoonVane read 100."]);
  });

  it("leave out what you wrote in a review you haven't sent", async () => {
    const mine = { state: "PENDING", author: by("sam-l"), body: "Draft" };
    const sent = { state: "SUBMITTED", author: by("jonas"), body: "Why not?" };
    const reviewThreads = list(
      { isResolved: false, first: list(mine), last: list(mine) },
      { isResolved: false, first: list({ ...sent, author: by("sam-l") }), last: list(sent, mine) },
    );
    expect((await one({ reviewThreads }))?.comments).toEqual({ open: 1, yours: { answered: 1, all: 1 } });
  });

  it("count the open threads, and yours that wait for an answer", async () => {
    const thread = (first: string, last: string, body: string, isResolved = false) => ({
      isResolved,
      first: list({ author: by(first) }),
      last: list({ author: by(last), body }),
    });
    const reviewThreads = list(
      thread("sam-l", "sam-l", "Why 100 ms?"),
      thread("sam-l", "jonas", "Fixed."),
      thread("sam-l", "sam-l", "Never mind.", true),
      thread("mira", "mira", "Typo."),
    );
    const yours = { answered: 2, all: 3, unanswered: "Why 100 ms?" };
    expect((await one({ reviewThreads }))?.comments).toEqual({ open: 3, yours });
    // On your own, a thread you opened isn't one to work through.
    expect((await one({ reviewThreads, author: by("sam-l") }))?.comments).toEqual({ open: 1, yours });
  });
});

describe("a read GitHub doesn't fully answer", () => {
  const answering = (body: unknown, init: ResponseInit = {}) =>
    readPulls(WEB, "sam-l", "made-up", (async () => Response.json(body, init)) as typeof fetch);

  it("says what is missing beside what came", async () => {
    const message = "Resource protected by organization SAML enforcement.";
    const data = { search: { pageInfo: { hasNextPage: false }, nodes: [null] } };
    expect(await answering({ data, errors: [{ type: "FORBIDDEN", message }] })).toEqual({
      // The repository isn't among those it covers, so it isn't said that nothing there is yours.
      tracked: [],
      pulls: [],
      missing: [message],
    });
  });

  it("covers only the repositories you still reach, and none that took the name of one", async () => {
    const message = "Could not resolve to a Repository with the name 'harbor/gone'.";
    const asked: unknown[] = [];
    const get = (async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body));
      if (!query.includes("repository(owner"))
        return Response.json({ data: { search: { pageInfo: { hasNextPage: false }, nodes: [] } } });
      asked.push(variables);
      const data = { at0: { databaseId: 501 }, at1: null, at2: { databaseId: 9 } };
      return Response.json({ data, errors: [{ type: "NOT_FOUND", message }] });
    }) as unknown as typeof fetch;
    const tracked = { ...WEB, "502": "harbor/gone", "503": "harbor/new" };
    const { tracked: covered, missing } = await readPulls(tracked, "sam-l", "made-up", get);
    expect(asked).toEqual([{ o0: "harbor", r0: "web", o1: "harbor", r1: "gone", o2: "harbor", r2: "new" }]);
    expect(covered).toEqual(["501"]);
    expect(missing).toEqual([message, expect.stringContaining("harbor/new is another repository")]);
  });

  it("says when a search finds more than GitHub lists", async () => {
    const data = {
      at0: { databaseId: 501 },
      search: { issueCount: 1204, pageInfo: { hasNextPage: false }, nodes: [] },
    };
    expect((await answering({ data })).missing[0]).toBe(
      "GitHub found 1204 open pull requests with author:@me, and lists only 1000.",
    );
  });

  it("says when GitHub may be asked again", async () => {
    const until = async (body: unknown, init: ResponseInit) => {
      const err = await answering(body, init).catch((e: unknown) => e);
      if (!(err instanceof RateLimited)) throw err;
      return err.until;
    };
    const now = Date.now();
    expect((await until({}, { status: 429, headers: { "retry-after": "30" } })) - now).toBeLessThan(40_000);
    const reset = Math.round(now / 1000) + 600;
    const headers = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) };
    expect(await until({ errors: [{ type: "RATE_LIMITED" }] }, { headers })).toBe(reset * 1000);
    expect(await until({ message: "slow down" }, { status: 429 })).toBeGreaterThanOrEqual(now + 60_000);
    const words = "You have exceeded a secondary rate limit.";
    expect(await until({ message: words }, { status: 403 })).toBeGreaterThanOrEqual(now + 60_000);
  });

  it("says why when nothing came", async () => {
    await expect(answering({}, { status: 401 })).rejects.toThrow("refused the sign-in");
    await expect(answering({ message: "No" }, { status: 403 })).rejects.toThrow("GitHub answered 403");
    await expect(answering({}, { status: 502 })).rejects.toThrow("GitHub answered 502");
    await expect(answering({ data: null, errors: [{ message: "Bad query" }] })).rejects.toThrow("Bad query");
  });
});
