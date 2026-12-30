import { type ReadQuery, runReadOnly } from "@moonvane/core/read-only";
import { describe, expect, it } from "vitest";
import {
  type FirstRead,
  type FirstReadAsk,
  firstReadContext,
  firstReadOf,
  firstReadRequest,
  READ_TIMEOUT_MS,
} from "../../src/reads/first-read.js";
import { diffOf } from "./diffs.js";

type QueryParams = Parameters<ReadQuery>[0];
type Msg = ReturnType<ReadQuery> extends AsyncIterable<infer M> ? M : never;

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
  diffs: [diffOf("src/pay.ts", ["-charge()", "+retry()"]), diffOf("src/retry.ts", ["+wait()"])],
  rules: [],
};

const CWD = "/clones/shop/r1-pr-7";
const init = (apiKeySource: string) => ({ type: "system", subtype: "init", apiKeySource }) as unknown as Msg;
const result = (extra: Record<string, unknown>) => ({ type: "result", subtype: "success", ...extra }) as unknown as Msg;

/** A query that records what it was asked and answers with `messages`. */
function fake(messages: Msg[]) {
  const asked: QueryParams[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({ claudePath: "claude", env: {}, query });

async function runFirstRead(a: FirstReadAsk, query: ReadQuery) {
  const done = await runReadOnly(firstReadRequest(CWD, a), cfg(query));
  return firstReadOf(done.structuredOutput, a);
}

describe("Claude's first read", () => {
  it("reads only, with no persistence or settings, in the PR's worktree, and asks about every changed file", async () => {
    const { query, asked } = fake([init("none"), result({ structured_output: { summary: "s", order: [] } })]);
    const req = firstReadRequest(CWD, ask);
    expect(req.timeoutMs).toBe(READ_TIMEOUT_MS);
    expect(req.maxTurns).toBe(40);
    await runReadOnly(req, cfg(query));
    const { prompt, options } = asked[0] ?? { prompt: "", options: {} };
    expect(options).toMatchObject({
      cwd: CWD,
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
      maxTurns: 40,
    });
    expect(options.outputFormat?.type).toBe("json_schema");
    expect(prompt).toContain('"Retry failed card payments" by Ana');
    expect(prompt).toContain("- src/retry.ts (added, +40 −0)");
    expect(prompt).toContain("\t-charge()");
  });

  it("goes by the repository's own rules, and says which didn't fit", () => {
    const files = ["src/pay.ts"];
    const long = { path: ".claude/rules/long.md", text: "x".repeat(60_000), files };
    const rules = [long, { path: ".claude/rules/pay.md", text: "Log each charge.", files }];
    const { prompt } = firstReadRequest(CWD, { ...ask, rules });
    expect(prompt).toContain("as main has them");
    expect(prompt).toContain("=== .claude/rules/pay.md\nLog each charge.");
    expect(prompt).toContain("don't fit here, so say nothing of them: .claude/rules/long.md");
    expect(prompt).not.toContain("xxxx");
    expect(firstReadRequest(CWD, ask).prompt).not.toContain("own rules");
  });

  it("keeps Claude's order of the changed files, drops paths that aren't changed, and adds the ones it left out", async () => {
    const order = [
      { path: "src/retry.ts", why: "The new retry loop." },
      { path: "src/elsewhere.ts", why: "Not in the PR." },
      { path: "src/retry.ts", why: "Again." },
      { path: "src/pay.ts", why: "Calls it." },
    ];
    const { query } = fake([init("none"), result({ structured_output: { summary: "Adds retries.", order } })]);
    expect(await runFirstRead(ask, query)).toEqual({
      summary: "Adds retries.",
      order: [
        { path: "src/retry.ts", why: "The new retry loop." },
        { path: "src/pay.ts", why: "Calls it." },
        { path: "README.md", why: "" },
      ],
      comments: [],
      signals: null,
      chapters: null,
      walk: null,
      seen: { "src/pay.ts": { changes: "all", file: "none" }, "src/retry.ts": { changes: "all", file: "none" } },
    });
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
    expect((await runFirstRead(ask, query)).chapters).toEqual([
      { title: "The retry loop", story: "Adds it.", note: "Check the backoff.", paths: ["src/retry.ts"], minutes: 10 },
      { title: "Callers", story: "Pay retries.", note: "", paths: ["src/pay.ts"], minutes: 0 },
      { title: "Other files", story: "The files no chapter took.", note: "", paths: ["README.md"], minutes: 0 },
    ]);
    const none = fake([init("none"), result({ structured_output: { summary: "s", order: [], chapters: [] } })]);
    expect((await runFirstRead(ask, none.query)).chapters).toBeNull();
    expect(none.asked[0]?.prompt).toContain("every changed");
  });

  it("hands back the preview's tags, and none when one is missing or not a count", async () => {
    const read = async (extra: Record<string, unknown>) => {
      const { query } = fake([init("none"), result({ structured_output: { summary: "s", order: [], ...extra } })]);
      return (await runFirstRead(ask, query)).signals;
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
    const read = await runFirstRead({ ...ask, files }, query);
    expect(read.comments).toEqual([
      { path: "src/retry.ts", line: 12, text: "This retries a declined card too: is that wanted?" },
    ]);
  });

  describe("its walkthrough", () => {
    const step = {
      title: "The retry loop",
      text: " It tries again. ",
      path: "src/retry.ts",
      from: 10,
      to: 14,
      notes: [],
      remark: null,
    };
    const walk = async (steps: unknown, lead: unknown = "Declined cards are tried again.", files = ask.files) => {
      const output = { summary: "s", order: [], lead, steps };
      const { query } = fake([init("none"), result({ structured_output: output })]);
      return (await runFirstRead({ ...ask, files }, query)).walk;
    };

    it("keeps the steps in Claude's order, with their notes and what to look at", async () => {
      const notes = [
        { line: 12, text: "Waits first." },
        { line: 9, text: "Above the step." },
        { line: 15, text: "Below it." },
        { line: 13, text: " " },
      ];
      const remark = { kind: "bug", text: "Charges a cancelled order." };
      expect(
        await walk([
          { ...step, notes, remark },
          { ...step, path: "src/pay.ts" },
        ]),
      ).toEqual({
        lead: "Declined cards are tried again.",
        steps: [
          { ...step, text: "It tries again.", notes: [{ line: 12, text: "Waits first." }], remark },
          { ...step, text: "It tries again.", path: "src/pay.ts" },
        ],
      });
    });

    it("drops steps on files the PR doesn't keep, lines that aren't lines, and remarks it can't read", async () => {
      const files = [...ask.files, { path: "old.ts", status: "deleted", added: 0, removed: 9 }];
      const steps = [
        { ...step, path: "src/elsewhere.ts" },
        { ...step, path: "old.ts" },
        { ...step, from: 14, to: 10 },
        { ...step, from: 0 },
        { ...step, title: " " },
        "a step",
        { ...step, remark: { kind: "praise", text: "Nice." } },
      ];
      expect((await walk(steps, "Lead.", files))?.steps).toEqual([{ ...step, text: "It tries again." }]);
    });

    it("cuts a long step at 20 lines and a long walkthrough at 8 steps", async () => {
      const kept = await walk(Array.from({ length: 9 }, () => ({ ...step, from: 1, to: 300 })));
      expect(kept?.steps).toHaveLength(8);
      expect(kept?.steps[0]).toMatchObject({ from: 1, to: 20 });
    });

    it("is null without a lead or without one good step", async () => {
      expect(await walk([step], undefined)).not.toBeNull();
      expect(await walk([step], " ")).toBeNull();
      expect(await walk([])).toBeNull();
      expect(await walk("steps")).toBeNull();
    });

    it("comes back from disk as it was kept, and a malformed one is refused", () => {
      const kept = { lead: "Lead.", steps: [{ ...step, text: "It tries again." }] };
      expect(firstReadOf({ summary: "s", order: [], walk: kept }).walk).toEqual(kept);
      expect(() =>
        firstReadOf({ summary: "s", order: [], walk: { lead: "Lead.", steps: [{ title: "One" }] } }),
      ).toThrow(/walkthrough/);
    });
  });

  it("becomes a review session's first message, with its summary, chapters and suggestions, named on its first line", () => {
    const read: FirstRead = {
      summary: "Adds card payments.",
      order: [],
      comments: [{ path: "a.ts", line: 3, text: "Can this charge twice?" }],
      signals: null,
      chapters: [
        { title: "The queue", story: "Retries wait.", note: "Two retries at once.", paths: ["a.ts"], minutes: 5 },
      ],
      walk: {
        lead: "Shops take cards.",
        steps: [
          {
            title: "The charge",
            text: "Charges the card.",
            path: "a.ts",
            from: 2,
            to: 5,
            notes: [],
            remark: { kind: "bug", text: "Charges twice." },
          },
        ],
      },
    };
    const about = { id: 7, title: "Take\ncards", source: "feature/pay", target: "main" };
    const lines = firstReadContext(about, read).split("\n");
    expect(lines[0]).toBe("!7 Take cards");
    expect(lines).toEqual(
      expect.arrayContaining([
        "Adds card payments.",
        "1. The queue: Retries wait. Check: Two retries at once.",
        "   - a.ts",
        "1. The charge (a.ts:2-5): Charges the card. Likely bug: Charges twice.",
        "- a.ts:3: Can this charge twice?",
      ]),
    );
    expect(firstReadContext(about, { ...read, comments: [], chapters: null, walk: null })).not.toMatch(
      /Chapters|Comments|walkthrough/,
    );
  });

  it("checks a kept first read from disk and rejects malformed entries", () => {
    const comments = [{ path: "a", line: 3, text: "Why?" }];
    expect(firstReadOf({ summary: "s", order: [{ path: "a", why: "b" }], comments })).toEqual({
      summary: "s",
      order: [{ path: "a", why: "b" }],
      comments,
      signals: null,
      chapters: null,
      walk: null,
    });
    expect(() => firstReadOf({ summary: "s", order: [{ path: 1 }] })).toThrow(/order entry/);
    expect(() => firstReadOf({ summary: "s", order: [], comments: [{ path: "a", line: "3", text: "" }] })).toThrow(
      /comment/,
    );
    expect(() => firstReadOf({ summary: "s", order: [], chapters: [{ title: "One", paths: ["a"] }] })).toThrow(
      /chapter/,
    );
  });

  it("comes back from disk with what Claude saw and missed, and refuses either malformed", () => {
    const kept = {
      summary: "s",
      order: [],
      seen: { a: { changes: "all", file: "part" } },
      missed: [{ chapter: 0, why: "Late" }],
    };
    expect(firstReadOf(kept)).toMatchObject({ seen: kept.seen, missed: kept.missed });
    expect(() => firstReadOf({ ...kept, seen: { a: "read" } })).toThrow(/saw of a file/);
    expect(() => firstReadOf({ ...kept, missed: [1] })).toThrow(/missed chapter/);
  });

  it("refuses to run on an API key, and says why a read stopped", async () => {
    await expect(runFirstRead(ask, fake([init("ANTHROPIC_API_KEY")]).query)).rejects.toThrow(/API key/);
    const stopped = fake([init("none"), { type: "result", subtype: "error_max_turns" } as unknown as Msg]);
    await expect(runFirstRead(ask, stopped.query)).rejects.toThrow("Claude's first read stopped: error_max_turns");
    await expect(runFirstRead(ask, fake([init("none")]).query)).rejects.toThrow(/without a result/);
  });
});
