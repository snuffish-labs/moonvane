import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { storedMessages, toUIMessages } from "../../src/conversation/history.js";
import { withoutTurn } from "../../src/conversation/without-turn.js";
import { TranscriptFile } from "../fixtures/transcript.js";

// Before the imports above run: core and the Agent SDK read the home folder as they load.
const before = vi.hoisted(() => {
  const { HOME } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-without-turn-${process.pid}`;
  return HOME;
});
const home = process.env.HOME ?? "";
const folder = join(home, ".claude", "projects", "-work-shop");
beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
});
afterAll(() => {
  if (before === undefined) delete process.env.HOME;
  else process.env.HOME = before;
  rmSync(home, { recursive: true, force: true });
});

const textIn = (id: string) => readFileSync(join(folder, `${id}.jsonl`), "utf8");
const ids = () => readdirSync(folder).map((f) => f.replace(".jsonl", ""));

const sure = () => Promise.resolve();

/** The words left once the turn from `id` to `next` is taken out of `t`, with the copy's transcript. */
async function without(t: TranscriptFile, id: string, next: string | null) {
  const from = t.save(home);
  const original = textIn(from);
  const { sessionId, idOf, out } = await withoutTurn(from, { id, next }, await storedMessages(from), "Shop", sure);
  expect(textIn(from)).toBe(original);
  if (sessionId === null) return { said: [], raw: "", idOf, out };
  const said = toUIMessages(await storedMessages(sessionId)).map((m) =>
    m.parts.map((p) => (p.type === "text" ? p.content : p.type)).join(" "),
  );
  return { said, raw: textIn(sessionId), idOf, out };
}

/** Three turns, the middle one with a call and a thought. */
function three() {
  const t = new TranscriptFile("/work/shop");
  const one = t.you("one");
  t.attach({ type: "environment", content: "Linux" });
  t.claude("Answer to one");
  const two = t.you("two MANGO");
  t.attach({ type: "file", content: "MANGO" });
  t.call("t2", "Write", { file_path: "b.txt", content: "MANGO" });
  t.claude("Wrote MANGO");
  const three = t.you("three");
  t.call("t3", "Write", { file_path: "c.txt", content: "CEDAR" });
  t.claude("Answer to three");
  return { t, one, two, three };
}

it("takes a turn out of the middle, with its calls, their results and what came along", async () => {
  const { t, two, three: next } = three();
  const { said, raw, idOf, out } = await without(t, two, next);
  expect(said).toEqual(["one", "Answer to one", "three", "tool-call tool-result Answer to three"]);
  expect(raw).not.toContain("MANGO");
  expect(out.calls).toEqual([{ id: "t2", name: "Write", input: { file_path: "b.txt", content: "MANGO" } }]);
  expect(idOf.has(two)).toBe(false);
  expect(raw).toContain(idOf.get(next));
});

it("takes the first turn out, and the last", async () => {
  const first = three();
  expect((await without(first.t, first.one, first.two)).said[0]).toBe("two MANGO");
  const last = three();
  expect((await without(last.t, last.three, null)).said.at(-1)).toBe("tool-call tool-result Wrote MANGO");
});

it("leaves no copy of a conversation with nothing left in it", async () => {
  const t = new TranscriptFile("/work/shop");
  const only = t.you("one");
  t.claude("Answer to one");
  expect(await without(t, only, null)).toMatchObject({ said: [], raw: "" });
  expect(ids()).toEqual([t.id]);
});

it("takes out what you sent into the turn, and Claude Code's word that you stopped it", async () => {
  const t = new TranscriptFile("/work/shop");
  t.you("one");
  t.claude("Answer to one");
  const two = t.you("two");
  t.attach({ type: "queued_command", prompt: "Use MANGO", commandMode: "prompt" });
  t.claude("Looking");
  t.you([{ type: "text", text: "[Request interrupted by user]" }]);
  const next = t.you("three");
  const sent = randomUUID();
  t.attach({ type: "queued_command", prompt: "And four", commandMode: "prompt", source_uuid: sent });
  t.claude("Answer to three");
  const { said, raw, idOf } = await without(t, two, next);
  expect(said).toEqual(["one", "Answer to one", "three", "And four", "Answer to three"]);
  expect(idOf.get(sent)).toBe(sent);
  expect(raw).not.toMatch(/MANGO|interrupted/);
});

it("takes out a later report on what the turn started, with Claude's answer to it, and no other report", async () => {
  const t = new TranscriptFile("/work/shop");
  t.you("one");
  t.call("t1", "Bash", { command: "sleep 9", run_in_background: true });
  t.claude("Answer to one");
  const two = t.you("two");
  t.call("t2", "Bash", { command: "sleep 9", run_in_background: true });
  t.claude("Started it");
  const next = t.you("three");
  t.reportMidTurn("t2");
  t.claude("Answer to three");
  t.report("t2");
  t.call("t4", "Read", { file_path: "out.txt" });
  t.claude("MANGO is done");
  // What the answer to that report started is the turn's too.
  t.report("t4");
  t.claude("MANGO is read");
  t.report("t1");
  t.claude("The first is done");
  const { said, raw, out } = await without(t, two, next);
  expect(said.slice(-2)).toEqual(["three", "Answer to three The first is done"]);
  expect(raw).not.toMatch(/MANGO|t2|t4/);
  expect(raw).toContain("<tool-use-id>t1</tool-use-id>");
  expect(out.late.map((l) => l.texts)).toEqual([["MANGO is done"], ["MANGO is read"]]);
  expect(out.late.map((l) => l.calls.map((c) => c.id))).toEqual([["t4"], []]);
  expect(out.late[0]?.after[0]).toBe(next);
  // Of the turn itself, and of the answers to its reports.
  expect(out.spans).toHaveLength(3);
  expect(out.spans.every((s) => s.to !== null && s.from < s.to)).toBe(true);
});

it("leaves a command of Claude Code's own that you ran after the turn whole", async () => {
  const t = new TranscriptFile("/work/shop");
  const one = t.you("one");
  t.claude("Answer to one");
  t.you("<local-command-caveat>Run by the user.</local-command-caveat>", { isMeta: true });
  const usage = t.you("<command-name>/usage</command-name>");
  const next = t.you("two");
  t.claude("Answer to two");
  const { raw } = await without(t, one, usage);
  expect(raw).toContain("local-command-caveat");
  expect((await without(t, usage, next)).raw).not.toContain("local-command-caveat");
});

it("takes a turn out after a compact, and refuses one that Claude's summary has", async () => {
  const t = new TranscriptFile("/work/shop");
  const one = t.you("one");
  const answer = t.claude("Answer to one");
  t.compact("What came before", [one, answer]);
  const two = t.you("two");
  t.claude("Answer to two");
  const next = t.you("three");
  t.claude("Answer to three");
  const { said } = await without(t, two, next);
  expect(said).toEqual([
    "one",
    "Answer to one",
    expect.stringContaining("What came before"),
    "three",
    "Answer to three",
  ]);
  await expect(without(t, one, two)).rejects.toThrow("Claude goes on from a summary that has it");
});

it("refuses what it doesn't understand, and leaves no copy", async () => {
  const refused = async (said: string, build: (t: TranscriptFile) => void, after: (t: TranscriptFile) => void) => {
    const t = new TranscriptFile("/work/shop");
    const one = t.you("one");
    build(t);
    t.claude("Answer to one");
    const next = t.you("two");
    after(t);
    t.claude("Answer to two");
    await expect(without(t, one, next)).rejects.toThrow(said);
    expect(existsSync(join(folder, `${t.id}.jsonl`))).toBe(true);
    expect(ids()).not.toContainEqual(expect.not.stringMatching(t.id));
    rmSync(folder, { recursive: true });
  };
  const starts = (t: TranscriptFile) => t.call("t1", "Agent", { prompt: "Look" });
  await refused("reported on something it started together", starts, (t) => t.report("t1", "t9"));
  await refused("A subagent wrote to Claude after it", starts, (t) =>
    t.you('<agent-message from="a">Hi</agent-message>'),
  );
  await refused("A tool's result stands in another turn", starts, (t) =>
    t.you([{ type: "tool_result", tool_use_id: "t1", content: "Late" }]),
  );
  await refused("You wrote to Claude later", starts, (t) => {
    t.claude("Answer to two");
    t.report("t1");
    t.attach({ type: "queued_command", prompt: "Use CEDAR", commandMode: "prompt" });
  });
  const { t, two } = three();
  const stops = () => Promise.reject(new Error("It stops."));
  await expect(withoutTurn(t.save(home), { id: two, next: null }, [], null, stops)).rejects.toThrow();
  await expect(without(t, two, "gone")).rejects.toThrow("The message after it isn't in the saved session.");
  await expect(without(t, "gone", null)).rejects.toThrow("It isn't in the saved session.");
  expect(ids()).toEqual([t.id]);
});
