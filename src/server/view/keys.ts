// What each key does in the view. It changes what is chosen and typed, and may ask for something to be done.

import type { Given } from "@moonvane/core/server-control";
import { type Choice, choicesOf, questionNow } from "./choices.js";
import { ready, startOf, suggestions, wordsIn } from "./command.js";
import { ITEMS, type Model, NARROW, openedOf, openSession, rowsOf, type State, sessionsOf } from "./model.js";
import { screen } from "./screen.js";
import type { Key } from "./terminal.js";
import { plain, type Typed } from "./text.js";

export type Act =
  | { does: "leave" }
  /** A word with what it takes, as the shell would have them. */
  | { does: "run"; words: string[] }
  | { does: "answer"; session: string; asked: string; given: Given };

type Pressed = { state: State; act?: Act };

const typing = (text: string): Typed => ({ before: text, after: "" });

const first = (text: string) => [...text][0] ?? "";
const last = (text: string) => [...text].at(-1) ?? "";
const start = (text: string) => ({ before: "", after: text });

/** What the keys that don't write a letter do to what is typed. `^`: with ctrl. */
const EDITS: Record<string, (typed: Typed) => Typed> = {
  backspace: ({ before, after }) => ({ before: before.slice(0, before.length - last(before).length), after }),
  delete: ({ before, after }) => ({ before, after: after.slice(first(after).length) }),
  left: ({ before, after }) => ({
    before: before.slice(0, before.length - last(before).length),
    after: last(before) + after,
  }),
  right: ({ before, after }) => ({ before: before + first(after), after: after.slice(first(after).length) }),
  home: ({ before, after }) => start(before + after),
  end: ({ before, after }) => typing(before + after),
  "^a": ({ before, after }) => start(before + after),
  "^e": ({ before, after }) => typing(before + after),
  "^u": ({ after }) => start(after),
  "^w": ({ before, after }) => ({ before: before.replace(/\S*\s*$/, ""), after }),
};

/** `typed` after a key that writes; null for one that doesn't. */
export function edited(typed: Typed, { name = "", sequence = "", ctrl, meta }: Key): Typed | null {
  const edit = `${ctrl ? "^" : ""}${name}`;
  if (Object.hasOwn(EDITS, edit)) return EDITS[edit]?.(typed) ?? null;
  // One that starts with an escape is a key without a letter, such as an arrow.
  const written = ctrl || meta || sequence.startsWith("\x1b") ? "" : plain(sequence);
  return written === "" ? null : { ...typed, before: typed.before + written };
}

export const isEnter = ({ name }: Key) => name === "return" || name === "enter";

/** The place `by` further in a list of `length`, which ends at both ends. */
const moved = (at: number, by: number, length: number) => Math.max(0, Math.min(at + by, length - 1));

export const commanding = (state: State, text: string): State => ({ ...state, command: { ...typing(text), pick: 0 } });

/** ↵ on the command line: it runs what is there, or completes it with the suggestion it is at. */
function entered(state: State, text: string, picked: string | undefined): Pressed {
  const start = startOf(picked ?? "");
  const runs = ready(text, picked) ? text : picked === start ? start : null;
  if (runs === null) return { state: commanding(state, start) };
  return { state: { ...state, command: null }, act: { does: "run", words: wordsIn(runs) } };
}

function inCommand(state: State, command: NonNullable<State["command"]>, key: Key): Pressed {
  if (key.name === "escape") return { state: { ...state, command: null } };
  const text = command.before + command.after;
  const rows = suggestions(text);
  if (key.name === "up" || key.name === "down") {
    const pick = moved(command.pick, key.name === "up" ? -1 : 1, rows.length);
    return { state: { ...state, command: { ...command, pick } } };
  }
  const picked = rows[command.pick]?.[0];
  if (isEnter(key)) return entered(state, text, picked);
  // Once a word is there, a completion would take away what you filled in after it.
  if (key.name === "tab") return { state: picked && !text.includes(" ") ? commanding(state, startOf(picked)) : state };
  const next = edited(command, key);
  return { state: next ? { ...state, command: { ...next, pick: 0 } } : state };
}

/** Gives what the open card asked, when it still does. */
function giving(model: Model, state: State, given: Given): Pressed {
  const open = openedOf(model);
  if (!open?.waits) return { state };
  const { id: session, waits } = open;
  return { state: { ...state, given: null }, act: { does: "answer", session, asked: waits.id, given } };
}

/** Answers the question that is asked now. The card's answers go together, after its last. */
function answering(model: Model, state: State, answer: string): Pressed {
  const now = questionNow(model);
  if (!now) return { state };
  const answers = { ...now.answers, [now.question.question]: answer };
  if (now.waits.questions.every(({ question }) => Object.hasOwn(answers, question)))
    return giving(model, state, { answers });
  return { state: { ...state, given: { asked: now.waits.id, answers, marked: [] } } };
}

function inWords(model: Model, words: NonNullable<State["words"]>, key: Key): Pressed {
  const { state } = model;
  const done = { ...state, words: null };
  if (key.name === "escape") return { state: done };
  if (!isEnter(key)) {
    const next = edited(words, key);
    return { state: next ? { ...state, words: { ...words, ...next } } : state };
  }
  // Not heard of, as while the server doesn't answer: what you wrote stays.
  if (openedOf(model)?.waits?.id !== words.asked) return { state };
  const text = (words.before + words.after).trim();
  if (words.deny) return giving(model, done, { deny: text });
  if (text === "") return { state };
  return questionNow(model) ? answering(model, done, text) : giving(model, done, { words: text });
}

function choosing(model: Model, choice: Choice): Pressed {
  const { state } = model;
  if (choice.does === "give") return giving(model, state, choice.given);
  if (choice.does === "next") return answering(model, state, choice.answer);
  const open = openedOf(model);
  if (choice.does === "write" && open?.waits) {
    const words = { ...typing(""), deny: choice.deny, session: open.id, asked: open.waits.id };
    return { state: { ...state, words } };
  }
  const now = questionNow(model);
  if (choice.does !== "mark" || !now) return { state };
  const { waits, answers, marked } = now;
  const without = marked.filter((label) => label !== choice.label);
  const next = without.length < marked.length ? without : [...marked, choice.label];
  return { state: { ...state, given: { asked: waits.id, answers, marked: next } } };
}

/** The line that a session read whole starts at after a move by `by`: no further than where its end shows. */
function scrolled(model: Model, from: number, by: number): number {
  const at = (reading: number) => JSON.stringify(screen({ ...model, state: { ...model.state, reading } }));
  let to = Math.max(0, from + by);
  while (to > from && at(to) === at(to - 1)) to--;
  return to;
}

function moving(model: Model, by: number): State {
  const { state, data } = model;
  if (state.reading !== null) return { ...state, reading: scrolled(model, state.reading, by) };
  if (!state.inside)
    return { ...state, item: ITEMS[moved(ITEMS.indexOf(state.item), by, ITEMS.length)] ?? state.item, row: 0 };
  if (state.item !== "Sessions")
    return { ...state, row: moved(state.row, by, rowsOf(state.item, data, model.now).length) };
  const sessions = sessionsOf(data);
  const at = sessions.findIndex(({ id }) => id === openSession(model)?.id);
  return { ...state, session: sessions[moved(at, by, sessions.length)]?.id ?? null };
}

function entering(model: Model): Pressed {
  const { state, data } = model;
  const rows = rowsOf(state.item, data, model.now);
  if (!state.inside) {
    const has = state.item === "Sessions" ? sessionsOf(data).length > 0 : rows.length > 0;
    return { state: { ...state, inside: has, row: 0 } };
  }
  const { word, first } = (state.item !== "Sessions" && rows[state.row]) || {};
  if (word === undefined) return { state };
  if (first || word !== startOf(word)) return { state: commanding(state, startOf(word)) };
  return { state, act: { does: "run", words: wordsIn(word) } };
}

const BY: Record<string, number> = { j: 1, down: 1, k: -1, up: -1, pagedown: 10, pageup: -10 };

/** What they do with the chosen session. */
function ofSession(model: Model, sequence: string): Pressed {
  const { state } = model;
  // In a narrow terminal the menu doesn't show what the chosen one asks, or which it is.
  const shows = state.item === "Sessions" && (state.inside || model.columns >= NARROW);
  const open = shows ? openSession(model) : null;
  if (!open) return { state };
  // Into the command line, since a second stop ends a session at once and a key may repeat.
  if (sequence === "s") return { state: commanding(state, `stop ${open.id}`) };
  if (sequence === "v") return { state: { ...state, inside: true, reading: 0 } };
  const choice = /^[1-9]$/.test(sequence) && state.reading === null && choicesOf(model)[Number(sequence) - 1];
  return choice ? choosing(model, choice) : { state };
}

/** What the letters and signs do. */
function lettered(model: Model, sequence: string): Pressed {
  const { state, data } = model;
  if (sequence === "q") return { state, act: { does: "leave" } };
  if (sequence === ":") return { state: commanding(state, "") };
  if (sequence === "n") return { state: commanding(state, "start ") };
  if (sequence === "p" && data.status)
    return { state, act: { does: "run", words: [data.status.paused ? "resume" : "pause"] } };
  const { forget } =
    (state.inside && state.item !== "Sessions" && rowsOf(state.item, data, model.now)[state.row]) || {};
  if (sequence === "f" && forget) return { state: commanding(state, forget) };
  return ofSession(model, sequence);
}

/** What ← and → do on a row with a value: less or more of it. Null on any other. */
function turning({ state, data, now }: Model, name: string): Pressed | null {
  const turns = state.inside && state.item !== "Sessions" && rowsOf(state.item, data, now)[state.row]?.turns;
  const isLess = name === "h" || name === "left";
  if (!turns || (!isLess && name !== "l" && name !== "right")) return null;
  const word = isLess ? turns.less : turns.more;
  return word === null ? { state } : { state, act: { does: "run", words: wordsIn(word) } };
}

const back = (state: State): State =>
  state.reading === null ? { ...state, inside: false } : { ...state, reading: null };

export function press(model: Model, key: Key): Pressed {
  if (key.ctrl && key.name === "c") return { state: model.state, act: { does: "leave" } };
  const state = { ...model.state, note: null };
  const now = { ...model, state };
  if (state.command) return inCommand(state, state.command, key);
  if (state.words) return inWords(now, state.words, key);
  const { name = "", sequence = "" } = key;
  if (name === "escape") return { state: back(state) };
  if (key.ctrl || key.meta) return { state };
  if (Object.hasOwn(BY, name)) return { state: moving(now, BY[name] ?? 0) };
  const turned = turning(now, name);
  if (turned) return turned;
  if (isEnter(key) || name === "l" || name === "right") return entering(now);
  if (name === "h" || name === "left") return { state: back(state) };
  return lettered(now, sequence);
}
