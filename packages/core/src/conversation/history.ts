import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { SDKSessionInfo, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { type DslNode, type DslValue, parseDsl } from "@moonvane/dsl";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { TOKEN_REJECTED } from "../agent/agui.js";
import { isObject } from "../json-file.js";
import {
  type AskAround,
  COMPACT_FLAG,
  type CompactInfo,
  isToKnow,
  NOTES_LEAD,
  NOTICE_FLAG,
  type PreviewLine,
  type RecentFolder,
  SAID_FLAG,
  type SaidBy,
  SEARCH_MIN,
  type SessionMatch,
  type SessionPreview,
  STEERED_FLAG,
  type StoredSession,
  TURN_FLAG,
  type TurnEnd,
  type TurnInfo,
} from "../protocol.js";
import {
  antigravityFolderHistory,
  antigravityHistoryMessages,
  antigravityHistoryPreview,
  antigravityHistorySession,
  listAntigravityHistory,
  searchAntigravityHistory,
} from "../providers/antigravity/history.js";
import { capResult } from "../session/caps.js";
import { askedLines, withoutLines } from "./asked-lines.js";
import { PROJECTS_ROOT } from "./cwd.js";
import { readSaid, unattributed } from "./said.js";
import { wholeConversation } from "./whole-conversation.js";

/** Sessions the History panel lists, and the messages a preview or a switch loads. */
const LIST_LIMIT = 300;
const MESSAGE_LIMIT = 300;
/** Longest title and search query; the page's label cap. */
const TITLE_LIMIT = 200;
/** Longest tool output a stored message keeps. A live one keeps more, but here all of a session's come at once. */
const OUTPUT_LIMIT = 2000;
/** How many messages after the first History's preview shows, and the longest text of each. */
const PREVIEW_RECENT = 6;
const PREVIEW_TEXT = 400;
/** The longest text of a message around an ask in Needs you's Earlier, where it is there to be read. */
const AROUND_TEXT = 4000;

export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVIDER_SESSION_ID = /^[^\s/\\.\0][^\r\n/\\\0]{0,199}$/;

/** True for either a Claude Code UUID or a safe non-empty provider session id (such as an ACP session id). */
export function isHistorySessionId(id: string): boolean {
  return SESSION_ID.test(id) || (PROVIDER_SESSION_ID.test(id) && !id.includes(".."));
}

export type ListFn = (opts: { limit?: number; dir?: string; includeWorktrees?: boolean }) => Promise<SDKSessionInfo[]>;
export type InfoFn = (id: string, opts: { dir?: string }) => Promise<SDKSessionInfo | undefined>;

/** A session's title as Claude Code names it (its custom title, summary or first prompt); null before it has one. */
const titleOf = (s: SDKSessionInfo): string | null =>
  // A name you gave it stays as you wrote it.
  [unattributed(s.customTitle ?? ""), ...[s.summary, s.firstPrompt].map((t) => withoutLines(unattributed(t ?? "")))]
    .map((text) => text.slice(0, TITLE_LIMIT))
    .find((text) => text && !text.startsWith(NOTES_LEAD)) ?? null;
export type MessagesFn = (id: string) => Promise<SessionMessage[]>;

const agentSdk = () => import("@anthropic-ai/claude-agent-sdk");

/** The sessions among `all` History lists: those with a folder to continue in that no other tool ran for itself. */
const stored = (all: SDKSessionInfo[]): StoredSession[] =>
  all.flatMap((s) =>
    s.cwd && !toolFolder(s.cwd)
      ? [
          {
            sessionId: s.sessionId,
            title: titleOf(s) ?? "Untitled session",
            ...(s.firstPrompt ? { firstPrompt: unattributed(s.firstPrompt) } : {}),
            cwd: s.cwd,
            lastModified: s.lastModified,
            gitBranch: s.gitBranch ?? null,
          },
        ]
      : [],
  );

/** A session's transcripts, one in each project folder it was worked on in, and what tells that they or its name changed. */
type Stamp = { paths: string[]; at: string };

/** The stamp of each session under `root`, by its id. */
async function stampsIn(root: string): Promise<Map<string, Stamp>> {
  const found = new Map<string, Transcript[]>();
  for (const one of await transcripts(root))
    if (SESSION_ID.test(one.id)) found.set(one.id, [...(found.get(one.id) ?? []), one]);
  const each = [...found].map(async ([id, all]): Promise<[string, Stamp]> => {
    const own = all.map(({ path }) => path).sort();
    // Claude Code can keep the name you gave a session in its folder.
    const names = all.flatMap(({ folder }) => (folder ? [join(folder, "custom-title.json")] : []));
    const at = await Promise.all([...own, ...names].map((file) => stat(file).catch(ifGone(null))));
    return [id, { paths: own, at: [...own, ...at.map((one) => one && `${one.mtimeMs} ${one.size}`)].join() }];
  });
  return new Map(await Promise.all(each));
}

/** How much of a transcript's end says whether its session went on in another one, which Claude Code then lists instead. */
const END = 65_536;

async function goesOn(path: string): Promise<boolean> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const { buffer, bytesRead } = await file.read({ position: Math.max(0, size - END), buffer: Buffer.alloc(END) });
    return buffer.subarray(0, bytesRead).includes('"type":"continued-in"');
  } finally {
    await file.close();
  }
}

/** With more transcripts changed than this, one read of them all is quicker than one of each. */
const FEW = 20;

function mergeStored(primary: StoredSession[], extra: StoredSession[]): StoredSession[] {
  if (extra.length === 0) return primary;
  const seen = new Set(primary.map((s) => s.sessionId));
  const merged = [...primary, ...extra.filter((s) => !seen.has(s.sessionId))];
  return merged.sort((a, b) => b.lastModified - a.lastModified).slice(0, LIST_LIMIT);
}

/**
 * Reads every project's sessions, newest first, and asks the disk again only about those whose transcript in `root`
 * changed since the last time. Sessions with no folder are left out (nothing to continue in), and so are those another
 * tool ran in a folder of its own: they are not the user's work.
 */
export function historyReader(
  root: string,
  list: ListFn = async (o) => (await agentSdk()).listSessions(o),
  info: InfoFn = async (i, o) => (await agentSdk()).getSessionInfo(i, o),
  extra: () => Promise<StoredSession[]> | StoredSession[] = () => [],
): () => Promise<StoredSession[]> {
  let kept: { stamps: Map<string, Stamp>; sessions: Map<string, SDKSessionInfo> } | null = null;

  /** Brings what is kept up to date with `stamps`; null when all has to be read anew. */
  const update = async (stamps: Map<string, Stamp>): Promise<SDKSessionInfo[] | null> => {
    if (!kept) return null;
    const { stamps: before, sessions } = kept;
    // Older ones that the list had no room for may take the place of one that is gone.
    if ([...before.keys()].some((id) => !stamps.has(id))) return null;
    const news = [...stamps].filter(([id, stamp]) => before.get(id)?.at !== stamp.at);
    if (news.length > FEW) return null;
    // Asked for one, Claude Code has it from any of its folders, and also when it went on in another session.
    for (const [, { paths }] of news) if (paths.length > 1 || (paths[0] && (await goesOn(paths[0])))) return null;
    const changed = news.map(([id]) => id);
    const now = await Promise.all(changed.map((id) => info(id, {})));
    changed.forEach((id, i) => {
      if (now[i]) sessions.set(id, now[i]);
      else sessions.delete(id);
    });
    kept = { stamps, sessions };
    return [...sessions.values()];
  };

  const read = async (): Promise<StoredSession[]> => {
    // Before the sessions, so what is written meanwhile counts as changed the next time.
    // A folder that can't be read is Claude Code's to skip.
    const stamps = await stampsIn(root).catch(() => null);
    const updated = stamps && (await update(stamps).catch(() => null));
    let primary: StoredSession[];
    if (updated) {
      primary = newest(updated);
    } else {
      const all = await list({ limit: LIST_LIMIT });
      // Claude Code may keep them elsewhere, where a change wouldn't be seen.
      kept =
        stamps && all.length > 0 && all.every((s) => stamps.has(s.sessionId))
          ? { stamps, sessions: new Map(all.map((s) => [s.sessionId, s])) }
          : null;
      primary = newest(all);
    }
    return mergeStored(primary, await extra());
  };
  const newest = (all: SDKSessionInfo[]) =>
    stored(all.sort((a, b) => b.lastModified - a.lastModified).slice(0, LIST_LIMIT));

  let last: Promise<unknown> = Promise.resolve();
  return () => {
    // One after another: two at once would each bring the same list up to date.
    const next = last.then(read, read);
    last = next;
    return next;
  };
}

/** Every project's sessions, as `historyReader` reads them, merged with recorded Antigravity sessions. */
export const listHistory = historyReader(PROJECTS_ROOT, undefined, undefined, listAntigravityHistory);

/**
 * All the sessions kept for `dir`, a real path, its other worktrees' left out. Claude Code names a
 * project's folder with some characters replaced, so one for a folder with a similar path can be among them.
 */
export async function folderHistory(
  dir: string,
  list?: ListFn,
  extra?: (cwd: string) => StoredSession[],
): Promise<StoredSession[]> {
  const readClaude = list ?? (async (o) => (await agentSdk()).listSessions(o));
  const primary = stored(await readClaude({ dir, includeWorktrees: false }));
  const others = extra ? extra(dir) : list === undefined ? antigravityFolderHistory(dir) : [];
  return mergeStored(primary, others);
}

/** The past session `id`, however old and in whichever folder; null when it's gone or History wouldn't list it. */
export async function historySession(
  id: string,
  info?: InfoFn,
  extra?: (id: string) => StoredSession | null,
): Promise<StoredSession | null> {
  if (SESSION_ID.test(id)) {
    const readInfo = info ?? (async (i, o) => (await agentSdk()).getSessionInfo(i, o));
    const s = await readInfo(id, {});
    const found = s ? stored([s])[0] : undefined;
    if (found) return found;
  }
  if (extra) return extra(id);
  return info === undefined ? antigravityHistorySession(id) : null;
}

/**
 * What the session `id`, working in `dir`, is about, named as History will name it: the sidebar's row
 * for a live session. Null while it has no title yet, or no transcript.
 */
export async function sessionTitle(id: string, dir: string, info?: InfoFn): Promise<string | null> {
  if (SESSION_ID.test(id)) {
    const readInfo = info ?? (async (i, o) => (await agentSdk()).getSessionInfo(i, o));
    const s = await readInfo(id, { dir });
    if (s) return titleOf(s);
  }
  return info === undefined ? (antigravityHistorySession(id)?.title ?? null) : null;
}

/**
 * The folders Claude Code worked in, newest first, one entry each, for starting a session (plan step 5). Folders that
 * are gone are left out: a session can't start there.
 */
export function recentFolders(
  sessions: readonly StoredSession[],
  exists: (path: string) => boolean,
  limit: number,
): RecentFolder[] {
  const seen = new Map<string, RecentFolder>();
  for (const s of [...sessions].sort((a, b) => b.lastModified - a.lastModified)) {
    const known = seen.get(s.cwd);
    if (known) known.sessions += 1;
    else if (seen.size < limit && exists(s.cwd)) {
      seen.set(s.cwd, { path: s.cwd, name: basename(s.cwd) || s.cwd, lastUsed: s.lastModified, sessions: 1 });
    }
  }
  return [...seen.values()];
}

/**
 * A folder another tool runs Claude Code in for itself, not a project of the user's: inside claude-mem's own folder
 * (its observer sessions run in `~/.claude-mem/observer-sessions`), or named only by a number after a dash, as they
 * were before ("-2233").
 */
const toolFolder = (path: string) => /^-\d+$/.test(basename(path)) || path.split(/[\\/]/).includes(".claude-mem");

/** Harness text Claude Code stores as user turns: slash-command wrappers, reminders, shell echoes, a subagent's report. */
const HARNESS =
  /^\s*<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|system-reminder|bash-stdout|bash-stderr|task-notification|agent-message)\b/;

/** A `! <cmd>` run, from this app or Claude Code's own `!` mode: shown as the command the user typed. */
const BASH_INPUT = /^\s*<bash-input>([\s\S]*?)<\/bash-input>/;
const unescapeTags = (s: string) => s.replace(/<\\\/(bash-input|bash-stdout|bash-stderr)>/g, "</$1>");

export type Block = { type?: string; [k: string]: unknown };

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Block[])
    .map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : b.type === "image" ? "[image]" : ""))
    .join("\n");
}

export const blocksOf = (content: unknown): Block[] =>
  typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? (content as Block[]) : [];

/** What Claude Code writes as the user's message when they stop a turn. */
export const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/;

/** One block of a user entry as a part; a tool result goes to `open`, the assistant message that made the call. */
function userPart(b: Block, open: UIMessage | null): MessagePart | null {
  if (b.type === "tool_result") {
    open?.parts.push({
      type: "tool-result",
      toolCallId: String(b.tool_use_id ?? ""),
      content: capResult(resultText(b.content), OUTPUT_LIMIT),
      state: b.is_error ? "error" : "complete",
    });
    return null;
  }
  if (b.type === "image") return { type: "text", content: "[image]" };
  if (b.type !== "text" || typeof b.text !== "string") return null;
  const bash = BASH_INPUT.exec(b.text);
  if (bash) return { type: "text", content: `! ${unescapeTags(bash[1] ?? "")}` };
  if (INTERRUPTED.test(b.text.trim())) return null;
  return b.text.trim() && !HARNESS.test(b.text) ? { type: "text", content: b.text } : null;
}

function assistantPart(b: Block): MessagePart | null {
  if (b.type === "text" && typeof b.text === "string") return { type: "text", content: b.text };
  if (b.type === "thinking" && typeof b.thinking === "string") return { type: "thinking", content: b.thinking };
  if (b.type !== "tool_use") return null;
  const input = (b.input ?? {}) as Record<string, unknown>;
  return {
    type: "tool-call",
    id: String(b.id ?? ""),
    name: String(b.name ?? "tool"),
    arguments: JSON.stringify(input),
    input,
    state: "input-complete",
  };
}

/** The model Claude Code names on the messages it writes itself, such as an API error. */
export const SYNTHETIC = "<synthetic>";

/** The one line Claude Code writes as Claude that isn't about something going wrong. */
export const NO_RESPONSE = "No response requested.";

/** What the SDK hands over with a stored entry but leaves out of its types. */
type StoredFacts = {
  timestamp?: unknown;
  isCompactSummary?: unknown;
  isQueuedCommand?: unknown;
  /** On a compact's summary, from `wholeConversation`. */
  compactMetadata?: unknown;
};

function writtenAt(m: object): number | null {
  const at = Date.parse(String((m as StoredFacts).timestamp));
  return Number.isNaN(at) ? null : at;
}

/** `wake`: something that may make Claude Code go on by itself, such as a finished background task. */
type EntryKind = "work" | "wake" | "stopped" | "error" | "nothing";

/** What a user entry without words of the user's says about the turn. */
function userEntryKind(blocks: Block[]): EntryKind {
  if (blocks.some((b) => typeof b.text === "string" && INTERRUPTED.test(b.text.trim()))) return "stopped";
  return blocks.some((b) => b.type === "tool_result") ? "work" : "wake";
}

/** Claude Code writes an API error, a used-up limit and a failed login as Claude's words, under its own model name. */
function assistantEntryKind(m: SessionMessage, blocks: Block[]): EntryKind {
  if ((m.message as { model?: unknown } | undefined)?.model !== SYNTHETIC) return "work";
  return blocks.some((b) => b.text === NO_RESPONSE) ? "nothing" : "error";
}

/** What the session itself says, as a message in the chat. */
export const notice = (text: string): UIMessage => ({
  id: `notice-${randomUUID()}`,
  role: "system",
  parts: [{ type: "text", content: text }],
  createdAt: new Date(),
  metadata: { [NOTICE_FLAG]: true },
});

/**
 * The chat once Claude Code goes on in its last turn after `error` broke it: a notice says so where it happened, in
 * place of the error's text, which Claude Code writes as Claude's words.
 */
export function wentOnAfter(messages: readonly UIMessage[], error: string): UIMessage[] {
  const said = notice(`An error stopped Claude before it went on${error ? `: ${error}` : "."}`);
  const own = (p: UIMessage["parts"][number]) => p.type === "text" && p.content.trim() === error;
  const asked = messages.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  const at = messages.findLastIndex((m, i) => i > asked && m.role === "assistant" && m.parts.some(own));
  const broke = messages[at];
  if (!broke) return [...messages, said];
  const rest = { ...broke, parts: broke.parts.filter((p) => !own(p)) };
  return [...messages.slice(0, at), rest, said, ...messages.slice(at + 1)];
}

/** What Claude Code writes before a summary, for Claude. */
const SUMMARY_LEAD = /^This session is being continued from a previous conversation[^\n]*\n+/;
const SUMMARY_REMINDER = /^<system-reminder>[\s\S]*?<\/system-reminder>\s*/;
/** How a paragraph after a summary starts, which tells Claude how to go on. */
const SUMMARY_TAIL =
  /^(If you need specific details from before compaction|The messages after this summary are|Recent messages are preserved|(Please c|C)ontinue the conversation from where)/;

/** What the summary says, without what Claude Code writes around it. All of it where that leaves nothing. */
function summaryIn(text: string): string {
  const body = text
    .replace(SUMMARY_LEAD, "")
    .replace(SUMMARY_REMINDER, "")
    .replace(/^Summary:\s*/, "");
  const paragraphs = body.trim().split(/\n{2,}/);
  while (SUMMARY_TAIL.test(paragraphs.at(-1) ?? "")) paragraphs.pop();
  return paragraphs.join("\n\n") || text;
}

/** The summary Claude goes on from after a compact: the session's own word, so nothing takes it for yours. */
export function compactMessage(
  m: Pick<SessionMessage, "uuid" | "message">,
  before: unknown,
  after: unknown,
): UIMessage {
  const text = resultText(blocksOf((m.message as { content?: unknown } | undefined)?.content));
  const at = writtenAt(m);
  const info: CompactInfo = {
    ...(at !== null && { at }),
    ...(typeof before === "number" && { before }),
    ...(typeof after === "number" && { after }),
  };
  return {
    id: m.uuid,
    role: "system",
    parts: [{ type: "text", content: summaryIn(text) }],
    metadata: { [COMPACT_FLAG]: info },
  };
}

/** Claude went on in the turn it compacted in, so the turn stays whole and the compact stands before it. */
function compactFirst(messages: readonly UIMessage[]): UIMessage[] {
  const asked = messages.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  const turn = messages.slice(Math.max(asked, 0));
  const isCompact = (m: UIMessage) => m.metadata?.[COMPACT_FLAG] !== undefined;
  return [...messages.slice(0, Math.max(asked, 0)), ...turn.filter(isCompact), ...turn.filter((m) => !isCompact(m))];
}

/** How each stored turn went, read from the times of its entries; a turn with an entry without a time gets none. */
class StoredTurns {
  private turn: {
    message: UIMessage;
    startedAt: number;
    last: number;
    wokenAt: number | null;
    end: TurnEnd;
    error?: string | undefined;
    answered?: true;
  } | null = null;

  /**
   * A user's message starts a turn, unless it was sent into the running one. A `! <cmd>` run asks Claude nothing.
   */
  user(message: UIMessage, at: number | null, m: SessionMessage): string | undefined {
    if ((m as StoredFacts).isQueuedCommand) {
      message.metadata = { [STEERED_FLAG]: true };
      return this.entry(at, "work");
    }
    this.close();
    const first = message.parts[0];
    const bash = first?.type === "text" && first.content.startsWith("! ");
    if (at === null || bash) return undefined;
    this.turn = { message, startedAt: at, last: at, wokenAt: null, end: "done" };
    return undefined;
  }

  /** Claude finished an answer in the turn. */
  answered(): void {
    if (this.turn) this.turn.answered = true;
  }

  /** `text` is what the entry says, for an `error` one. What had broken the turn, when this entry goes on after it. */
  entry(at: number | null, kind: EntryKind, text = ""): string | undefined {
    const t = this.turn;
    if (!t || kind === "nothing") return undefined;
    const before = kind === "wake" ? undefined : t.error;
    if (at === null || at < t.last) this.turn = null;
    else if (kind === "wake") t.wokenAt = at;
    else {
      // The time Claude Code lay still before it went on by itself isn't work.
      if (t.wokenAt !== null) t.startedAt += t.wokenAt - t.last;
      t.wokenAt = null;
      t.last = at;
      t.end = kind === "work" ? "done" : kind;
      t.error = kind === "error" && !TOKEN_REJECTED.test(text) ? text : undefined;
    }
    return before;
  }

  close(): void {
    const t = this.turn;
    this.turn = null;
    if (!t || t.last === t.startedAt) return;
    const { startedAt, last: endedAt, end, error, answered } = t;
    const more = { ...(error === undefined ? {} : { error }), ...(answered && { answered }) };
    t.message.metadata = { [TURN_FLAG]: { startedAt, endedAt, end, ...more, stored: true } satisfies TurnInfo };
  }
}

/** The chat of a stored session, built entry by entry. */
class StoredChat {
  private out: UIMessage[] = [];
  /** Claude's message, which its next entries still go into. */
  private open: UIMessage | null = null;
  /** A compact came in the newest turn, and Claude hasn't gone on since. */
  private compacted = false;
  private turns = new StoredTurns();

  summary(m: SessionMessage): void {
    const tokens = (m as StoredFacts).compactMetadata;
    const { preTokens, postTokens } = isObject(tokens) ? tokens : {};
    this.out.push(compactMessage(m, preTokens, postTokens));
    this.compacted = true;
  }

  user(m: SessionMessage, blocks: Block[]): void {
    const at = writtenAt(m);
    const parts = blocks.flatMap((b) => userPart(b, this.open) ?? []);
    if (parts.length === 0) {
      this.goOnAfter(this.turns.entry(at, userEntryKind(blocks)));
      return;
    }
    const message: UIMessage = { id: m.uuid, role: "user", parts };
    this.out.push(message);
    this.goOnAfter(this.turns.user(message, at, m));
    this.open = null;
    if (!message.metadata?.[STEERED_FLAG]) this.compacted = false;
  }

  claude(m: SessionMessage, blocks: Block[]): void {
    if (this.compacted) this.out = compactFirst(this.out);
    this.compacted = false;
    this.goOnAfter(this.turns.entry(writtenAt(m), assistantEntryKind(m, blocks), resultText(blocks).trim()));
    if ((m.message as { stop_reason?: unknown } | undefined)?.stop_reason === "end_turn") this.turns.answered();
    if (!this.open) {
      this.open = { id: m.uuid, role: "assistant", parts: [] };
      this.out.push(this.open);
    }
    this.open.parts.push(...blocks.flatMap((b) => assistantPart(b) ?? []));
  }

  private goOnAfter(error: string | undefined): void {
    if (error === undefined) return;
    this.out = wentOnAfter(this.out, error);
    this.open = null;
  }

  messages(): UIMessage[] {
    this.turns.close();
    return this.out.filter((m) => m.parts.length > 0);
  }
}

/**
 * A stored session as the chat's UIMessages: user text, Claude's text, thinking and tool calls with
 * their results. Subagent turns and harness wrappers are left out; images become "[image]";
 * long tool output is cut like live tool output. A compact's summary is a message of the session's own.
 */
export function toUIMessages(msgs: SessionMessage[], limit = MESSAGE_LIMIT): UIMessage[] {
  const chat = new StoredChat();
  for (const m of msgs) {
    if (m.parent_tool_use_id) continue;
    const blocks = blocksOf((m.message as { content?: unknown } | undefined)?.content);
    if ((m as StoredFacts).isCompactSummary) chat.summary(m);
    else if (m.type === "user") chat.user(m, blocks);
    else if (m.type === "assistant") chat.claude(m, blocks);
  }
  const all = chat.messages();
  return all.length > limit ? all.slice(all.length - limit) : all;
}

/** Whether an entry holds words of the user's, or in their place, that begin a turn. */
function beginsTurn(m: SessionMessage, blocks: Block[]): boolean {
  if (m.type !== "user" || userEntryKind(blocks) !== "wake") return false;
  const { isCompactSummary, isQueuedCommand } = m as StoredFacts;
  return !isCompactSummary && !isQueuedCommand && blocks.some((b) => userPart(b, null)?.type === "text");
}

/** A call Claude made. `open`: its turn ended before the call did, as when MoonVane closes on a card. */
export type TurnCall = { name: string; input: unknown; open: boolean };

/** The entries of the last turn in these stored messages. A subagent's are its own. */
function lastTurn(stored: SessionMessage[]) {
  const all = stored
    .filter((m) => !m.parent_tool_use_id)
    .map((m) => ({ m, blocks: blocksOf((m.message as { content?: unknown } | undefined)?.content) }));
  return all.slice(
    Math.max(
      all.findLastIndex(({ m, blocks }) => beginsTurn(m, blocks)),
      0,
    ),
  );
}

/** Extracts tool calls from the last turn of recorded Antigravity UIMessages. */
function antigravityLastCalls(messages: readonly UIMessage[]): TurnCall[] {
  const start = Math.max(
    messages.findLastIndex((m) => m.role === "user"),
    0,
  );
  const turn = messages.slice(start);
  const results = new Set(
    turn.flatMap((m) => m.parts.flatMap((p) => (p.type === "tool-result" ? [p.toolCallId] : []))),
  );
  return turn.flatMap((m) =>
    m.role === "assistant"
      ? m.parts.flatMap((p) => {
          if (p.type !== "tool-call") return [];
          let input: unknown = p.arguments;
          if (typeof p.arguments === "string") {
            try {
              input = JSON.parse(p.arguments);
            } catch {
              input = p.arguments;
            }
          }
          return [{ name: p.name, input, open: !results.has(p.id) }];
        })
      : [],
  );
}

/** The calls the agent made in the last turn of the stored session `id`, in order. */
export async function lastCalls(id: string, read?: MessagesFn): Promise<TurnCall[]> {
  if (read === undefined) {
    const agy = antigravityHistoryMessages(id);
    if (agy !== null) return antigravityLastCalls(agy);
  }
  const turn = lastTurn(await storedMessages(id, read));
  const spokeLast = turn.findLastIndex(({ m }) => m.type === "assistant");
  // A quit stops the turn, and Claude Code then stores an error for what still ran. One Claude went on after is its answer.
  const isOpen = (call: unknown) => {
    const at = turn.findIndex(({ blocks }) => blocks.some((b) => b.type === "tool_result" && b.tool_use_id === call));
    const failed = turn[at]?.blocks.some((b) => b.tool_use_id === call && b.is_error === true);
    return at === -1 || (failed === true && at > spokeLast);
  };
  return turn.flatMap(({ m, blocks }) =>
    m.type === "assistant"
      ? blocks.flatMap((b) =>
          b.type === "tool_use" ? [{ name: String(b.name), input: b.input, open: isOpen(b.id) }] : [],
        )
      : [],
  );
}

/**
 * All that the call `call` gave back in the stored session `id`, which a message in the chat holds only the start and
 * end of when it is long. Null while the call has no result there.
 */
export async function callOutput(id: string, call: string, read?: MessagesFn): Promise<string | null> {
  if (read === undefined) {
    const agy = antigravityHistoryMessages(id);
    if (agy !== null) {
      const part = agy.flatMap((m) => m.parts).find((p) => p.type === "tool-result" && p.toolCallId === call);
      return part && part.type === "tool-result" ? resultText(part.content) : null;
    }
  }
  const stored = await storedMessages(id, read);
  const result = stored
    .flatMap((m) => blocksOf((m.message as { content?: unknown } | undefined)?.content))
    .find((b) => b.type === "tool_result" && b.tool_use_id === call);
  return result ? resultText(result.content) : null;
}

export { antigravityHistorySession };

/** The full id of the model Claude answered with last in these stored messages; null when it never did. */
export function lastModel(stored: SessionMessage[]): string | null {
  // A subagent can run on another.
  const models = stored.flatMap((m) =>
    m.type === "assistant" && !m.parent_tool_use_id ? [(m.message as { model?: unknown } | undefined)?.model] : [],
  );
  return models.findLast((m): m is string => typeof m === "string" && m !== SYNTHETIC) ?? null;
}

/** The words of a user message, without image placeholders, for matching a live message to a stored one. */
export function promptText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" && p.content !== "[image]" ? p.content : ""))
    .join("")
    .trim();
}

/**
 * Where a rewind to just before a user message cuts the stored session: the uuid of the last
 * main-thread entry before that message, or null when the message opened the session.
 * The message is found by its id (this app stamps its own uuid on what it sends); failing that,
 * by its place from the end among the user messages, and then its words must match.
 */
export function rewindPoint(
  raw: SessionMessage[],
  target: { messageId: string; fromEnd: number; text: string },
): string | null {
  const users = toUIMessages(raw, Infinity).filter((m) => m.role === "user");
  let hit = users.find((m) => m.id === target.messageId);
  if (!hit) {
    const byPlace = users[users.length - 1 - target.fromEnd];
    if (byPlace && unattributed(promptText(byPlace)) === target.text.trim()) hit = byPlace;
  }
  if (!hit) throw new Error("That message is not in the saved session, so it cannot be rewound to.");
  const at = raw.findIndex((m) => m.uuid === hit.id);
  return raw.slice(0, Math.max(at, 0)).findLast((m) => !m.parent_tool_use_id)?.uuid ?? null;
}

/** A session's stored messages, unconverted, for finding a rewind point. */
export async function storedMessages(id: string, read: MessagesFn = wholeConversation): Promise<SessionMessage[]> {
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  return read(id);
}

const SEARCH_WORKERS = 8;
const SNIPPET_SIDE = 60;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `fallback` when the file or folder is gone; any other failure, such as no permission, goes on to History. */
const ifGone =
  <T>(fallback: T) =>
  (err: unknown): T => {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return fallback;
    throw err;
  };

/** `folder` is what Claude Code keeps beside the transcript, such as its subagents' ones; null when it has none. */
type Transcript = { id: string; path: string; folder: string | null };
type DirCache = { mtimeMs: number; entries: Transcript[] };
const dirCache = new Map<string, Map<string, DirCache>>();
const SETTLED_MS = 1000;

/** Each session's transcript, from one walk of the projects folder, reusing settled subdirs by mtime. */
async function transcripts(root: string): Promise<Transcript[]> {
  const out: Transcript[] = [];
  const dirs = await readdir(root, { withFileTypes: true }).catch(ifGone([]));
  const prev = dirCache.get(root) ?? new Map<string, DirCache>();
  const next = new Map<string, DirCache>();
  const now = Date.now();
  await Promise.all(
    dirs
      .filter((d) => d.isDirectory())
      .map(async (d) => {
        const dirPath = join(root, d.name);
        const st = await stat(dirPath).catch(ifGone(null));
        if (!st) return;
        const cached = prev.get(d.name);
        if (cached && cached.mtimeMs === st.mtimeMs && now - st.mtimeMs >= SETTLED_MS) {
          next.set(d.name, cached);
          out.push(...cached.entries);
          return;
        }
        const files = await readdir(dirPath).catch(ifGone<string[]>([]));
        const names = new Set(files);
        const entries = files.flatMap((f) => {
          if (!f.endsWith(".jsonl")) return [];
          const id = f.slice(0, -".jsonl".length);
          return [{ id, path: join(dirPath, f), folder: names.has(id) ? join(dirPath, id) : null }];
        });
        out.push(...entries);
        next.set(d.name, { mtimeMs: st.mtimeMs, entries });
      }),
  );
  dirCache.set(root, next);
  return out;
}

/** Names here, not from `surfaces/feature.ts`, which loads the Agent SDK. */
const SHOWS_SURFACE = new Set(["mcp__kladler_ui__surface_open", "mcp__kladler_ui__surface_patch"]);

/** What names or wires a surface without showing: these props, and the arguments of these nodes. */
const UNSEEN_PROPS = new Set(["id", "feeds", "source", "replaces", "lang", "owner"]);
const UNSEEN_ARGS = new Set(["surface", "patch", "option", "when"]);

function literalsOf(value: DslValue): string[] {
  if (value.kind === "string" || value.kind === "number") return [String(value.value)];
  return value.kind === "list" ? value.items.flatMap(literalsOf) : [];
}

function wordsOf(node: DslNode): string[] {
  const args = UNSEEN_ARGS.has(node.kind) ? [] : node.args;
  const props = Object.entries(node.props).flatMap(([name, value]) => (UNSEEN_PROPS.has(name) ? [] : [value]));
  return [...props, ...args].flatMap(literalsOf).concat(node.children.flatMap(wordsOf));
}

/** The texts and numbers in a surface's data, with the keys of its rows: a table's headings. */
function dataWords(v: unknown): string[] {
  if (typeof v === "string" || typeof v === "number") return [String(v)];
  if (Array.isArray(v))
    return [...new Set(v.flatMap((row) => (isObject(row) ? Object.keys(row) : []))), ...v.flatMap(dataWords)];
  return isObject(v) ? Object.values(v).flatMap(dataWords) : [];
}

/** The words a `surface_open` or `surface_patch` call puts on the stage. */
function surfaceText(block: Block): string {
  const input = isObject(block.input) ? block.input : {};
  const nodes = typeof input.dsl === "string" ? parseDsl(input.dsl).nodes : [];
  return [...nodes.flatMap(wordsOf), ...dataWords(input.data)].join(" · ");
}

/**
 * The conversation text of one transcript line: user and Claude text and what Claude's surfaces show, no harness
 * wrappers, tool output or subagent turns.
 */
function lineText(line: string): string {
  let rec: { type?: unknown; isSidechain?: unknown; message?: { content?: unknown } };
  try {
    rec = JSON.parse(line) as typeof rec;
  } catch {
    return "";
  }
  if (rec.isSidechain === true || (rec.type !== "user" && rec.type !== "assistant")) return "";
  const content = rec.message?.content;
  const blocks: Block[] =
    typeof content === "string"
      ? [{ type: "text", text: content }]
      : Array.isArray(content)
        ? (content as Block[])
        : [];
  return blocks
    .flatMap((b) => {
      if (b.type === "tool_use" && SHOWS_SURFACE.has(String(b.name))) return [surfaceText(b)];
      if (b.type !== "text" || typeof b.text !== "string") return [];
      if (rec.type !== "user") return [b.text];
      return HARNESS.test(b.text) ? [] : [unattributed(b.text)];
    })
    .join("\n");
}

function queryRegexes(query: string): { inJson: RegExp; inText: RegExp } {
  const once = JSON.stringify(query).slice(1, -1);
  // Transcripts are JSON lines: quotes, backslashes and newlines in the words are escaped there.
  return {
    // A surface's DSL is a string in a JSON string, so there they are escaped twice.
    inJson: new RegExp(`${escapeRegExp(once)}|${escapeRegExp(JSON.stringify(once).slice(1, -1))}`, "i"),
    inText: new RegExp(escapeRegExp(query), "i"),
  };
}

function matchLine(line: string, inJson: RegExp, inText: RegExp, queryLen: number): string | null {
  if (!inJson.test(line)) return null;
  const text = lineText(line);
  const at = text.search(inText);
  if (at < 0) return null;
  const start = Math.max(0, at - SNIPPET_SIDE);
  const end = Math.min(text.length, at + queryLen + SNIPPET_SIDE);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

function matchChunk(text: string, inJson: RegExp, inText: RegExp, queryLen: number): string | null {
  if (!inJson.test(text)) return null;
  for (const line of text.split("\n")) {
    const hit = matchLine(line, inJson, inText, queryLen);
    if (hit !== null) return hit;
  }
  return null;
}

/**
 * The first place a transcript's conversation mentions `query` (any case), as a one-line snippet,
 * or null. The raw file is checked first, so a transcript without the words is never parsed.
 */
export function findInTranscript(raw: string, query: string): string | null {
  const { inJson, inText } = queryRegexes(query);
  return matchChunk(raw, inJson, inText, query.length);
}

/** Scans 64 KB chunks with `inJson` before splitting lines, closing early on hit or when `stale` turns true. */
function findInFile(
  file: string,
  inJson: RegExp,
  inText: RegExp,
  queryLen: number,
  stale?: () => boolean,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const stream = createReadStream(file, { encoding: "utf8", highWaterMark: 64 * 1024 });
    let carry = "";
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      stream.destroy();
      resolve(value);
    };
    const fail = (err: unknown) => {
      if (done) return;
      done = true;
      stream.destroy();
      if (err instanceof Error && "code" in err && err.code === "ENOENT") resolve(null);
      else reject(err);
    };
    stream.on("error", fail);
    stream.on("data", (chunk: string | Buffer) => {
      if (done) return;
      if (stale?.()) {
        finish(null);
        return;
      }
      const buf = carry + (typeof chunk === "string" ? chunk : chunk.toString("utf8"));
      const lastNl = buf.lastIndexOf("\n");
      if (lastNl < 0) {
        carry = buf;
        return;
      }
      const complete = buf.slice(0, lastNl);
      carry = buf.slice(lastNl + 1);
      const hit = matchChunk(complete, inJson, inText, queryLen);
      if (hit !== null) finish(hit);
    });
    stream.on("end", () => {
      if (done) return;
      if (carry && !stale?.()) {
        finish(matchLine(carry, inJson, inText, queryLen));
      } else {
        finish(null);
      }
    });
  });
}

export type SearchOptions = {
  root?: string;
  read?: (file: string) => Promise<string>;
  /** Optional override for Antigravity session records directory (used in tests). */
  antigravityDir?: string;
  /** True once a newer search started: the workers stop and the partial answer is dropped by the tab. */
  stale?: () => boolean;
};

/** The sessions among `ids` whose conversation mentions `query`, in the order of `ids`, each with a snippet. */
export async function searchHistory(query: string, ids: string[], opts: SearchOptions = {}): Promise<SessionMatch[]> {
  const q = query.trim().slice(0, TITLE_LIMIT);
  if (q.length < SEARCH_MIN) return [];
  const index = new Map((await transcripts(opts.root ?? PROJECTS_ROOT)).map(({ id, path }) => [id, path]));
  const read = opts.read;
  const { inJson, inText } = queryRegexes(q);
  const queue = ids.flatMap((id) => {
    const file = index.get(id);
    return file ? [{ id, file }] : [];
  });
  const hits = new Map<string, string>();
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined && !opts.stale?.(); next = queue.shift()) {
      const { id, file } = next;
      let snippet: string | null;
      if (read) {
        const raw = await read(file).catch(ifGone(null));
        snippet = raw === null ? null : findInTranscript(raw, q);
      } else {
        snippet = await findInFile(file, inJson, inText, q.length, opts.stale);
      }
      if (snippet !== null) hits.set(id, snippet);
    }
  };
  await Promise.all(Array.from({ length: SEARCH_WORKERS }, worker));
  if (opts.root === undefined || opts.antigravityDir !== undefined) {
    const remaining = ids.filter((id) => !hits.has(id));
    for (const m of searchAntigravityHistory(remaining, q, opts.antigravityDir)) {
      hits.set(m.sessionId, m.snippet);
    }
  }
  return ids.flatMap((id) => {
    const snippet = hits.get(id);
    return snippet === undefined ? [] : [{ sessionId: id, snippet }];
  });
}

/** The messages with who wrote each that isn't the user's, without the line over it that only Claude reads. */
function signed(messages: UIMessage[]): UIMessage[] {
  const said = readSaid();
  return messages.map((m) => {
    const by = said.get(m.id);
    if (!by) return m;
    const parts = m.parts.map((p) => (p.type === "text" ? { ...p, content: unattributed(p.content) } : p));
    return { ...m, parts, metadata: { ...m.metadata, [SAID_FLAG]: by } };
  });
}

export async function historyMessages(id: string, read?: MessagesFn, limit = MESSAGE_LIMIT): Promise<UIMessage[]> {
  if (!read) {
    const agy = antigravityHistoryMessages(id, limit);
    if (agy !== null) return agy;
  }
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  return signed(toUIMessages(await (read ?? wholeConversation)(id), limit));
}

/** A message's words for a preview: its text parts only, cut to `longest`. */
function previewLine(m: UIMessage, longest = PREVIEW_TEXT): PreviewLine | null {
  if (m.role !== "user" && m.role !== "assistant") return null;
  const said = m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("\n")
    .trim();
  const text = (m.role === "user" && askedLines(said)?.question) || said;
  if (!text) return null;
  const by = m.metadata?.[SAID_FLAG] as SaidBy | undefined;
  return {
    role: m.role,
    text: text.length > longest ? `${text.slice(0, longest - 1)}…` : text,
    ...(by ? { by } : {}),
  };
}

/**
 * History's preview of a past session (plan M2 H2): the message it started with and the last few after it, as plain
 * text, so the window gets a few lines rather than the whole conversation.
 */
export async function historyPreview(id: string, read?: MessagesFn): Promise<SessionPreview> {
  if (!read) {
    const agy = antigravityHistoryPreview(id);
    if (agy !== null) return agy;
  }
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  const lines = signed(toUIMessages(await (read ?? wholeConversation)(id), Number.POSITIVE_INFINITY))
    .flatMap((m) => previewLine(m) ?? [])
    // What Claude was given to know isn't what the session was asked.
    .filter((line) => !isToKnow(line.by));
  // A session whose first stored message is Claude's (one a slash command began) has no message it started with.
  const started = lines[0]?.role === "user" ? lines[0] : null;
  return { first: started?.text ?? null, recent: lines.slice(started ? 1 : 0).slice(-PREVIEW_RECENT) };
}

/** What each message says, oldest first, with Claude's words split where it worked in between. */
const wordsIn = (part: SessionMessage[]): PreviewLine[] =>
  signed(toUIMessages(part, Number.POSITIVE_INFINITY))
    .flatMap((m) => (m.role === "assistant" ? m.parts.map((p) => ({ ...m, parts: [p] })) : m))
    .flatMap((m) => previewLine(m, AROUND_TEXT) ?? [])
    .filter((line) => !isToKnow(line.by));

/**
 * What was said around an ask that waited from `since` to `at` (Needs you's Earlier): your last message before it with
 * what Claude said last, and Claude's first words after it. Told by the times in the transcript, as it doesn't name the ask.
 */
export async function historyAround(
  id: string,
  since: number,
  at: number,
  read: MessagesFn = wholeConversation,
): Promise<AskAround> {
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  const stored = await read(id);
  // The SDK reads a conversation that is gone as an empty one.
  if (stored.length === 0) throw new Error("Claude Code no longer has this conversation");
  const timed = stored.flatMap((m) => {
    const written = writtenAt(m);
    return written === null ? [] : [{ m, written }];
  });
  const before = wordsIn(timed.filter((t) => t.written <= since).map((t) => t.m));
  const asked = before.findLastIndex((line) => line.role === "user");
  const told = before.slice(asked + 1).at(-1);
  const next = wordsIn(timed.filter((t) => t.written > at).map((t) => t.m)).find((line) => line.role === "assistant");
  return {
    before: [before[asked], told].filter((line) => line !== undefined),
    after: next ? [next] : [],
  };
}
