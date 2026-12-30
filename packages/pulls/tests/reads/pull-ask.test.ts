import { type ReadQuery, runReadOnly } from "@moonvane/core/read-only";
import { describe, expect, it } from "vitest";
import {
  newsOf,
  type PushReadAsk,
  pushContext,
  pushReadOf,
  pushReadRequest,
  reopenedContext,
  suggestionsOf,
  type ThreadsAsk,
  threadsReadRequest,
  unreadPushContext,
} from "../../src/reads/pull-ask.js";

type QueryParams = Parameters<ReadQuery>[0];
type Msg = ReturnType<ReadQuery> extends AsyncIterable<infer M> ? M : never;

const CWD = "/clones/shop/r1-pr-7";

const ask: PushReadAsk = {
  title: "Retry failed card payments",
  author: "Ana",
  from: 1,
  to: 2,
  files: [{ path: "src/retry.ts", status: "modified", added: 3, removed: 1 }],
  threads: [
    {
      id: 41,
      path: "src/retry.ts",
      line: 12,
      said: ["Jonas: Backoff feels short.", "Ana: Will make it configurable."],
    },
    { id: 42, path: null, line: null, said: ["Mira: Link the work item."] },
  ],
};

const init = { type: "system", subtype: "init", apiKeySource: "none" } as unknown as Msg;
const result = (structured_output: unknown) =>
  ({ type: "result", subtype: "success", structured_output }) as unknown as Msg;

function fake(messages: Msg[]) {
  const asked: QueryParams[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({ claudePath: "claude", env: {}, query });

async function runPushRead(a: PushReadAsk, query: ReadQuery) {
  const done = await runReadOnly(pushReadRequest(CWD, a), cfg(query));
  return pushReadOf(done.structuredOutput, a);
}

async function runSuggestions(a: ThreadsAsk, query: ReadQuery) {
  const done = await runReadOnly(threadsReadRequest(CWD, a), cfg(query));
  return suggestionsOf(done.structuredOutput, a);
}

describe("Claude's read of a push", () => {
  it("has no backslashes before quotes, as Claude sometimes writes them, but for those in code (#2617)", () => {
    const summary = String.raw`It says \"Hello, you.\" now, from ${"`"}say("\"Hello\"")${"`"}.`;
    expect(pushReadOf({ summary, threads: [] }, ask).summary).toBe(
      String.raw`It says "Hello, you." now, from ${"`"}say("\"Hello\"")${"`"}.`,
    );
  });

  it("reads only, in the PR's worktree, and is told the push, its files and the open threads", async () => {
    const { query, asked } = fake([init, result({ summary: "s", threads: [] })]);
    await runPushRead(ask, query);
    const { prompt, options } = asked[0] ?? { prompt: "", options: {} };
    expect(options).toMatchObject({
      cwd: CWD,
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
      maxTurns: 40,
    });
    expect(prompt).toContain("Since push 1, these files changed:\n- src/retry.ts (modified, +3 −1)");
    expect(prompt).toContain("- Thread 41 on src/retry.ts:12:\n  Jonas: Backoff feels short.");
    expect(prompt).toContain("- Thread 42 on the whole pull request:");
  });

  it("keeps a note only for a thread it was asked about, once, with a known answer", async () => {
    const threads = [
      { thread: 41, answered: "partly", note: " The base is configurable. ", reply: " Thanks! " },
      { thread: 41, answered: "yes", note: "again", reply: "" },
      { thread: 99, answered: "yes", note: "not asked", reply: "" },
      { thread: 42, answered: "maybe", note: "unknown answer", reply: "" },
    ];
    const { query } = fake([init, result({ summary: " Makes the base configurable. ", threads })]);
    expect(await runPushRead(ask, query)).toEqual({
      summary: "Makes the base configurable.",
      threads: [{ thread: 41, answered: "partly", note: "The base is configurable.", reply: "Thanks!" }],
    });
  });

  it("says why when the read stops", async () => {
    const stopped = { type: "result", subtype: "error_max_turns" } as unknown as Msg;
    await expect(runPushRead(ask, fake([init, stopped]).query)).rejects.toThrow(
      "Claude's read of the push stopped: error_max_turns",
    );
  });
});

describe("Claude's next steps on your own pull request (plan M6, YP5)", () => {
  const threadsAsk: ThreadsAsk = {
    title: "Show retry status",
    source: "feature/admin-col",
    target: "main",
    files: [{ path: "src/AdminTable.tsx", status: "modified", added: 12, removed: 2 }],
    threads: [
      { id: 1, path: "src/AdminTable.tsx", line: 48, said: ["Jonas: Amount gets clipped at 1280px."] },
      { id: 2, path: null, line: null, said: ["Anna: Hide it for support?"] },
    ],
  };

  it("reads only, in the PR's worktree, and is told the branches, the files and each thread with its steps", async () => {
    const { query, asked } = fake([init, result({ suggestions: [] })]);
    await runSuggestions(threadsAsk, query);
    const { prompt, options } = asked[0] ?? { prompt: "", options: {} };
    expect(options).toMatchObject({
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
      maxTurns: 40,
    });
    expect(prompt).toContain('"Show retry status" from feature/admin-col into main');
    expect(prompt).toContain("- Thread 1 on src/AdminTable.tsx:48:\n  Jonas: Amount gets clipped at 1280px.");
    expect(prompt).toContain("- Thread 2 on the whole pull request:");
    for (const step of ["fix:", "one-line:", "answer:", "push back:"]) expect(prompt).toContain(step);
  });

  it("keeps one known step per thread asked, trimmed", async () => {
    const suggestions = [
      { thread: 1, step: "fix", why: " Pin Amount. ", reply: "" },
      { thread: 1, step: "answer", why: "again", reply: "" },
      { thread: 7, step: "fix", why: "not asked", reply: "" },
      { thread: 2, step: "ignore", why: "unknown step", reply: "" },
    ];
    const { query } = fake([init, result({ suggestions })]);
    expect(await runSuggestions(threadsAsk, query)).toEqual([
      { thread: 1, step: "fix", why: "Pin Amount.", reply: "" },
    ]);
  });
});

describe("what a review session is told of its pull request", () => {
  const read = {
    summary: "Makes the backoff configurable.",
    threads: [{ thread: 41, answered: "partly" as const, note: "The default is still 100 ms.", reply: "" }],
  };

  it("is a push with Claude's word on each open thread, and says which it didn't check", () => {
    const text = pushContext({ id: 7 }, 2, read, ask.threads);
    expect(text).toContain("- src/retry.ts:12, partly answered: The default is still 100 ms.");
    expect(text).toContain("- The whole pull request, which Claude didn't check");
    expect(newsOf(text)).toMatchObject({
      title: "Push 2 came",
      said: expect.stringMatching(/^Makes the backoff configurable\./),
    });
  });

  it("names no threads when none are open", () => {
    expect(newsOf(pushContext({ id: 7 }, 2, read, []))?.said).toBe(read.summary);
  });

  it("is why a push couldn't be read", () => {
    expect(newsOf(unreadPushContext({ id: 7 }, 3, "Claude is signed out."))).toEqual({
      title: "Push 3 came",
      said: "Its changes weren't summarised: Claude is signed out.",
    });
  });

  it("is that the review opened again, and nothing for what you write yourself", () => {
    expect(newsOf(reopenedContext({ id: 7 }))?.said).toBe("The code may have changed since the messages above.");
    expect(newsOf("Push 2 to !7 came in, right?")).toBeNull();
  });
});
