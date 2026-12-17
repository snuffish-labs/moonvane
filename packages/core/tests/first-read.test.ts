import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { type FirstReadAsk, firstRead, type ReadQuery } from "../src/first-read.js";

const ask: FirstReadAsk = {
  title: "Retry failed card payments",
  author: "Ana",
  source: "feature/retry",
  target: "main",
  files: [
    { path: "src/pay.ts", status: "modified", added: 10, removed: 2 },
    { path: "src/retry.ts", status: "added", added: 40, removed: 0 },
    { path: "README.md", status: "modified", added: 1, removed: 0 },
  ],
};

const init = (apiKeySource: string) => ({ type: "system", subtype: "init", apiKeySource }) as unknown as SDKMessage;
const result = (extra: Record<string, unknown>) =>
  ({ type: "result", subtype: "success", ...extra }) as unknown as SDKMessage;

/** A query that records what it was asked and answers with `messages`. */
function fake(messages: SDKMessage[]) {
  const asked: { prompt: string; options: Options }[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({ cwd: "/clones/shop/r1-pr-7", claudePath: "claude", env: {}, query });

describe("Claude's first read", () => {
  it("reads only, with no settings loaded, in the PR's worktree, and asks about every changed file", async () => {
    const { query, asked } = fake([init("none"), result({ structured_output: { summary: "s", order: [] } })]);
    await firstRead(ask, cfg(query));
    const { prompt, options } = asked[0] ?? { prompt: "", options: {} };
    expect(options).toMatchObject({
      cwd: "/clones/shop/r1-pr-7",
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
    });
    expect(options.outputFormat?.type).toBe("json_schema");
    expect(prompt).toContain('"Retry failed card payments" by Ana');
    expect(prompt).toContain("- src/retry.ts (added, +40 −0)");
  });

  it("keeps Claude's order of the changed files, drops paths that aren't changed, and adds the ones it left out", async () => {
    const order = [
      { path: "src/retry.ts", why: "The new retry loop." },
      { path: "src/elsewhere.ts", why: "Not in the PR." },
      { path: "src/retry.ts", why: "Again." },
      { path: "src/pay.ts", why: "Calls it." },
    ];
    const { query } = fake([init("none"), result({ structured_output: { summary: "Adds retries.", order } })]);
    expect(await firstRead(ask, cfg(query))).toEqual({
      summary: "Adds retries.",
      order: [
        { path: "src/retry.ts", why: "The new retry loop." },
        { path: "src/pay.ts", why: "Calls it." },
        { path: "README.md", why: "" },
      ],
      comments: [],
      signals: null,
      chapters: null,
      scene: null,
      props: [],
    });
  });

  it("hands back the picture's scene and props from the kit, dropping unknown words and props past three", async () => {
    const picture = async (scene: unknown, props: unknown) => {
      const output = { summary: "s", order: [], scene, props };
      const { query, asked } = fake([init("none"), result({ structured_output: output })]);
      const read = await firstRead(ask, cfg(query));
      return { scene: read.scene, props: read.props, prompt: asked[0]?.prompt };
    };
    const props = [
      { prop: "card", spot: "left" },
      { prop: "unicorn", spot: "left" },
      { prop: "lock", spot: "behind" },
      { prop: "arrow-back", spot: "centre" },
      "lock",
      { prop: "eye-off", spot: "below" },
      { prop: "key", spot: "above" },
    ];
    const guard = await picture("guard", props);
    expect(guard).toMatchObject({
      scene: "guard",
      props: [
        { prop: "card", spot: "left" },
        { prop: "arrow-back", spot: "centre" },
        { prop: "eye-off", spot: "below" },
      ],
    });
    expect(guard.prompt).toContain("the picture of the PR");
    expect(await picture("rewrite", props)).toMatchObject({ scene: null, props: [] });
    expect(await picture("docs", "lock")).toMatchObject({ scene: "docs", props: [] });
  });

  it("puts each changed file in one chapter, drops paths that aren't changed, and gathers the rest last", async () => {
    const chapters = [
      {
        title: "The retry loop",
        story: "Adds it.",
        note: "Check the backoff.",
        paths: ["src/retry.ts", "x.ts"],
        minutes: 10,
      },
      { title: "Callers", story: "Pay retries.", note: "", paths: ["src/pay.ts", "src/retry.ts"], minutes: -1 },
      { title: "Empty", story: "", note: "", paths: ["src/retry.ts"], minutes: 1 },
      { title: "", story: "No title", note: "", paths: ["README.md"], minutes: 1 },
    ];
    const { query } = fake([init("none"), result({ structured_output: { summary: "s", order: [], chapters } })]);
    expect((await firstRead(ask, cfg(query))).chapters).toEqual([
      { title: "The retry loop", story: "Adds it.", note: "Check the backoff.", paths: ["src/retry.ts"], minutes: 10 },
      { title: "Callers", story: "Pay retries.", note: "", paths: ["src/pay.ts"], minutes: 0 },
      { title: "Other files", story: "The files no chapter took.", note: "", paths: ["README.md"], minutes: 0 },
    ]);
    const none = fake([init("none"), result({ structured_output: { summary: "s", order: [], chapters: [] } })]);
    expect((await firstRead(ask, cfg(none.query))).chapters).toBeNull();
    expect(none.asked[0]?.prompt).toContain("every changed");
  });

  it("hands back the preview's tags, and none when one is missing or not a count", async () => {
    const read = async (extra: Record<string, unknown>) => {
      const { query } = fake([init("none"), result({ structured_output: { summary: "s", order: [], ...extra } })]);
      return (await firstRead(ask, cfg(query))).signals;
    };
    expect(await read({ minutes: 25, likelyBugs: 1, testsAdded: true })).toEqual({
      minutes: 25,
      likelyBugs: 1,
      testsAdded: true,
    });
    expect(await read({ minutes: 25, likelyBugs: -1, testsAdded: true })).toBeNull();
    expect(await read({ minutes: 25, testsAdded: false })).toBeNull();
  });

  it("keeps suggested comments on lines of files the PR keeps, and drops the rest", async () => {
    const files = [...ask.files, { path: "old.ts", status: "deleted", added: 0, removed: 9 }];
    const comments = [
      { path: "src/retry.ts", line: 12, text: "  This retries a declined card too: is that wanted?  " },
      { path: "src/elsewhere.ts", line: 3, text: "Not in the PR." },
      { path: "old.ts", line: 2, text: "Deleted file." },
      { path: "src/pay.ts", line: 0, text: "No such line." },
      { path: "src/pay.ts", line: 4.5, text: "Not a line." },
      { path: "src/pay.ts", line: 4, text: "   " },
    ];
    const { query } = fake([init("none"), result({ structured_output: { summary: "s", order: [], comments } })]);
    const read = await firstRead({ ...ask, files }, cfg(query));
    expect(read.comments).toEqual([
      { path: "src/retry.ts", line: 12, text: "This retries a declined card too: is that wanted?" },
    ]);
  });

  it("refuses to run on an API key, and says why a read stopped", async () => {
    await expect(firstRead(ask, cfg(fake([init("ANTHROPIC_API_KEY")]).query))).rejects.toThrow(/API key/);
    const stopped = fake([init("none"), { type: "result", subtype: "error_max_turns" } as unknown as SDKMessage]);
    await expect(firstRead(ask, cfg(stopped.query))).rejects.toThrow("Claude's first read stopped: error_max_turns");
    await expect(firstRead(ask, cfg(fake([init("none")]).query))).rejects.toThrow(/without a result/);
  });
});
