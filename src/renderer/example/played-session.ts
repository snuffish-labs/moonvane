// A made-up session's host: what it sends the window as a turn goes on, in the shapes and the order of the real one
// (`packages/core/src/session/hub.ts`).

import {
  asksToCompact,
  BASH_FLAG,
  type BashResult,
  STEERED_FLAG,
  TURN_FLAG,
  type TurnEnd,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { applyChatChunk } from "../session/chat-chunks.js";
import { say } from "./start.js";

export type Chunk = { type: string } & Record<string, unknown>;

/** A tool call as it starts. */
export const calls = (id: string, name: string, input: Record<string, unknown>): Chunk[] => [
  { type: "TOOL_CALL_START", toolCallId: id, toolCallName: name },
  { type: "TOOL_CALL_END", toolCallId: id, toolCallName: name, input },
];

/** What a call came to, once it has run. */
export const came = (id: string, content = ""): Chunk => ({
  type: "TOOL_CALL_RESULT",
  toolCallId: id,
  messageId: `r-${id}`,
  content,
});

/** What Claude writes, a few words at a time. */
export const writes = (id: string, text: string): Chunk[] =>
  text.split(/(?<=(?:\S+\s+){4})/).map((delta) => ({ type: "TEXT_MESSAGE_CONTENT", messageId: id, delta }));

/** Between two things a session sends, slow enough to see them come. */
const GAP_MS = 60;

/** What the window said to each session, by its id, as the example's bridge keeps it. */
const told = window as unknown as { heard: [string, { type: string; text?: string; id?: string }][] };
const messagesTo = (session: string) =>
  told.heard.flatMap(([to, { type, text }]) => (to === session && type === "send" && text !== undefined ? [text] : []));

/** Claude answers what the user asked on the side last, once the window has sent it. */
export function answersAside(session: string, text: string): void {
  const last = told.heard.findLast(([to, { type }]) => to === session && type === "aside")?.[1];
  if (last) say(session, { type: "aside-answer", id: last.id, text, unfinished: false });
  else setTimeout(() => answersAside(session, text), GAP_MS);
}

/** The host of `session`, whose conversation so far is `messages`. */
export function playedSession(session: string, messages: readonly UIMessage[] = []) {
  let all = messages;
  let read = 0;
  // A conversation that is there already may be in a turn.
  let turn = messages.findLast((m) => m.metadata?.[TURN_FLAG] !== undefined)?.id ?? "";
  const send = (chunk: Chunk) => say(session, { type: "agui", chunk: { ...chunk, timestamp: Date.now() } });
  const snapshot = () => send({ type: "MESSAGES_SNAPSHOT", messages: all });
  const flag = (info: (was: TurnInfo) => TurnInfo) => {
    all = all.map((m) =>
      m.id === turn ? { ...m, metadata: { ...m.metadata, [TURN_FLAG]: info(m.metadata?.[TURN_FLAG] as TurnInfo) } } : m,
    );
    snapshot();
  };
  return {
    /** The turn that `text` of the user's asks for starts. */
    starts(text: string): void {
      turn = `u-${all.length}`;
      all = [...all, { id: turn, role: "user", parts: [{ type: "text", content: text }] }];
      flag(() => ({ startedAt: Date.now(), ...(asksToCompact(text) && { compacting: { asked: true } }) }));
      say(session, { type: "busy", busy: true });
      send({ type: "RUN_STARTED", runId: turn, threadId: session });
    },
    /** Claude gets what the user sent next, once the window has sent it, and goes on with `chunks`. */
    answers(chunks: Chunk[], last?: () => void): void {
      const text = messagesTo(session)[read];
      if (text === undefined) {
        setTimeout(() => this.answers(chunks, last), GAP_MS);
        return;
      }
      read += 1;
      this.starts(text);
      this.goesOn(chunks, last);
    },
    /** The same for a message sent into the turn that runs. */
    hears(chunks: Chunk[]): void {
      const text = messagesTo(session)[read];
      if (text === undefined) {
        setTimeout(() => this.hears(chunks), GAP_MS);
        return;
      }
      read += 1;
      const parts = [{ type: "text" as const, content: text }];
      all = [...all, { id: `u-${all.length}`, role: "user", parts, metadata: { [STEERED_FLAG]: true } }];
      snapshot();
      this.goesOn(chunks);
    },
    /** Claude goes on in it: each chunk a moment after the one before, then `last`. */
    goesOn(chunks: Chunk[], last?: () => void): void {
      const [next, ...rest] = chunks;
      if (!next) {
        last?.();
        return;
      }
      all = applyChatChunk(all, next as unknown as Parameters<typeof applyChatChunk>[1], null);
      send(next);
      setTimeout(() => this.goesOn(rest, last), GAP_MS);
    },
    /** The `/compact` whose turn runs is over: the summary stands in its place. */
    compacts(summary: UIMessage): void {
      all = all.map((m) => (m.id === turn ? summary : m));
      this.ends();
    },
    /** The turn ends, by itself or as the user or an error ended it. */
    ends(end: TurnEnd = "done", error?: string): void {
      flag((was) => ({ ...was, endedAt: Date.now(), end, ...(error !== undefined && { error }) }));
      const type = end === "done" ? "RUN_FINISHED" : "RUN_ERROR";
      send({
        type,
        runId: turn,
        threadId: session,
        ...(error !== undefined && { message: error }),
      });
      say(session, { type: "busy", busy: false });
    },
    /** A `!` command of the user's ran in the session's folder. */
    ran(result: BashResult): void {
      const n = all.length;
      const command = { type: "text" as const, content: `! ${result.command}` };
      const output = { type: "text" as const, content: result.output };
      all = [
        ...all,
        { id: `u-${n}`, role: "user", parts: [command] },
        { id: `bash-${n}`, role: "system", parts: [output], metadata: { [BASH_FLAG]: result } },
      ];
      snapshot();
    },
  };
}
