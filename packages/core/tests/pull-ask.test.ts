import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { ReadQuery } from "../src/first-read.js";
import { type PushReadAsk, pushRead } from "../src/pull-ask.js";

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

const init = { type: "system", subtype: "init", apiKeySource: "none" } as unknown as SDKMessage;
const result = (structured_output: unknown) =>
  ({ type: "result", subtype: "success", structured_output }) as unknown as SDKMessage;

function fake(messages: SDKMessage[]) {
  const asked: { prompt: string; options: Options }[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({ cwd: "/clones/shop/r1-pr-7", claudePath: "claude", env: {}, query });

describe("Claude's read of a push", () => {
  it("reads only, in the PR's worktree, and is told the push, its files and the open threads", async () => {
    const { query, asked } = fake([init, result({ summary: "s", threads: [] })]);
    await pushRead(ask, cfg(query));
    const { prompt, options } = asked[0] ?? { prompt: "", options: {} };
    expect(options).toMatchObject({
      cwd: "/clones/shop/r1-pr-7",
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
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
    expect(await pushRead(ask, cfg(query))).toEqual({
      summary: "Makes the base configurable.",
      threads: [{ thread: 41, answered: "partly", note: "The base is configurable.", reply: "Thanks!" }],
    });
  });

  it("says why when the read stops", async () => {
    const stopped = { type: "result", subtype: "error_max_turns" } as unknown as SDKMessage;
    await expect(pushRead(ask, cfg(fake([init, stopped]).query))).rejects.toThrow(
      "Claude's read of the push stopped: error_max_turns",
    );
  });
});
