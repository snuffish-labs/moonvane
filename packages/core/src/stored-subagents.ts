import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { findTranscript } from "./cwd.js";
import { SYNTHETIC } from "./history.js";
import type { SubagentInfo } from "./protocol.js";
import { SubagentTracker } from "./subagents.js";

/** Longest line of a prompt that stands in for a task its call doesn't name. */
const TASK_CAP = 80;

type AgentInput = { description?: unknown; subagent_type?: unknown; prompt?: unknown };
type Block = { type?: string; id?: string; tool_use_id?: string; text?: string; input?: AgentInput };

/** A line of a transcript, as far as an agent's story needs it. */
type Entry = {
  type?: string;
  timestamp?: string;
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

/** The messages in a transcript, those from before a compact too, which the SDK's own reader leaves out. */
async function entriesOf(file: string): Promise<Entry[]> {
  const lines = (await readFile(file, "utf8")).split("\n").filter((l) => l.trim());
  return lines.flatMap((line, i) => {
    try {
      const e = JSON.parse(line) as Entry;
      return e.type === "user" || e.type === "assistant" ? [e] : [];
    } catch (err) {
      // A quit can cut off the line that was being written; anywhere else the file is broken.
      if (i === lines.length - 1) return [];
      throw err;
    }
  });
}

type Agent = { id: string; call: string; parent: string | undefined; entries: Entry[] };

/** An agent's transcript with the call that started it; nothing for one that Claude Code ran for itself. */
async function storedAgent(file: string): Promise<Agent[]> {
  const beside = file.replace(/\.jsonl$/, ".meta.json");
  const meta = existsSync(beside) ? (JSON.parse(await readFile(beside, "utf8")) as Meta) : {};
  if (!meta.toolUseId) return [];
  const id = basename(file, ".jsonl").replace(/^agent-/, "");
  return [{ id, call: meta.toolUseId, parent: meta.parentAgentId, entries: await entriesOf(file) }];
}

/** The last thing Claude Code told Claude about the end of a background agent. */
function toldOf(id: string, texts: string[]): { status: string | undefined; tokens: number | undefined } {
  const told = texts.findLast((t) => t.includes(`<task-id>${id}</task-id>`)) ?? "";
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
  const results = new Map(
    all.flatMap(({ e, b }) => (b.type === "tool_result" && b.tool_use_id ? [[b.tool_use_id, e]] : [])),
  );
  const notes = all.flatMap(({ e, b }) => (e.type === "user" && b.text?.includes("<task-id>") ? [b.text] : []));
  return { asked, results, notes };
}

/** What a live tracker would have heard about an agent, each message with when it came. */
function* heardOf(
  { id, call, parent, entries }: Agent,
  record: ReturnType<typeof recordOf>,
): Generator<[number, object]> {
  const { description, subagent_type, prompt = textOf(entries[0]) } = record.asked.get(call) ?? {};
  const result = record.results.get(call);
  const background = result?.toolUseResult?.status === "async_launched";
  const start = timeOf(entries[0]);
  const end = timeOf(entries.at(-1));
  yield [
    start,
    {
      ...{ type: "system", subtype: "task_started", task_id: id, tool_use_id: call, task_type: "local_agent" },
      ...{ subagent_type, prompt, parent_task_id: parent, is_backgrounded: background },
      description: description ?? String(prompt).split("\n")[0]?.slice(0, TASK_CAP),
    },
  ];
  for (const e of entries) yield [start, { ...e, parent_tool_use_id: call }];
  // The answer as the main thread got it.
  if (result && !parent) yield [end, result];
  const told = toldOf(id, record.notes);
  const calls = entries.flatMap(blocksOf).filter((b) => b.type === "tool_use").length;
  yield [
    end,
    {
      ...{ type: "system", subtype: "task_notification", task_id: id },
      ...endOf(entries.at(-1), Boolean(result) && !background, told.status),
      usage: { total_tokens: told.tokens ?? result?.toolUseResult?.totalTokens, tool_uses: calls },
    },
  ];
}

/** The subagents a stored session ran, in start order and all ended, from the transcripts Claude Code keeps of them. */
export async function storedSubagents(session: string): Promise<SubagentInfo[]> {
  const own = findTranscript(session);
  const folder = join(own.replace(/\.jsonl$/, ""), "subagents");
  if (!existsSync(folder)) return [];
  const files = (await readdir(folder, { recursive: true })).filter((f) => /(^|[\\/])agent-[^\\/]*\.jsonl$/.test(f));
  const [main, ...found] = await Promise.all([entriesOf(own), ...files.map((f) => storedAgent(join(folder, f)))]);
  const agents = found.flat().sort((a, b) => timeOf(a.entries[0]) - timeOf(b.entries[0]));
  const record = recordOf([main, ...agents.map((a) => a.entries)].flat());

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
