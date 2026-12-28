import { describe, expect, it } from "vitest";
import { RateLimited } from "../../src/api/ask.js";
import { latePushes } from "../../src/pulls/late-push.js";

const id = (letter: string) => letter.repeat(40);
const list = (...nodes: unknown[]) => ({ nodes });
const at = (time: string) => `2026-12-16T${time}:00Z`;
const me = { user: { login: "sam-l", name: "Sam L" }, name: "Sam" };
const jonas = { user: { login: "jonas", name: "Jonas Berg" }, name: "jb" };

const approval = (letter: string | null, time = "11:30", login = "mira") => ({
  state: "APPROVED",
  submittedAt: at(time),
  commit: letter && { oid: id(letter) },
  author: { login },
});
const own = (approvals: object[], extra: object = {}) => ({
  ...{ id: "P1", headRefOid: id("c"), author: { login: "sam-l", name: "Sam L" } },
  latestOpinionatedReviews: list(...approvals),
  ...extra,
});
const commit = (letter: string, author: object, ...parents: string[]) => ({
  commit: {
    ...{ oid: id(letter), messageHeadline: `Step ${letter}`, committedDate: at("12:00"), author },
    parents: list(...parents.map((p) => ({ oid: id(p) }))),
  },
});
const forced = (login: string, letter: string, time = "12:10") => ({
  ...{ createdAt: at(time), actor: { login, name: `${login} N` }, afterCommit: { oid: id(letter) } },
});

async function lateOf(pull: object, commits: object[], pushes: object[] = [], answer?: () => Response) {
  let asked = 0;
  const get = (async () => {
    asked++;
    const read = { id: "P1", commits: list(...commits), timelineItems: list(...pushes) };
    return answer?.() ?? Response.json({ data: { nodes: [read] } });
  }) as unknown as typeof fetch;
  const all = await latePushes([pull as Record<string, unknown>], "sam-l", "made-up", get);
  return { late: all.get("P1")?.late, asked };
}

describe("what someone else put on your own pull request on GitHub after it was approved", () => {
  it("says who wrote the new commits, and not who pushed them, which GitHub doesn't tell", async () => {
    const commits = [commit("a", me), commit("b", jonas, "a"), commit("c", jonas, "b")];
    expect((await lateOf(own([approval("a")]), commits)).late).toEqual({
      ...{ by: ["Jonas Berg"], pushed: false, commits: 2, subject: "Step c", at: at("12:00") },
      ...{ since: id("a"), head: id("c") },
    });
  });

  it("is nothing for your own commits, also under an address GitHub doesn't know", async () => {
    const unknown = { user: null, name: "Sam L" };
    const commits = [commit("a", jonas), commit("b", me, "a"), commit("c", unknown, "b")];
    expect((await lateOf(own([approval("a")]), commits)).late).toBeUndefined();
  });

  it("finds a branch merged in after the approval, wherever GitHub lists its commits", async () => {
    // Older than what was approved, so it stands before it.
    const commits = [commit("b", jonas), commit("a", me), commit("c", me, "a", "b")];
    expect((await lateOf(own([approval("a")]), commits)).late).toMatchObject({ commits: 1, head: id("b") });
  });

  it("asks nothing when someone approved it as it is, or it isn't yours", async () => {
    const current = await lateOf(own([approval("a"), approval("c", "10:00", "tove")]), []);
    const theirs = await lateOf(own([approval("a")], { author: { login: "jonas" } }), []);
    const none = await lateOf(own([{ ...approval("a"), state: "CHANGES_REQUESTED" }]), []);
    expect([current, theirs, none]).toEqual(Array(3).fill({ late: undefined, asked: 0 }));
  });

  it("names who made a force push after the approval, and takes yours for what you had", async () => {
    const commits = [commit("b", jonas), commit("c", me, "b")];
    expect((await lateOf(own([approval("a")]), commits, [forced("jonas", "c")])).late).toEqual({
      ...{ by: ["jonas N"], pushed: true, commits: 0, subject: null, at: at("12:10") },
      ...{ since: id("a"), head: id("c") },
    });
    // You wrote the approved commits anew, Jonas's too.
    expect((await lateOf(own([approval("a")]), commits, [forced("sam-l", "c")])).late).toBeUndefined();
    expect((await lateOf(own([approval("a")]), commits, [forced("sam-l", "b")])).late).toBeUndefined();
    const since = [...commits, commit("d", jonas, "c")];
    expect((await lateOf(own([approval("a")]), since, [forced("sam-l", "c")])).late).toMatchObject({ commits: 1 });
  });

  it("says so when it can't tell", async () => {
    const lost = { error: "GitHub doesn't list the commit it was approved at" };
    expect((await lateOf(own([approval("a")]), [commit("c", jonas)])).late).toEqual(lost);
    expect((await lateOf(own([approval(null)]), [commit("c", jonas)])).late).toEqual(lost);
    const busy = () => new Response("", { status: 502 });
    expect((await lateOf(own([approval("a")]), [], [], busy)).late).toEqual({ error: "GitHub answered 502" });
    const limited = () => new Response("", { status: 429 });
    await expect(lateOf(own([approval("a")]), [], [], limited)).rejects.toThrow(RateLimited);
  });
});
