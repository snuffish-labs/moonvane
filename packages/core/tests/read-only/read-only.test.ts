import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { AuthError } from "../../src/claude-code/env.js";
import { type ReadOnlyRequest, type ReadQuery, readOnlyReplyOf, runReadOnly } from "../../src/read-only/read-only.js";

const init = { type: "system", subtype: "init", apiKeySource: "none" } as unknown as SDKMessage;
const result = (extra: Record<string, unknown>) =>
  ({ type: "result", subtype: "success", ...extra }) as unknown as SDKMessage;

/** A query that records what it was asked and answers with `messages`, optionally waiting until aborted. */
function fake(messages: SDKMessage[], hang = false) {
  const asked: { prompt: string; options: Options }[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
    const signal = params.options.abortController?.signal;
    if (hang && signal)
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({
  claudePath: "/usr/local/bin/claude",
  env: { CLAUDE_CODE_OAUTH_TOKEN: "tok" },
  query,
});
const baseRequest: ReadOnlyRequest = {
  kind: "first-read",
  cwd: "/work/shop-web",
  prompt: "Summarize this repo.",
  timeoutMs: 60_000,
  what: "Claude's read",
};

describe("runReadOnly", () => {
  it("enforces read-only tools, no persistence, no settings, no memory of the folder, dontAsk and subscription check for plain text", async () => {
    const { query, asked } = fake([init, result({ result: "Short answer." })]);
    const done = await runReadOnly(baseRequest, cfg(query));
    expect(done).toEqual({ result: "Short answer." });
    expect(asked[0]?.prompt).toBe("Summarize this repo.");
    expect(asked[0]?.options).toMatchObject({
      pathToClaudeCodeExecutable: "/usr/local/bin/claude",
      env: { CLAUDE_CODE_OAUTH_TOKEN: "tok", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
      cwd: "/work/shop-web",
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
      maxTurns: 20,
      systemPrompt: { type: "preset", preset: "claude_code" },
    });
    expect(asked[0]?.options.outputFormat).toBeUndefined();
    expect(asked[0]?.options.resume).toBeUndefined();
    expect(asked[0]?.options.forkSession).toBeUndefined();
  });

  it("gives Claude no tool at all when the request says so", async () => {
    const { query, asked } = fake([init, result({ result: "Short answer." })]);
    await runReadOnly({ ...baseRequest, noTools: true }, cfg(query));
    expect(asked[0]?.options).toMatchObject({ tools: [], allowedTools: [], permissionMode: "dontAsk" });
  });

  it("passes json_schema, resume, forkSession and custom maxTurns and returns structuredOutput", async () => {
    const schema = { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] };
    const { query, asked } = fake([init, result({ result: "", structured_output: { summary: "Done." } })]);
    const done = await runReadOnly(
      {
        ...baseRequest,
        schema,
        resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
        forkSession: true,
        maxTurns: 40,
      },
      cfg(query),
    );
    expect(done).toEqual({ result: "", structuredOutput: { summary: "Done." } });
    expect(asked[0]?.options).toMatchObject({
      resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
      forkSession: true,
      maxTurns: 40,
      persistSession: false,
      outputFormat: { type: "json_schema", schema },
    });
  });

  it("says which files Claude opened and how much of each, from the calls that worked", async () => {
    const asks = (id: string, name: string, input: unknown) =>
      ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } }) as unknown as SDKMessage;
    const gets = (id: string, tool_use_result: unknown, is_error = false) =>
      ({
        ...{ type: "user", tool_use_result },
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error }] },
      }) as unknown as SDKMessage;
    const { query } = fake([
      init,
      asks("1", "Read", { file_path: "/work/a.ts", offset: 11 }),
      gets("1", { type: "text", file: { filePath: "/work/a.ts", startLine: 11, numLines: 20, totalLines: 90 } }),
      asks("2", "Read", { file_path: "/work/gone.ts" }),
      gets("2", "Error: no such file", true),
      asks("3", "Grep", { pattern: "pay", path: "/work/b.ts" }),
      gets("3", { mode: "content", numFiles: 1 }),
      asks("4", "Read", { file_path: "/work/logo.png" }),
      gets("4", { type: "image", file: { base64: "" } }),
      asks("5", "Read", { file_path: "/work/never-answered.ts" }),
      result({ result: "Read." }),
    ]);
    const done = await runReadOnly(baseRequest, cfg(query));
    expect(done.opened).toEqual([
      { path: "/work/a.ts", from: 11, to: 30, total: 90 },
      { path: "/work/logo.png", from: 1, to: 1, total: 1 },
    ]);
    expect(readOnlyReplyOf({ type: "done", ...done })).toEqual(done);
    expect(() => readOnlyReplyOf({ type: "done", result: "", opened: [{ path: "a" }] })).toThrow("files it opened");
  });

  it("refuses to run when Claude Code is billing an API key instead of the subscription", async () => {
    const apiKeyInit = { type: "system", subtype: "init", apiKeySource: "user" } as unknown as SDKMessage;
    const { query } = fake([apiKeyInit, result({ result: "Paid" })]);
    await expect(runReadOnly(baseRequest, cfg(query))).rejects.toThrow(AuthError);
  });

  it("throws when the query fails or ends without a result", async () => {
    const failed = fake([init, { type: "result", subtype: "error_max_turns" } as unknown as SDKMessage]);
    await expect(runReadOnly(baseRequest, cfg(failed.query))).rejects.toThrow("Claude's read stopped: error_max_turns");
    const formless = fake([
      init,
      { type: "result", subtype: "error_max_structured_output_retries" } as unknown as SDKMessage,
    ]);
    await expect(runReadOnly(baseRequest, cfg(formless.query))).rejects.toThrow(
      "Claude's read didn't come back in the form MoonVane asked for",
    );
    const none = fake([init]);
    await expect(runReadOnly(baseRequest, cfg(none.query))).rejects.toThrow("Claude's read ended without a result");
  });

  it("aborts and reports the time limit when the query runs past timeoutMs", async () => {
    const { query } = fake([init], true);
    await expect(runReadOnly({ ...baseRequest, timeoutMs: 20 }, cfg(query))).rejects.toThrow(
      "Claude's read took longer than",
    );
  });
});

describe("readOnlyReplyOf", () => {
  it("returns the result and optional structuredOutput on done", () => {
    expect(readOnlyReplyOf({ type: "done", result: "hello" })).toEqual({ result: "hello" });
    expect(readOnlyReplyOf({ type: "done", result: "", structuredOutput: { ok: true } })).toEqual({
      result: "",
      structuredOutput: { ok: true },
    });
  });

  it("throws the host's error on failed and rejects malformed replies", () => {
    expect(() => readOnlyReplyOf({ type: "failed", error: "Claude's handoff stopped: error_max_turns" })).toThrow(
      "error_max_turns",
    );
    expect(() => readOnlyReplyOf(null)).toThrow("unreadable");
    expect(() => readOnlyReplyOf({ type: "done" })).toThrow("unexpected reply");
    expect(() => readOnlyReplyOf({ type: "written" })).toThrow("unexpected reply");
  });
});
