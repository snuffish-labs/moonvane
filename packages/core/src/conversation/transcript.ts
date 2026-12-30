import { randomUUID } from "node:crypto";
import { type ContentPart, type StreamChunk, StreamProcessor, type UIMessage } from "@tanstack/ai";
import {
  asksToCompact,
  BASH_FLAG,
  type BashResult,
  type ChatQuestion,
  type Compacting,
  type ImageInput,
  type LatestTurn,
  REMOVED_FLAG,
  SAID_FLAG,
  type SaidBy,
  STEERED_FLAG,
  TURN_FLAG,
  type TurnEnd,
  type TurnInfo,
  tellsOutcome,
} from "../protocol.js";
import { askedLines } from "./asked-lines.js";
import { closingQuestion, reportedQuestion } from "./chat-question.js";
import { notice, wentOnAfter } from "./history.js";
import type { TakenOut } from "./without-turn.js";

const MESSAGE_LIMIT = 500;

/** The last call or words in a message of Claude's, but for its word on how the work went; undefined when it has neither. */
const lastPart = (m: UIMessage) =>
  m.parts.findLast((p) =>
    p.type === "tool-call" ? !tellsOutcome(p.name) : p.type === "text" && p.content.trim() !== "",
  );

/** Whether the message is your `/compact`; what someone else wrote is no command. */
function isCompactAsk(m: UIMessage): boolean {
  const [part, ...more] = m.parts;
  const isYours = m.role === "user" && m.metadata?.[SAID_FLAG] === undefined;
  return isYours && more.length === 0 && part?.type === "text" && asksToCompact(part.content);
}

const isRemoved = (m: UIMessage) => m.metadata?.[REMOVED_FLAG] === true;

/** What stands in the chat where a turn was removed. */
const removedLine = (): UIMessage => ({
  id: `removed-${randomUUID()}`,
  role: "system",
  parts: [{ type: "text", content: "Turn removed" }],
  metadata: { [REMOVED_FLAG]: true },
});

const begins = (m: UIMessage) => m.role === "user" && !m.metadata?.[STEERED_FLAG];

/** `messages` without the calls and words of `late`, which stand last under the message they came after. */
function withoutLate(messages: UIMessage[], late: TakenOut["late"][number]): UIMessage[] {
  const under = late.after.map((id) => messages.findIndex((m) => m.id === id)).find((at) => at !== -1) ?? -1;
  const next = messages.findIndex((m, i) => i > under && begins(m));
  const end = next === -1 ? messages.length : next;
  const calls = new Set(late.calls.map((c) => c.id));
  const texts = [...late.texts];
  const isLate = (p: UIMessage["parts"][number]) => {
    if (p.type === "tool-call") return calls.has(p.id);
    if (p.type === "tool-result") return calls.has(p.toolCallId);
    const at = p.type === "text" || p.type === "thinking" ? texts.lastIndexOf(p.content) : -1;
    if (at !== -1) texts.splice(at, 1);
    return at !== -1;
  };
  // From the end, as Claude can have said the same before.
  return messages
    .toReversed()
    .map((m, i) => {
      const at = messages.length - 1 - i;
      const parts = m.parts.toReversed();
      return m.role === "assistant" && at > under && at < end
        ? { ...m, parts: parts.filter((p) => !isLate(p)).reverse() }
        : m;
    })
    .reverse()
    .filter((m) => m.parts.length > 0);
}

/**
 * The chat transcript of the app session, built by the same state machine the browser runs.
 * Every tab starts from `snapshot()` and then applies the live chunks.
 */
export class Transcript {
  private proc = new StreamProcessor();
  /** The user messages by id that MoonVane gave Claude to know. */
  private given = new Set<string>();
  /** The summary your `/compact` gave, which takes its place as its turn ends. */
  private compacted: { id: string; summary: UIMessage } | null = null;
  /** The report whose question waits, and since when: a turn that goes on by itself ends later. */
  private asks: { call: string; at: number } | null = null;

  /** `history` seeds the transcript with a past session's messages (a switch to that session). */
  constructor(history: UIMessage[] = []) {
    if (history.length) this.proc.setMessages(history);
  }

  /** Images come first, as the browser shows them above the text. `id` is the message's id in the stored session. */
  addUser(text: string, images: ImageInput[] = [], id?: string): void {
    this.pushUser(text, images, id);
    this.proc.prepareAssistantMessage();
  }

  /**
   * A message sent into the running turn. It keeps the turn's stream state: resetting it, as a new turn does, would
   * cut off the tool calls and text still streaming.
   */
  addSteered(text: string, images: ImageInput[], id: string): void {
    this.pushUser(text, images, id);
    this.flag(id, STEERED_FLAG, true);
  }

  /** A message Claude was given to know, not to answer: no turn of its own starts. */
  addContext(text: string, id: string): void {
    this.pushUser(text, [], id);
  }

  private pushUser(text: string, images: ImageInput[], id?: string): void {
    this.goesOn();
    if (!images.length) this.proc.addUserMessage(text, id);
    else {
      const parts: ContentPart[] = images.map((i) => ({
        type: "image",
        source: { type: "data", value: i.data, mimeType: i.mimeType },
      }));
      if (text) parts.push({ type: "text", content: text });
      this.proc.addUserMessage(parts, id);
    }
    this.trim();
  }

  /** User message `id` was written by someone else. */
  markSaid(id: string, by: SaidBy): void {
    this.flag(id, SAID_FLAG, by);
  }

  /** User message `id` is what MoonVane gave Claude to know, in nobody's name. */
  markGiven(id: string): void {
    this.given.add(id);
  }

  /** The turn that user message `id` asked for starts, in a conversation of `tokens` where that is known. */
  startTurn(id: string, at: number, tokens?: number): void {
    const asked = this.proc.getMessages().some((m) => m.id === id && isCompactAsk(m));
    const compacting = { asked, ...(tokens !== undefined && { tokens }) };
    this.flag(id, TURN_FLAG, { startedAt: at, ...(asked && { compacting }) } satisfies TurnInfo);
  }

  /** Claude Code compacts the conversation in the turn, by itself unless the turn is your `/compact`; null once it is over. */
  setCompacting(id: string, compacting: Compacting | null): void {
    const stands = this.infoOf(id);
    if (!stands || stands.compacting?.asked) return;
    const { compacting: _, ...info } = stands;
    this.flag(id, TURN_FLAG, { ...info, ...(compacting && { compacting }) });
  }

  /** Whether the turn that runs is your `/compact`. */
  isYourCompact(id: string): boolean {
    return this.infoOf(id)?.compacting?.asked === true;
  }

  /**
   * Shows the summary Claude goes on from where a chat opened again has it: in place of your `/compact`, else before the
   * newest turn, which stays whole.
   */
  addCompact(summary: UIMessage, asked: boolean): void {
    const all = this.proc.getMessages();
    if (all.some((m) => m.id === summary.id)) return;
    const ask = asked ? all.findLast(isCompactAsk) : undefined;
    if (ask && (ask.metadata?.[TURN_FLAG] as TurnInfo | undefined)?.compacting) {
      this.compacted = { id: ask.id, summary };
      return;
    }
    if (ask?.metadata?.[STEERED_FLAG]) {
      this.endCompact({ id: ask.id, summary });
      return;
    }
    const at = all.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
    this.proc.setMessages([...all.slice(0, Math.max(at, 0)), summary, ...all.slice(Math.max(at, 0))]);
    this.trim();
  }

  /** Puts the summary in place of the `/compact` whose turn is over. A message sent into that turn begins the next. */
  private endCompact({ id, summary }: { id: string; summary: UIMessage }): void {
    const all = this.proc.getMessages();
    const at = all.findIndex((m) => m.id === id);
    const next = all.findIndex((m, i) => i > at && m.role === "user");
    this.proc.setMessages(
      all.map((m, i) => {
        if (i === at) return summary;
        if (i !== next || !m.metadata?.[STEERED_FLAG]) return m;
        const { [STEERED_FLAG]: _, ...metadata } = m.metadata;
        return { ...m, metadata };
      }),
    );
  }

  /**
   * Claude Code goes on without a new message: the turn at the end of the chat, where its words land, runs again. That
   * is a `! <cmd>` run's when one came after Claude's last turn. Its message's id, or null without one.
   */
  resumeTurn(at: number): string | null {
    const last = this.proc.getMessages().findLast((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
    if (!last) return null;
    this.goesOn();
    const info = last.metadata?.[TURN_FLAG] as TurnInfo | undefined;
    const { endedAt, end: _, error, tries: _tries, ...kept } = info ?? { startedAt: at };
    if (error !== undefined) {
      this.proc.setMessages(wentOnAfter(this.proc.getMessages(), error));
      this.trim();
    }
    const worked = endedAt === undefined ? 0 : endedAt - kept.startedAt;
    this.flag(last.id, TURN_FLAG, { ...kept, startedAt: at - worked } satisfies TurnInfo);
    return last.id;
  }

  /** The last message the user sent, also into a running turn; null when there is none. */
  lastFromUser(): string | null {
    return this.proc.getMessages().findLast((m) => m.role === "user")?.id ?? null;
  }

  /** Claude finished an answer in the turn. */
  markAnswered(id: string): void {
    const info = this.infoOf(id);
    if (info) this.flag(id, TURN_FLAG, { ...info, answered: true } satisfies TurnInfo);
  }

  private infoOf(id: string): TurnInfo | undefined {
    return this.proc.getMessages().find((m) => m.id === id)?.metadata?.[TURN_FLAG] as TurnInfo | undefined;
  }

  /** Keeps how the turn ended; false when its message is no longer in the chat. */
  endTurn(id: string, at: number, end: TurnEnd, error?: string, tries = 1): boolean {
    const stands = this.infoOf(id);
    if (!stands) return false;
    if (this.compacted?.id === id) {
      this.endCompact(this.compacted);
      this.compacted = null;
      return true;
    }
    const { compacting: _, ...info } = stands;
    const broke = error === undefined ? {} : { error, ...(tries > 1 ? { tries } : {}) };
    this.flag(id, TURN_FLAG, { ...info, endedAt: at, end, ...broke } satisfies TurnInfo);
    return true;
  }

  private flag(id: string, flag: string, value: unknown): void {
    this.proc.setMessages(
      this.proc.getMessages().map((m) => (m.id === id ? { ...m, metadata: { ...m.metadata, [flag]: value } } : m)),
    );
  }

  /** A `! <cmd>` run starts: the command shows as the user's message. */
  addBashCommand(command: string, id?: string): void {
    this.goesOn();
    this.proc.addUserMessage(`! ${command}`, id);
    this.trim();
  }

  /** Its output, as a system message under the command. */
  addBashOutput(result: BashResult): void {
    this.proc.setMessages([
      ...this.proc.getMessages(),
      {
        id: `bash-${randomUUID()}`,
        role: "system",
        parts: [{ type: "text", content: result.output }],
        createdAt: new Date(),
        metadata: { [BASH_FLAG]: result },
      } as UIMessage,
    ]);
    this.trim();
  }

  /** A user message, those before it and the ids from it on, for a rewind; null when it is not in the transcript. */
  rewindTo(id: string): { message: UIMessage; before: UIMessage[]; cut: Set<string>; fromEnd: number } | null {
    const all = this.proc.getMessages();
    const i = all.findIndex((m) => m.id === id && m.role === "user");
    const copy = structuredClone(all);
    const message = copy[i];
    if (i < 0 || !message) return null;
    const fromEnd = all.slice(i + 1).filter((m) => m.role === "user").length;
    return { message, before: copy.slice(0, i), cut: new Set(all.slice(i).map((m) => m.id)), fromEnd };
  }

  /**
   * The turn a user message began: its messages, the id of the one the next begins at, and the chat without it, given
   * what was `late`. Null when the message began none, or isn't in the chat.
   */
  turnOf(
    id: string,
  ): { turn: UIMessage[]; next: string | null; without: (late: TakenOut["late"]) => UIMessage[] } | null {
    const all = this.all();
    const at = all.findIndex((m) => m.id === id && begins(m));
    if (at === -1) return null;
    const next = all.findIndex((m, i) => i > at && begins(m));
    const end = next === -1 ? all.length : next;
    return {
      turn: all.slice(at, end),
      next: all[end]?.id ?? null,
      without: (late) => [
        ...all.slice(0, at).filter((m) => !isRemoved(m)),
        removedLine(),
        ...late.reduce(withoutLate, all.slice(end)).filter((m) => !isRemoved(m)),
      ],
    };
  }

  /** The whole chat, to go back to. */
  all(): UIMessage[] {
    return structuredClone(this.proc.getMessages());
  }

  /** Whether a turn was removed, and nothing said since. */
  hasRemoved(): boolean {
    return this.proc.getMessages().some(isRemoved);
  }

  /** The conversation goes on without the removed turn, so it can't be put back into it. */
  private goesOn(): void {
    if (this.hasRemoved()) this.proc.setMessages(this.proc.getMessages().filter((m) => !isRemoved(m)));
  }

  addChunk(chunk: StreamChunk): void {
    this.proc.processChunk(chunk);
  }

  /** Notices are system messages, so a snapshot keeps them in transcript order. */
  addNotice(text: string): void {
    this.proc.setMessages([...this.proc.getMessages(), notice(text)]);
    this.trim();
  }

  /** The text of the last assistant message that has any, for Back's hand-back note; null when there is none. */
  lastAssistantText(): string | null {
    for (const m of this.proc.getMessages().toReversed()) {
      if (m.role !== "assistant") continue;
      const text = m.parts
        .map((p) => (p.type === "text" ? p.content : ""))
        .join("")
        .trim();
      if (text) return text;
    }
    return null;
  }

  /**
   * What Claude asks you, while nothing was sent after it and no turn runs. The question it gave with its report waits
   * until you write or it reports again, also when Claude went on by itself and however that ended. The one its last reply
   * ends on waits while that is the last thing in the chat and its turn is done: like the chat's result line, a turn that
   * ended on a tool call has no reply.
   */
  question(): ChatQuestion | null {
    const all = this.proc.getMessages();
    const from = all.findLastIndex((m) => m.role === "user") + 1;
    const turn = all.slice(0, from).findLast((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
    const info = turn?.metadata?.[TURN_FLAG] as TurnInfo | undefined;
    if (info?.endedAt === undefined) return null;
    const since = all.slice(from);
    const reported = reportedQuestion(since);
    if (reported) {
      if (this.asks?.call !== reported.call) this.asks = { call: reported.call, at: info.endedAt };
      return { ...reported.asks, at: this.asks.at };
    }
    if (info.end !== "done") return null;
    const last = since.findLast((m) => m.role === "assistant" && lastPart(m) !== undefined);
    const part = last && lastPart(last);
    const question = part?.type === "text" ? closingQuestion(part.content) : null;
    return question === null ? null : { question, at: info.endedAt };
  }

  /** The last turn's words, in the order they were said: the user's own, those sent into it, and Claude's. */
  latest(): LatestTurn {
    const all = this.proc.getMessages();
    // What Claude was given to know between turns starts none.
    const from = all.findLastIndex((m) => m.role === "user" && m.metadata?.[TURN_FLAG]);
    const words = all.slice(Math.max(from, 0)).flatMap((m): LatestTurn["words"] => {
      if (m.role === "system" || m.metadata?.[SAID_FLAG] || this.given.has(m.id)) return [];
      const parts = m.parts.flatMap((p) => (p.type === "text" && p.content.trim() ? [p.content.trim()] : []));
      if (parts.length === 0) return [];
      const text = parts.join("\n\n");
      // Of a question about lines you wrote only the question, not the code that goes with it.
      return m.role === "user"
        ? [{ from: "you", text: askedLines(text)?.question ?? text }]
        : [{ from: "claude", text }];
    });
    // It stands in the report, not in what Claude wrote.
    const asked = this.question();
    if (asked?.answers) words.push({ from: "claude", text: asked.question });
    const failed = (all[from]?.metadata?.[TURN_FLAG] as TurnInfo | undefined)?.error;
    return { words, ...(failed === undefined ? {} : { failed }) };
  }

  /** Plain JSON, safe to send over the WebSocket. */
  snapshot(): unknown[] {
    return JSON.parse(JSON.stringify(this.proc.getMessages())) as unknown[];
  }

  private trim(): void {
    const all = this.proc.getMessages();
    if (all.length > MESSAGE_LIMIT) this.proc.setMessages(all.slice(all.length - MESSAGE_LIMIT));
  }
}
