// The numbered answers to what the chosen session waits with. The screen lists them and their digits give them.

import type { Given, Waits } from "@moonvane/core/server-control";
import { type Model, openedOf } from "./model.js";

type Does =
  | { does: "give"; given: Given }
  /** Answers the question that is asked now, and goes to the card's next. */
  | { does: "next"; answer: string }
  | { does: "mark"; label: string }
  /** Opens a line for your own words. */
  | { does: "write"; deny: boolean };

export type Choice = Does & { label: string; hint?: string; marked?: boolean };

type Question = Extract<Waits, { kind: "question" }>["questions"][number];

/** The question of a card that has no answer yet, with those the ones before it got. */
export function questionNow({ data, state }: Pick<Model, "data" | "state">) {
  const waits = openedOf({ data, state })?.waits;
  if (waits?.kind !== "question") return null;
  const { answers, marked } = state.given?.asked === waits.id ? state.given : { answers: {}, marked: [] };
  const question = waits.questions.find((one) => !Object.hasOwn(answers, one.question));
  return question ? { waits, question, answers, marked } : null;
}

// As Claude Code asks for it: the option Claude would take says so at the end of its label.
const RECOMMENDED = /\s*\(recommended\)$/i;
const suggested = (is: boolean) => is && { hint: "suggested" };
const named = (label: string) => ({ label: label.replace(RECOMMENDED, ""), ...suggested(RECOMMENDED.test(label)) });
const WRITE: Choice = { label: "Write an answer", does: "write", deny: false };

function ofQuestion({ options, multiSelect }: Question, marked: readonly string[]): Choice[] {
  if (!multiSelect)
    return [...options.map(({ label }): Choice => ({ ...named(label), does: "next", answer: label })), WRITE];
  const marks = options.map(
    ({ label }): Choice => ({ ...named(label), does: "mark", label, marked: marked.includes(label) }),
  );
  const those: Choice[] =
    marked.length > 0
      ? [{ label: `Answer with the ${marked.length} marked`, does: "next", answer: marked.join(", ") }]
      : [];
  return [...marks, WRITE, ...those];
}

export function choicesOf(model: Pick<Model, "data" | "state">): Choice[] {
  const waits = openedOf(model)?.waits;
  if (!waits || waits.kind === "elsewhere") return [];
  if (waits.kind === "approval")
    return [
      { label: "Allow", does: "give", given: { allow: true } },
      { label: "Deny", does: "give", given: { deny: "" } },
      { label: "Deny and say why", does: "write", deny: true },
    ];
  if (waits.kind === "trust")
    return [
      { label: "Trust and load", does: "give", given: { trust: true } },
      { label: "User settings only", does: "give", given: { trust: false } },
    ];
  // The digits reach no further than nine.
  if (waits.kind === "pick" && waits.choices.length > 9) return [];
  if (waits.kind === "pick")
    return waits.choices.map(({ id, title }) => ({
      ...{ label: title, ...suggested(id === waits.recommended) },
      ...{ does: "give" as const, given: { pick: id } },
    }));
  if (waits.kind === "chat")
    return [...waits.answers.map((words): Choice => ({ label: words, does: "give", given: { words } })), WRITE];
  const now = questionNow(model);
  return now ? ofQuestion(now.question, now.marked) : [];
}
