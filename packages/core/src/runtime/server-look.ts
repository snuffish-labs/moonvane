// What the server's own view shows of a session beside its row: what it asks you, and the message that answers it.
// Only who may open the command's socket gets here (decision 2883), so an approval can be given too.

import { MAX_ANSWER } from "../cards/cards.js";
import { isObject } from "../json-file.js";
import type {
  ApprovalCard,
  Card,
  CardAnswer,
  HostMsg,
  MainMsg,
  Question,
  TrustCard,
  WaitingSurface,
} from "../protocol.js";

/** The first thing a session waits for you with. `elsewhere`: MoonVane alone can show and answer it. */
export type Waits =
  /** `lines`: the command, or the file with what would change in it. */
  | { kind: "approval"; id: string; tool: string; lines: string[] }
  | { kind: "question"; id: string; questions: Question[] }
  | ({ kind: "pick" } & Pick<WaitingSurface, "id" | "title" | "choices" | "recommended">)
  /** `runs`: what the folder's own settings would start. */
  | { kind: "trust"; id: string; folder: string; runs: string[] }
  | { kind: "chat"; id: string; question: string; answers: string[] }
  | { kind: "elsewhere"; id: string };

export type Given =
  | { allow: true }
  /** With why, or what to do instead; empty for neither. */
  | { deny: string }
  /** The answer to each question, by its words. */
  | { answers: Record<string, string> }
  | { pick: string }
  | { trust: boolean }
  /** What you write to a question in the chat. */
  | { words: string };

const SIGN = { same: "  ", add: "+ ", del: "- " };

function linesOf({ detail, description, change }: ApprovalCard): string[] {
  if (!change) return [...(description ? [description] : []), ...detail.split("\n")];
  const { path, endings } = change;
  // Else a change of nothing but those would show as none.
  const ends = endings ? [`Every line will end with ${endings}`] : [];
  return [path, ...ends, ...change.lines.map((line) => (line.kind === "gap" ? "  …" : SIGN[line.kind] + line.text))];
}

function runsOf({ settings: { files, hooks, mcpServers, unreadable } }: TrustCard): string[] {
  return [
    ...hooks.map(({ event, command }) => `On ${event}: ${command}`),
    ...mcpServers.map(({ name, run }) => `The MCP server ${name}: ${run}`),
    ...files,
    ...unreadable.map((file) => `Can't be read: ${file}`),
  ];
}

function cardWaits(card: Card): Waits {
  const { id } = card;
  if (card.kind === "approval") return { kind: "approval", id, tool: card.tool, lines: linesOf(card) };
  if (card.kind === "question") return { kind: "question", id, questions: card.questions };
  if (card.kind === "trust") return { kind: "trust", id, folder: card.cwd, runs: runsOf(card) };
  return { kind: "elsewhere", id };
}

function surfaceWaits({ id, title, choices, recommended, multi }: WaitingSurface): Waits {
  if (multi || choices.length === 0) return { kind: "elsewhere", id };
  return { kind: "pick", id, title, choices, recommended };
}

/** What a session that said `said` waits for; null when it doesn't. */
export function waitsOf(said: readonly HostMsg[]): Waits | null {
  const cards = said.flatMap((msg) => (msg.type === "cards" ? msg.cards : []));
  if (cards[0]) return cardWaits(cards[0]);
  const surfaces = said.flatMap((msg) => (msg.type === "surfaces" ? msg.surfaces : []));
  if (surfaces[0]) return surfaceWaits(surfaces[0]);
  const asked = said.flatMap((msg) => (msg.type === "asked" && msg.asked ? [msg.asked] : []))[0] ?? null;
  return asked && { kind: "chat", id: `chat-${asked.at}`, question: asked.question, answers: asked.answers ?? [] };
}

const isWords = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

export function givenOf(value: unknown): Given | null {
  if (!isObject(value)) return null;
  const { allow, deny, answers, pick, trust, words } = value;
  if (allow === true) return { allow };
  if (typeof deny === "string") return { deny };
  if (isObject(answers) && Object.values(answers).every(isWords)) return { answers: answers as Record<string, string> };
  if (typeof pick === "string") return { pick };
  if (typeof trust === "boolean") return { trust };
  return isWords(words) ? { words } : null;
}

/** Whether `given` is longer than a card takes, which would lose it or cut it. */
export const tooLong = (given: Given): boolean =>
  ("answers" in given ? Object.values(given.answers) : "deny" in given ? [given.deny] : []).some(
    (text) => text.length > MAX_ANSWER,
  );

/** The answer to a card; null when `given` is none to it. */
function cardAnswer(waits: Waits, given: Given): CardAnswer | null {
  if (waits.kind === "approval" && "allow" in given) return { decision: "allow" };
  if (waits.kind === "approval" && "deny" in given)
    return { decision: "deny", ...(given.deny && { note: given.deny }) };
  if (waits.kind === "trust" && "trust" in given) return { trusted: given.trust };
  if (waits.kind !== "question" || !("answers" in given)) return null;
  const { answers } = given;
  return waits.questions.every(({ question }) => answers[question] !== undefined) ? { answers } : null;
}

/** The message that gives `waits` the answer `given`; null when that is no answer to it. */
export function answerTo(waits: Waits, given: Given): MainMsg | null {
  const { id } = waits;
  if (waits.kind === "pick" && "pick" in given) {
    const picked = waits.choices.some((choice) => choice.id === given.pick);
    const reply = `reply ${JSON.stringify(id)} { pick ${JSON.stringify(given.pick)} }`;
    return picked ? { type: "surface-reply", id, reply } : null;
  }
  if (waits.kind === "chat" && "words" in given)
    return { type: "write", id: `answer-${Date.now()}`, text: given.words };
  const answer = cardAnswer(waits, given);
  return answer && { type: "answer", id, answer };
}
