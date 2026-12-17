// Klådler: what a vc card looks like as a desktop notification or in the menu-bar menu, and the answer each of its
// buttons sends.
// No Electron import here, so Vitest runs it in plain Node.

import type { AnswerMsg } from "@kladler/core/protocol";
import type { Ask } from "./card-watcher.js";
import type { Waiting } from "./needs-you.js";

/** A notification for one card. `actions[i]` is the button text; `answer(i)` is what pressing it sends. */
export type CardNotice = {
  cardId: string;
  title: string;
  body: string;
  actions: string[];
};

/** macOS shows at most a handful of buttons before it folds them away; past this, the window answers. */
export const MAX_NOTICE_ACTIONS = 4;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The notice for a card. Buttons only where one press is a whole answer: Allow and Deny on an approval
 * (Always adds a rule, so it stays in the window), and the options of a card with one single-select
 * question. A trust prompt, several questions or a multi-select question open the window instead.
 */
export function noticeFor(card: Ask): CardNotice {
  // A screen is picked in its session, so its notice only opens the window.
  if (card.kind === "screen") {
    return { cardId: card.id, title: "Claude shows a screen", body: `${card.file} · ${card.asker}`, actions: [] };
  }
  if (card.kind === "approval") {
    return {
      cardId: card.id,
      title: `Claude wants to use ${card.tool}`,
      body: cut(card.detail, 200),
      actions: ["Allow", "Deny"],
    };
  }
  if (card.kind === "trust") {
    return { cardId: card.id, title: "Trust this folder?", body: cut(card.cwd, 200), actions: [] };
  }
  // Hand off opens the handoff sheet, so the window answers it.
  if (card.kind === "compact") {
    return {
      cardId: card.id,
      title: "Hand off or compact?",
      body: "Claude Code held its automatic compact.",
      actions: [],
    };
  }
  const [first] = card.questions;
  if (!first) return { cardId: card.id, title: "Claude has a question", body: "", actions: [] };
  const oneTap = card.questions.length === 1 && !first.multiSelect && first.options.length <= MAX_NOTICE_ACTIONS;
  const body =
    card.questions.length > 1
      ? `${cut(first.question, 160)} (+${card.questions.length - 1} more)`
      : cut(first.question, 200);
  return {
    cardId: card.id,
    title: first.header ? cut(first.header, 60) : "Claude has a question",
    body,
    actions: oneTap ? first.options.map((o) => cut(o.label, 40)) : [],
  };
}

/**
 * A card's one line when it is folded, and in Needs you's Earlier list: what it asks; a screen's file. An approval's
 * command stays out, so a token in it never reaches the list or the file that keeps it.
 */
export function summaryOf(card: Ask): string {
  if (card.kind === "screen") return card.file;
  if (card.kind === "approval") return `Approve ${card.tool}?`;
  if (card.kind === "trust") return "Load this folder's settings?";
  if (card.kind === "compact") return "Hand off or compact?";
  return card.questions[0]?.question ?? "Question";
}

/** The message that answers `card` with notice button `index`; null when that button does not exist. */
export function answerFor(card: Ask, index: number): AnswerMsg | null {
  if (!Number.isInteger(index) || index < 0) return null;
  if (card.kind === "approval") {
    if (index > 1) return null;
    return { type: "answer", id: card.id, answer: { decision: index === 0 ? "allow" : "deny" } };
  }
  if (card.kind !== "question" || noticeFor(card).actions.length <= index) return null;
  const q = card.questions[0];
  const option = q?.options[index];
  if (!q || !option) return null;
  return { type: "answer", id: card.id, answer: { answers: { [q.question]: option.label } } };
}

/** One waiting card in the menu-bar menu: its line, and the answers one click gives (`answerFor`'s indexes). */
export type TrayEntry = { sessionId: string; cardId: string; label: string; answers: string[] };

/** What a card asks, in its own words: Allow is never a click away from a command the menu doesn't show. */
function asksIn(card: Ask): string | undefined {
  // A menu label is one line: a multi-line command reads as one, its line breaks as spaces.
  if (card.kind === "approval") return `${card.tool}: ${cut(card.detail.replace(/\s+/g, " "), 60)}`;
  if (card.kind === "question") return card.questions[0] && cut(card.questions[0].question, 60);
  if (card.kind === "screen") return cut(card.file, 60);
  return undefined;
}

/**
 * The menu-bar menu's cards, oldest first: under its session, what the card asks (a question's or an approval's own
 * words, else the notice's title), with the notice's buttons.
 */
export function trayEntries(waiting: readonly Waiting[], sessionName: (id: string) => string): TrayEntry[] {
  return waiting.map(({ sessionId, card }) => {
    const notice = noticeFor(card);
    const asks = asksIn(card) ?? notice.title;
    return { sessionId, cardId: card.id, label: `${sessionName(sessionId)}: ${asks}`, answers: notice.actions };
  });
}
