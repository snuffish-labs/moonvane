import type { Card, SlashCommandInfo } from "@moonvane/core/protocol";
import { lasted, shortName } from "./turn.js";

/** `5 min`; nothing in the first minute, or where the start isn't known. */
export function waitedFor(since: number | undefined, now: number): string {
  return since === undefined || now - since < 60_000 ? "" : lasted(now - since);
}

/** What Claude waits for, as your side of the turn says it; no card means an open surface. */
export function waitsFor(card: Card | undefined): string {
  if (!card) return "with a surface";
  if (card.kind === "question") return "with a question";
  if (card.kind === "trust") return "to load this folder's settings";
  if (card.kind === "compact") return "to hand off or compact";
  if (card.kind === "proposal") return "with a proposal";
  return card.tool === "Bash" ? "to run a command" : `to use ${shortName(card.tool)}`;
}

/** Whether the card is a question of Claude's own, which what you write in the message box closes unanswered. */
export const closesWithWords = (card: Card | undefined): boolean =>
  card?.kind === "question" && !card.coordinator && card.agent === undefined;

/** Whether a message runs one of the session's commands: those say nothing about a question, so they wait their turn. */
export const isCommand = (text: string, commands: readonly SlashCommandInfo[]): boolean =>
  commands.some((c) => c.name === /^\/(\S+)/.exec(text)?.[1]);
