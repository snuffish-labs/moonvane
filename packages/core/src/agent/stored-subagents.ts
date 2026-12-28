import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { findTranscript } from "../conversation/cwd.js";
import { NO_RESPONSE, SYNTHETIC } from "../conversation/history.js";
import type { SubagentInfo } from "../protocol.js";
import { SubagentTracker } from "./subagents.js";

/** Longest line of a prompt that stands in for a task its call doesn't name. */
const TASK_CAP = 80;

type AgentInput = { description?: unknown; subagent_type?: unknown; prompt?: unknown };
type Block = {
  type?: string;
  id?: string;
  tool_use_id?: string;
  text?: string;
  is_error?: boolean;
  input?: AgentInput;
};

/** A line of a transcript, as far as an agent's story needs it. */
type Entry = {
  type?: string;
  timestamp?: string;
  isCompactSummary?: boolean;
  /** What came while Claude worked. */
  attachment?: { prompt?: unknown };
  message?: { model?: unknown; stop_reason?: unknown; content?: unknown };
  /** What the Agent tool gave back, beside the text Claude reads. */
  toolUseResult?: { status?: unknown; totalTokens?: unknown };
};

/** What Claude Code keeps beside an agent's transcript; its own agents, such as the one that compacts, have no call. */
type Meta = { toolUseId?: string; parentAgentId?: string };

function blocksOf(e: Entry | undefined): Block[] {
  const content = e?.message?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? (content as Block[]) : [];
}

const textOf = (e: Entry | undefined) =>
  blocksOf(e)
    .flatMap((b) => (b.type === "text" && b.text ? [b.text] : []))
    .join("\n")
    .trim();

const timeOf = (e: Entry | undefined) => Date.parse(e?.timestamp ?? "") || 0;

/** The lines of a transcript, those from before a compact too, which the SDK's own reader leaves out. */
async function entriesOf(file: string): Promise<Entry[]> {
  return (await readFile(file, "utf8")).split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line) as Entry];
    } catch {
      // Empty, or cut off by a quit while it was written, and Claude Code may have gone on after it.
      return [];
    }
  });
}

/** What was said in a conversation, without the line Claude Code adds when it has nothing to ask. */
const messagesOf = (entries: Entry[]) =>
  entries.filter((e) => (e.type === "user" || e.type === "assistant") && textOf(e) !== NO_RESPONSE);

type Agent = { id: string; call: string; parent: string | undefined; messages: Entry[] };
type Note = { at: number; text: string };

/** An agent's transcript with the call that started it; nothing for one that Claude Code ran for itself. */
async function storedAgent(file: string): Promise<Agent[]> {
  const beside = file.replace(/\.jsonl$/, ".meta.json");
  const meta = existsSync(beside) ? (JSON.parse(await readFile(beside, "utf8")) as Meta) : {};
  if (!meta.toolUseId) return [];
  const id = basename(file, ".jsonl").replace(/^agent-/, "");
  return [{ id, call: meta.toolUseId, parent: meta.parentAgentId, messages: messagesOf(await entriesOf(file)) }];
}

/** The last thing Claude Code told Claude about the end of a background agent, since `since`. */
function toldOf(id: string, notes: Note[], since: number) {
  const told = notes.findLast((n) => n.at >= since && n.text.includes(`<task-id>${id}</task-id>`))?.text ?? "";
  const tokens = /<subagent_tokens>(\d+)</.exec(told)?.[1];
  return { status: /<status>(\w+)</.exec(told)?.[1], tokens: tokens ? Number(tokens) : undefined };
}

/** How an agent ended. Text in its last entry is its answer only if something says so: it may have led to a tool call. */
function endOf(last: Entry | undefined, answered: boolean, told: string | undefined) {
  const said = last?.type === "assistant" && !blocksOf(last).some((b) => b.type === "tool_use") ? textOf(last) : "";
  if (said && last?.message?.model === SYNTHETIC) return { status: "failed", summary: said };
  if (told && told !== "completed") return { status: told, summary: said };
  const ended = answered || told === "completed" || last?.message?.stop_reason === "end_turn";
  return said && ended ? { status: "completed", summary: said } : { status: "stopped" };
}

/** What the conversations say about the agents: each call's input and result, and what Claude Code told of their ends. */
function recordOf(entries: Entry[]) {
  const all = entries.flatMap((e) => blocksOf(e).map((b) => ({ e, b })));
  const asked = new Map(all.flatMap(({ b }) => (b.type === "tool_use" && b.id ? [[b.id, b.input ?? {}]] : [])));
  // An error isn't an answer: Claude Code also writes one for a call that a quit left open.
  const answers = new Map(
    all.flatMap(({ e, b }) => (b.type === "tool_result" && b.tool_use_id && !b.is_error ? [[b.tool_use_id, e]] : [])),
  );
  const notes = entries.flatMap((e): Note[] => {
    // One that came while Claude worked is kept as a queued command, not as a message.
    const text = e.type === "user" ? textOf(e) : e.attachment?.prompt;
    return typeof text === "string" && text.includes("<task-id>") ? [{ at: timeOf(e), text }] : [];
  });
  return { asked, answers, notes };
}

/** An agent's messages by run: Claude can send an agent that ended another message, which starts it again. */
function runsOf(messages: Entry[]): Entry[][] {
  const runs: Entry[][] = [];
  for (const [i, e] of messages.entries()) {
    const before = messages[i - 1];
    const ended = before?.type === "assistant" && !blocksOf(before).some((b) => b.type === "tool_use");
    const sent = e.type === "user" && !e.isCompactSummary && !blocksOf(e).some((b) => b.type === "tool_result");
    if (!before || (ended && sent)) runs.push([e]);
    else runs.at(-1)?.push(e);
  }
  return runs;
}

/** What a live tracker would have heard about an agent, each message with when it came. */
function* heardOf(agent: Agent, record: ReturnType<typeof recordOf>): Generator<[number, object]> {
  const { id, call, parent, messages } = agent;
  const { description, subagent_type, prompt = textOf(messages[0]) } = record.asked.get(call) ?? {};
  const answer = record.answers.get(call);
  const background = answer?.toolUseResult?.status === "async_launched";
  const system = { type: "system", task_id: id };
  const runs = runsOf(messages);
  for (const run of runs) {
    const start = timeOf(run[0]);
    const end = timeOf(run.at(-1));
    yield [
      start,
      {
        ...{ ...system, subtype: "task_started", tool_use_id: call, task_type: "local_agent" },
        ...{ subagent_type, prompt, parent_task_id: parent, is_backgrounded: background },
        description: description ?? String(prompt).split("\n")[0]?.slice(0, TASK_CAP),
      },
    ];
    for (const e of run) yield [start, { ...e, parent_tool_use_id: call }];
    // The answer as the main thread got it, to the run that was the call's own.
    if (answer && !parent && run === runs[0]) yield [end, answer];
    const last = run === runs.at(-1);
    const told = toldOf(id, record.notes, start);
    const answered = !last || (Boolean(answer) && !background && timeOf(answer) >= start);
    yield [
      end,
      { ...system, subtype: "task_notification", ...endOf(run.at(-1), answered, last ? told.status : undefined) },
    ];
  }
  const tokens = toldOf(id, record.notes, 0).tokens ?? answer?.toolUseResult?.totalTokens;
  const calls = messages.flatMap(blocksOf).filter((b) => b.type === "tool_use").length;
  yield [
    timeOf(messages.at(-1)),
    { ...system, subtype: "task_progress", usage: { total_tokens: tokens, tool_uses: calls } },
  ];
}

/** The subagents a stored session ran, in start order and all ended, from the transcripts Claude Code keeps of them. */
export async function storedSubagents(session: string): Promise<SubagentInfo[]> {
  const own = findTranscript(session);
  const folder = join(own.replace(/\.jsonl$/, ""), "subagents");
  if (!existsSync(folder)) return [];
  const files = (await readdir(folder, { recursive: true })).filter((f) => /(^|[\\/])agent-[^\\/]*\.jsonl$/.test(f));
  const [main, ...found] = await Promise.all([entriesOf(own), ...files.map((f) => storedAgent(join(folder, f)))]);
  const agents = found.flat().sort((a, b) => timeOf(a.messages[0]) - timeOf(b.messages[0]));
  const record = recordOf([main, ...agents.map((a) => a.messages)].flat());

  let now = 0;
  const tracker = new SubagentTracker(
    () => undefined,
    () => now,
  );
  // The main thread's calls first, for the names they gave.
  for (const e of main) tracker.handle(e as SDKMessage);
  for (const agent of agents) {
    for (const [at, m] of heardOf(agent, record)) {
      now = at;
      tracker.handle(m as SDKMessage);
    }
  }
  return tracker.list();
}
