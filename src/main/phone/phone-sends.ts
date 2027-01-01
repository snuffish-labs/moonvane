// What a paired phone may do (decision 1651): answer a card, take that back, and write to a session. Everything comes
// as unknown from the network, and a card is answered only by what its page offered. No Electron import.

import { isObject } from "@moonvane/core/json-file";
import { type AnswerMsg, MESSAGE_CHARS, type SurfaceReplyMsg } from "@moonvane/core/protocol";
import { type Ask, quickSurfaceReply } from "../../shared/cards.js";
import type { PhoneSends } from "../../shared/phone.js";
import type { NeedsYou } from "../needs-you/needs-you.js";

/** Why a phone's request wasn't done, in words its page shows. */
export type Refusal = { status: 400 | 409; why: string };

type Deps = {
  needsYou: Pick<NeedsYou, "card" | "hold" | "undo">;
  /** The session a phone names by its link; null once it is archived. */
  sessionOf: (link: string) => string | null;
  /** Gives a session, by its link, a message of the user's. Says why when it can't, and null when it did. */
  write: (link: string, text: string) => string | null;
  /** Puts away a notice from the server itself. Says why when it can't, and null when it did. */
  dismiss?: (card: string) => string | null;
};

const GONE = "This no longer waits. It was answered on your computer, or its session went on without it.";
export const NOT_RUNNING = "This session doesn't run, so it can't take a message until it does on your computer.";
const NOT_HERE = "This one is answered in MoonVane on your computer.";

/** The answers to a card's questions, each of them with words; null for anything else. */
function answersOf(card: Extract<Ask, { kind: "question" }>, given: unknown): Record<string, string> | null {
  if (!isObject(given)) return null;
  const answers: Record<string, string> = {};
  for (const { question } of card.questions) {
    const words = given[question];
    if (typeof words !== "string" || words.trim() === "") return null;
    answers[question] = words;
  }
  return answers;
}

/** The message that answers `card`, or null where a phone can't: Always and trust last longer than one answer. */
function answerTo(card: Ask, answer: unknown): AnswerMsg | SurfaceReplyMsg | null {
  if (!isObject(answer)) return null;
  const { decision, note, answers, pick } = answer;
  if (card.kind === "approval") {
    if (decision === "allow") return { type: "answer", id: card.id, answer: { decision } };
    if (decision !== "deny" || (note !== undefined && typeof note !== "string")) return null;
    return { type: "answer", id: card.id, answer: { decision, ...(note ? { note } : {}) } };
  }
  if (card.kind === "question") {
    const given = answersOf(card, answers);
    return given && { type: "answer", id: card.id, answer: { answers: given } };
  }
  if (card.kind !== "surface" || card.multi) return null;
  const choice = card.choices.find((c) => c.id === pick);
  return choice ? { type: "surface-reply", id: card.id, reply: quickSurfaceReply(card.id, choice.id) } : null;
}

/** What each path does with what a phone sent it: null once done. */
export function phoneSends({
  needsYou,
  sessionOf,
  write,
  dismiss,
}: Deps): Record<keyof PhoneSends, (sent: unknown) => Refusal | null> {
  /** The card a request names. */
  const named = (sent: unknown) =>
    isObject(sent) && typeof sent.session === "string" && typeof sent.card === "string"
      ? { session: sessionOf(sent.session), card: sent.card, answer: sent.answer }
      : null;
  return {
    "/api/answer": (sent) => {
      const to = named(sent);
      if (!to) return { status: 400, why: "MoonVane got an answer it can't read." };
      const card = to.session === null ? undefined : needsYou.card(to.session, to.card);
      if (!card || to.session === null) return { status: 409, why: GONE };
      const msg = answerTo(card, to.answer);
      if (!msg) return { status: 400, why: NOT_HERE };
      return needsYou.hold(to.session, msg) === null ? { status: 409, why: GONE } : null;
    },
    "/api/undo": (sent) => {
      const to = named(sent);
      if (!to) return { status: 400, why: "MoonVane got an undo it can't read." };
      return to.session !== null && needsYou.undo(to.card, to.session)
        ? null
        : { status: 409, why: "Too late to undo: that answer has left." };
    },
    "/api/message": (sent) => {
      if (!isObject(sent) || typeof sent.session !== "string" || typeof sent.text !== "string" || !sent.text.trim())
        return { status: 400, why: "MoonVane got a message it can't read." };
      if (sent.text.length > MESSAGE_CHARS)
        return { status: 400, why: `A message can have ${MESSAGE_CHARS} characters at most.` };
      const why = write(sent.session, sent.text);
      return why === null ? null : { status: 409, why };
    },
    "/api/dismiss": (sent) => {
      if (!isObject(sent) || typeof sent.card !== "string")
        return { status: 400, why: "MoonVane got a request it can't read." };
      const why = dismiss ? dismiss(sent.card) : GONE;
      return why === null ? null : { status: 409, why };
    },
  };
}
