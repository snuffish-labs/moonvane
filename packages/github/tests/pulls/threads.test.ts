import { expect, it } from "vitest";
import { pullThreads } from "../../src/pulls/threads.js";

const WRITTEN = "a".repeat(40);
const LATER = "b".repeat(40);
const push = (id: number, head: string, ...commits: string[]) => ({
  id,
  head,
  author: "Jonas Berg",
  created: "",
  commits: [head, ...commits].map((c) => ({ id: c, message: "" })),
  files: 0,
  paths: [],
  reviewed: false,
});
const said = (id: number, body: string, extra: object = {}) => ({
  fullDatabaseId: String(id),
  body,
  state: "SUBMITTED",
  createdAt: "2026-12-20T09:00:00Z",
  author: { login: "mira", name: "Mira Holm" },
  originalCommit: { oid: WRITTEN },
  ...extra,
});
const thread = (comments: object[], extra: object = {}) => ({
  id: "T1",
  isResolved: false,
  path: "src/pay.ts",
  line: 12,
  startLine: null,
  diffSide: "RIGHT",
  comments: { nodes: comments },
  ...extra,
});
const read = async (reviewThreads: object[], comments: object[] = [], reviews: object[] = []) => {
  const page = (all: object[], after: unknown) => ({
    pageInfo: { hasNextPage: Number(after ?? 0) + 1 < all.length, endCursor: String(Number(after ?? 0) + 1) },
    nodes: all.slice(Number(after ?? 0), Number(after ?? 0) + 1),
  });
  const get = (async (_: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    const asked = query.includes("reviewThreads(") ? reviewThreads : query.includes("reviews(") ? reviews : comments;
    return Response.json({ data: { repository: { pullRequest: { list: page(asked, variables.after) } } } });
  }) as unknown as typeof fetch;
  const pull = { organization: "harbor", project: "harbor", repository: "web", repositoryId: "501", id: 7 };
  const pushes = [push(1, WRITTEN), push(2, LATER)];
  return pullThreads({ ...pull, source: "pay", head: LATER }, pushes, "made-up", get);
};

it("reads a thread with its comments, its lines and the push it was written on", async () => {
  const [one] = await read([thread([said(41, "Why?"), said(42, "Because.")], { startLine: 10 })]);
  expect(one).toMatchObject({
    id: 41,
    status: "active",
    path: "src/pay.ts",
    line: 12,
    from: 10,
    removed: false,
    iteration: 1,
    comments: [
      { id: 41, author: "Mira Holm", authorId: "mira", text: "Why?" },
      { id: 42, text: "Because." },
    ],
  });
});

it("reads a comment whose number is too large for GitHub's old field", async () => {
  expect(await read([thread([said(2_456_789_012, "Why?")])])).toMatchObject([
    { id: 2_456_789_012, comments: [{ id: 2_456_789_012 }] },
  ]);
});

it("reads every page, and says which are resolved and which are on removed lines", async () => {
  const all = await read([
    thread([said(41, "One")]),
    thread([said(51, "Two")], { isResolved: true }),
    thread([said(61, "Three")], { diffSide: "LEFT" }),
  ]);
  expect(all.map((t) => [t.id, t.status, t.removed])).toEqual([
    [41, "active", false],
    [51, "fixed", false],
    [61, "active", true],
  ]);
});

it("keeps a thread whose lines are gone, on its file", async () => {
  expect((await read([thread([said(41, "Why?")], { line: null, startLine: null })]))[0]).toMatchObject({
    path: "src/pay.ts",
    line: null,
    comments: [{ text: "Why?" }],
  });
});

it("leaves out what you wrote in a review you haven't sent", async () => {
  const all = await read([thread([said(41, "Mine", { state: "PENDING" })]), thread([said(51, "Sent")])]);
  expect(all.map((t) => t.id)).toEqual([51]);
});

it("reads what was said on the whole pull request, which nobody can resolve, so it is a comment and never open", async () => {
  const all = await read(
    [],
    [said(71, "Ship it today?")],
    [said(81, "Nearly there", { createdAt: "2026-12-19T09:00:00Z" }), said(82, "")],
  );
  expect(all.map((t) => [t.path, t.line, t.status, t.comments[0]?.text])).toEqual([
    [null, null, "comment", "Nearly there"],
    [null, null, "comment", "Ship it today?"],
  ]);
});
