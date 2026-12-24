// What a coordinator may act under while the user is away, and what it did (decision 0078). A word is a quote from a
// message the user typed to that coordinator, found here and not taken from the model. Kept in the profile's
// `coordinators.json` by the coordinator's link (`Sessions.linkOf`). No Electron import, so tests drive it directly.
//
// It writes at once rather than in a queue: a message to a session is checked, logged and sent in one go, so nothing
// can end its word in between.

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { itemNamed, ownPart } from "../../shared/copied.js";
import type { Decided } from "../sessions/sessions.js";

/** The fewest characters a quote may have. */
const SHORTEST = 8;

/** Something the user typed to a coordinator, for the work it has now. */
type Typed = { at: number; text: string };

/** `work over`: none of the coordinator's sessions was open any more. `rewound`: the user took its message out of the chat. */
type Ending = { at: number; why: "taken back" | "work over" | "rewound" };

type Word = {
  id: string;
  /** As the user typed it, on one line. */
  quote: string;
  /** When they sent the message it is from. */
  saidAt: number;
  /** Null while the coordinator may act under it. */
  ended: Ending | null;
};

/** A message a coordinator sent a session without asking the user. */
type Decision = {
  id: string;
  at: number;
  /** The session's link. */
  session: string;
  text: string;
  /** What the coordinator says of it, for the user. */
  summary: string;
  /** The id of the word it was sent under. */
  word: string;
};

type Kept = {
  typed: Typed[];
  /** The work items home named in messages to it, by number and title: others wrote the titles. */
  items: string[];
  words: Word[];
  decisions: Decision[];
  /** A session of its was open when that was last looked at: once none is, its words end. */
  working: boolean;
};

const NOTHING: Kept = { typed: [], items: [], words: [], decisions: [], working: false };

const ENDED: Record<Ending["why"], string> = {
  "taken back": "The person took that word back",
  "work over": "That word ended with the work it was for: none of your sessions was open any more",
  rewound: "The person took the message that word is from out of the conversation",
};

const newId = () => randomBytes(4).toString("hex");
const oneLine = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\s\0]+/g, " ")
    .trim();
const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** Part of a written word or number, and what can join two: `non-breaking`, `don't`, `1,500`, or a mark no one sees. */
const LETTER = "[\\p{L}\\p{M}\\p{N}]";
const JOINT = "['’.,:/_\\p{Pd}\\p{Cf}]";
/** Before a number and after one what makes it another: `-50`, `1 500`, `10%`, and `C++`. */
const BEFORE_NUMBER = "(?<![-−+±~<>≤≥]|\\p{N}\\s)(?=\\p{N})|(?!\\p{N})";
const AFTER = "(?![%‰+#]|(?<=\\p{N})\\s\\p{N}|(?<=\\p{N})\\s[%‰])";

const patternOf = (quote: string) => oneLine(quote).split(" ").map(escaped).join("\\s+");

/**
 * Finds `quote` in a message: letter for letter but for case and runs of spaces, and never from or to the middle of a
 * word or number. Otherwise "able to land" would be found in "unable to land".
 */
const finderOf = (quote: string) =>
  new RegExp(`(?<!${LETTER}${JOINT}?)(?:${BEFORE_NUMBER})${patternOf(quote)}(?!${JOINT}?${LETTER})${AFTER}`, "giu");

export class Words {
  #file: string;
  #failed: (err: unknown) => void;
  /** By the coordinator's link. */
  #kept: Record<string, Kept> = {};
  /** A coordinator kept here was in the list. Before that a launch may not have brought them back yet. */
  #seen = false;

  constructor(file: string, failed: (err: unknown) => void) {
    this.#file = file;
    this.#failed = failed;
  }

  /** Reads what the last run kept. A file that can't be read is set aside, and the error says where. */
  load(): void {
    if (!existsSync(this.#file)) return;
    try {
      this.#kept = keptOf(JSON.parse(readFileSync(this.#file, "utf8")));
    } catch (err) {
      const broken = this.#file.replace(/\.json$/, ".broken.json");
      renameSync(this.#file, broken);
      throw new Error(`It is set aside as ${broken}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Home names `item` in the message it is about to send a coordinator. */
  named(coordinator: string, item: { id: number; title: string }): void {
    const kept = this.#of(coordinator);
    const name = itemNamed(item);
    if (kept.items.includes(name)) return;
    this.#note({ ...this.#kept, [coordinator]: { ...kept, items: [...kept.items, name] } });
  }

  /** The user sent `text` to a coordinator. What came along from Azure DevOps isn't theirs. */
  typed(coordinator: string, text: string): void {
    const own = ownPart(text).normalize("NFC");
    if (!own) return;
    const kept = this.#of(coordinator);
    this.#note({ ...this.#kept, [coordinator]: { ...kept, typed: [...kept.typed, { at: Date.now(), text: own }] } });
  }

  /** The user rewound a coordinator's chat, and `left` is what they typed that is still in it. */
  rewound(coordinator: string, left: readonly string[]): void {
    const still = new Set(left.map((text) => oneLine(ownPart(text))));
    const kept = this.#of(coordinator);
    const typed = kept.typed.filter((t) => still.has(oneLine(t.text)));
    const stands = (w: Word) => typed.some((t) => t.at === w.saidAt && t.text.match(finderOf(w.quote)));
    const words = ending(kept.words, "rewound", (w) => !stands(w));
    this.#note({ ...this.#kept, [coordinator]: { ...kept, typed, words } });
  }

  /**
   * Which coordinators there are, by link, with how many sessions each has open. One whose last session closed starts
   * over: its words end, and what the user typed before can't be quoted again. One that is gone is forgotten.
   */
  follow(open: ReadonlyMap<string, number>): void {
    const links = Object.keys(this.#kept);
    this.#seen ||= links.some((link) => open.has(link));
    if (!this.#seen) return;
    const next = Object.fromEntries(
      Object.entries(this.#kept).flatMap(([link, kept]): [string, Kept][] => {
        const count = open.get(link);
        if (count === undefined) return [];
        const working = count > 0;
        if (working === kept.working) return [[link, kept]];
        if (working) return [[link, { ...kept, working }]];
        return [[link, { ...kept, working, typed: [], words: ending(kept.words, "work over", () => true) }]];
      }),
    );
    if (links.some((link) => next[link] !== this.#kept[link])) this.#note(next);
  }

  /** The word for `quote`, from the newest message it stands in. Throws why it is none. */
  note(coordinator: string, quote: string): Word {
    const asked = oneLine(quote);
    if ([...asked].length < SHORTEST)
      throw new Error(`“${asked}” is too short to be a word: quote at least ${SHORTEST} characters.`);
    if (!/\p{L}/u.test(asked)) throw new Error(`“${asked}” says nothing: quote words the person typed.`);
    const kept = this.#of(coordinator);
    const finder = finderOf(asked);
    const typed = kept.typed.map((t) => ({ ...t, text: without(kept.items, t.text) })).toReversed();
    for (const { at, text } of typed) {
      const found = standing(text, at, kept.words).match(finder)?.[0];
      if (found === undefined) continue;
      const quoted = oneLine(found);
      const known = kept.words.find((w) => !w.ended && w.saidAt === at && w.quote === quoted);
      if (known) return known;
      const word: Word = { id: newId(), quote: quoted, saidAt: at, ended: null };
      this.#save({ ...this.#kept, [coordinator]: { ...kept, words: [...kept.words, word] } });
      return word;
    }
    if (typed.some(({ text }) => text.match(finder)))
      throw new Error(`The person took “${asked}” back, so it is no word any more.`);
    throw new Error(
      `“${asked}” stands in no message the person typed to you for this work. Quote them letter for letter, from one message, and only from what they wrote to you here.`,
    );
  }

  list(coordinator: string): Word[] {
    return this.#of(coordinator).words;
  }

  /** Word `id` of a coordinator, which it may act under. Throws why it may not. */
  good(coordinator: string, id: string): Word {
    const word = this.#of(coordinator).words.find((w) => w.id === id);
    if (!word) throw new Error(`You have no word ${id}. note_word makes one, and list_words lists yours.`);
    if (word.ended) throw new Error(`${ENDED[word.ended.why]}, so nothing goes under it.`);
    return word;
  }

  /** Logs what a coordinator is about to send. Throws when it can't be written, and then nothing may be sent. */
  decide(coordinator: string, sending: Omit<Decision, "id" | "at">): Decision {
    const decision = { id: newId(), at: Date.now(), ...sending };
    const kept = this.#of(coordinator);
    this.#save({ ...this.#kept, [coordinator]: { ...kept, decisions: [...kept.decisions, decision] } });
    return decision;
  }

  /** A decision that never reached its session isn't one. */
  undecide(coordinator: string, id: string): void {
    const kept = this.#of(coordinator);
    const decisions = kept.decisions.filter((d) => d.id !== id);
    this.#note({ ...this.#kept, [coordinator]: { ...kept, decisions } });
  }

  /** What a coordinator sent after `at`; null for nothing. */
  decidedSince(coordinator: string, at: number): Decided | null {
    const since = this.#of(coordinator).decisions.filter((d) => d.at > at);
    const last = since.at(-1);
    return last ? { count: since.length, at: last.at } : null;
  }

  #of(coordinator: string): Kept {
    return this.#kept[coordinator] ?? NOTHING;
  }

  /** Keeps what happened, also when it can't be written: a word that ended has ended. */
  #note(next: Record<string, Kept>): void {
    this.#kept = next;
    try {
      this.#write(next);
    } catch (err) {
      this.#failed(err);
    }
  }

  /** Keeps what a coordinator asks for only once it is written. */
  #save(next: Record<string, Kept>): void {
    this.#write(next);
    this.#kept = next;
  }

  /** In one rename, so a crash leaves the old file; readable by this user only, since it holds what they typed. */
  #write(coordinators: Record<string, Kept>): void {
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ coordinators }, null, 2)}\n`, { mode: 0o600 });
    // A leftover file keeps the mode it had.
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.#file);
  }
}

/** `words` with those `over` says ended now, for `why`; one that had ended stays as it was. */
function ending(words: readonly Word[], why: Ending["why"], over: (word: Word) => boolean): Word[] {
  return words.map((w) => (w.ended || !over(w) ? w : { ...w, ended: { at: Date.now(), why } }));
}

/**
 * A message without what the user took back since they sent it, so no other quote brings that back.
 */
function standing(text: string, at: number, words: readonly Word[]): string {
  const back = words.filter((w) => w.ended?.why === "taken back" && w.ended.at >= at);
  return without(
    back.map((w) => w.quote),
    text,
  );
}

/** `text` with a null character for each of `parts`, which no quote can reach over. */
const without = (parts: readonly string[], text: string): string =>
  parts.reduce((left, part) => left.replace(new RegExp(patternOf(part), "giu"), "\0"), text);

const isTime = (v: unknown): v is number => typeof v === "number";
const isText = (v: unknown): v is string => typeof v === "string";
const isTyped = (v: unknown): v is Typed => isObject(v) && isTime(v.at) && isText(v.text);
const isEnding = (v: unknown): v is Ending =>
  isObject(v) && isTime(v.at) && isText(v.why) && Object.hasOwn(ENDED, v.why);
const isWord = (v: unknown): v is Word =>
  isObject(v) && isText(v.id) && isText(v.quote) && isTime(v.saidAt) && (v.ended === null || isEnding(v.ended));
const isDecision = (v: unknown): v is Decision =>
  isObject(v) && isTime(v.at) && [v.id, v.session, v.text, v.summary, v.word].every(isText);
const listOf = <T>(v: unknown, is: (one: unknown) => one is T): v is T[] => Array.isArray(v) && v.every(is);

const isKept = (v: unknown): v is Kept =>
  isObject(v) &&
  listOf(v.typed, isTyped) &&
  listOf(v.items, isText) &&
  listOf(v.words, isWord) &&
  listOf(v.decisions, isDecision) &&
  typeof v.working === "boolean";

/** What the file holds, checked: half of it could make a word of what is none. */
function keptOf(data: unknown): Record<string, Kept> {
  const coordinators = isObject(data) ? data.coordinators : undefined;
  if (!isObject(coordinators)) throw new Error("it holds no coordinators");
  const entries = Object.entries(coordinators).filter((e): e is [string, Kept] => isKept(e[1]));
  if (entries.length !== Object.keys(coordinators).length)
    throw new Error("what it holds of a coordinator isn't whole");
  return Object.fromEntries(entries);
}
