import { describe, expect, it } from "vitest";
import { pullThreads } from "../../src/pulls/threads.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const REF = { organization: "contoso", projectId: "p 1", repositoryId: "r-1", id: 42 };
const person = (id: number, content: string, extra: object = {}) => ({
  id,
  commentType: "text",
  content,
  author: { displayName: "Anna Lind" },
  publishedDate: "2026-12-16T10:00:00Z",
  ...extra,
});

const ben = {
  id: "ben-id",
  displayName: "Ben",
  _links: { avatar: { href: "https://dev.azure.com/contoso/_apis/GraphProfile/MemberAvatars/aad.QmVu" } },
};

describe("a pull request's comment threads", () => {
  it("keeps the threads people wrote, where they are, and drops system notes and deleted ones", async () => {
    const asked: string[] = [];
    const threads = await pullThreads(REF, "Basic x", (async (url: string | URL | Request) => {
      asked.push(String(url));
      if (String(url).includes("/iterations?")) return json({ value: [{ id: 1 }, { id: 3 }] });
      return json({
        value: [
          { id: 1, status: "active", comments: [person(1, "Why a new endpoint?")] },
          {
            id: 2,
            status: "fixed",
            pullRequestThreadContext: { iterationContext: { firstComparingIteration: 1, secondComparingIteration: 2 } },
            threadContext: { filePath: "/src/pay.ts", rightFileStart: { line: 3 }, rightFileEnd: { line: 4 } },
            comments: [
              person(1, "Retry once?"),
              person(2, "old", { isDeleted: true }),
              person(3, "Done.", { author: ben }),
            ],
          },
          {
            id: 3,
            status: "active",
            threadContext: { filePath: "/src/pay.ts", leftFileStart: { line: 7 }, leftFileEnd: { line: 7 } },
            comments: [person(1, "Keep this check")],
          },
          { id: 4, status: "byDesign", threadContext: { filePath: "/README.md" }, comments: [person(1, "Typo")] },
          // Azure DevOps's own notes ("Anna voted 10") are threads of system comments.
          { id: 5, comments: [{ id: 1, commentType: "system", content: "Anna Lind voted 10" }] },
          { id: 6, isDeleted: true, comments: [person(1, "gone")] },
          { id: 7, status: "somethingNew", comments: [person(1, "Hm")] },
          // A program can post one without a status, so there is nothing to resolve.
          { id: 8, comments: [person(1, "Bundle size: 412.6 kB")] },
          { id: 9, status: "unknown", comments: [person(1, "Coverage: 91%")] },
          { id: 10, threadContext: { filePath: "/README.md" }, comments: [person(1, "Long line")] },
        ],
      });
    }) as typeof fetch);

    // The threads' lines as they are in the latest push's diff against the target, the diff the review view shows.
    const pr = "https://dev.azure.com/contoso/p%201/_apis/git/repositories/r-1/pullRequests/42";
    expect(asked).toEqual([
      `${pr}/iterations?api-version=7.1`,
      `${pr}/threads?$iteration=3&$baseIteration=0&api-version=7.1`,
    ]);
    expect(threads.map(({ id, status, path, line, removed }) => ({ id, status, path, line, removed }))).toEqual([
      { id: 1, status: "active", path: null, line: null, removed: false },
      { id: 2, status: "fixed", path: "src/pay.ts", line: 4, removed: false },
      { id: 3, status: "active", path: "src/pay.ts", line: 7, removed: true },
      { id: 4, status: "byDesign", path: "README.md", line: null, removed: false },
      { id: 7, status: "unknown", path: null, line: null, removed: false },
      { id: 8, status: "comment", path: null, line: null, removed: false },
      { id: 9, status: "comment", path: null, line: null, removed: false },
      { id: 10, status: "unknown", path: "README.md", line: null, removed: false },
    ]);
    // A thread's first line when it covers several of the new side's, for the lines a suggested change replaces.
    expect(threads.map((t) => t.from)).toEqual([undefined, 3, ...Array(6).fill(undefined)]);
    // The push a thread was written on; none when Azure DevOps doesn't say.
    expect(threads.map((t) => t.iteration)).toEqual([null, 2, ...Array(6).fill(null)]);
    expect(threads[1]?.comments).toEqual([
      { id: 1, author: "Anna Lind", text: "Retry once?", published: "2026-12-16T10:00:00Z" },
      {
        id: 3,
        author: "Ben",
        authorId: "ben-id",
        avatar: "contoso/aad.QmVu",
        text: "Done.",
        published: "2026-12-16T10:00:00Z",
      },
    ]);
  });

  it("says when Azure DevOps refuses the sign-in or answers with an error", async () => {
    // A bad token gets 203 with the sign-in page, not 401.
    const signIn = (async () => new Response("<html>", { status: 203 })) as typeof fetch;
    await expect(pullThreads(REF, "Basic x", signIn)).rejects.toThrow("Azure DevOps refused the sign-in");
    const missing = (async () => json({}, 404)) as typeof fetch;
    await expect(pullThreads(REF, "Basic x", missing)).rejects.toThrow(/answered 404/);
  });

  it("says which comments a program wrote", async () => {
    const avatar = (descriptor: string) => ({
      _links: { avatar: { href: `https://dev.azure.com/contoso/_apis/GraphProfile/MemberAvatars/${descriptor}` } },
    });
    const by = (id: number, author: object) => person(id, "Hi", { author: { displayName: "Someone", ...author } });
    const comments = [
      ...[by(1, { descriptor: "svc.QnVpbGQ" }), by(2, { descriptor: "s2s.Q292" }), by(3, avatar("aadsp.QXBw"))],
      ...[by(4, { descriptor: "aad.QW5uYQ" }), by(5, avatar("msa.QmVu")), by(6, {})],
    ];
    const [thread] = await pullThreads(REF, "Basic x", (async (url: string | URL | Request) =>
      json({
        value: String(url).includes("/iterations?") ? [{ id: 1 }] : [{ id: 1, status: "active", comments }],
      })) as typeof fetch);
    expect(thread?.comments.filter((c) => c.bot).map((c) => c.id)).toEqual([1, 2, 3]);
  });
});
