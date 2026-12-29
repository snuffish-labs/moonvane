import type { Aside } from "../protocol.js";
import { AGENT_STOPPED, type SessionAgent, type SessionClient } from "./hub-core.js";

export type AsideMsg =
  { type: "aside"; id: string; question: string; history: Aside[] } | { type: "aside-stop"; id: string };

/** For the window that asked, never for the others: an aside isn't part of the conversation. */
export type AsideReplyMsg =
  /** `unfinished`: Claude was cut short, and this is as far as it came. */
  | { type: "aside-answer"; id: string; text: string; unfinished: boolean }
  | { type: "aside-failed"; id: string; message: string };

/** The message a window sent about a question on the side; null for any other. */
export function asideMsgOf(msg: Record<string, unknown>): AsideMsg | null {
  const { type, id, question, history } = msg;
  if (typeof id !== "string") return null;
  if (type === "aside-stop") return { type, id };
  if (type !== "aside" || typeof question !== "string" || !question.trim() || !Array.isArray(history)) return null;
  const before = history.map((h: Partial<Record<keyof Aside, unknown>> | null) =>
    typeof h?.question === "string" && typeof h.response === "string"
      ? { question: h.question, response: h.response }
      : null,
  );
  return before.every((h) => h !== null) ? { type, id, question, history: before } : null;
}

/** The questions on the side that a session's Claude Code is answering now. */
export class Asides {
  private readonly running = new Map<string, AbortController>();

  /** Asks, or stops asking. A question that was stopped answers nothing: whoever asked has closed it. */
  async handle(client: SessionClient<AsideReplyMsg>, msg: AsideMsg, agent: SessionAgent | null): Promise<void> {
    const { id } = msg;
    if (msg.type === "aside-stop") {
      this.running.get(id)?.abort();
      return;
    }
    if (!agent?.aside || agent.isClosed) {
      client.send({ type: "aside-failed", id, message: AGENT_STOPPED });
      return;
    }
    const stop = new AbortController();
    this.running.set(id, stop);
    try {
      const { text, unfinished } = await agent.aside(msg.question, msg.history, stop.signal);
      if (!stop.signal.aborted) client.send({ type: "aside-answer", id, text, unfinished });
    } catch (e) {
      if (!stop.signal.aborted)
        client.send({ type: "aside-failed", id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.running.delete(id);
    }
  }
}
