// What an entry's row in the list says: what it is about, and under it what is new or asked.

import { type AskedEntry, commandOf, numbered, type StuckEntry, type Waiting, wordsOf } from "../../shared/cards.js";
import { ageOf, clockTime } from "../clock.js";
import type { Listed } from "./place.js";

type RowWords = {
  title: string;
  words: string;
  /** `words` is a command, whole in the hover text. */
  command?: boolean;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** `asked 11:02 · waits 2h 10m`; only when it was asked in its first minute. */
export function whenAsked({ asked: { at } }: AskedEntry | StuckEntry, now: number): string {
  const asked = `asked ${clockTime(at, now)}`;
  const ms = now - at;
  if (ms < MINUTE) return asked;
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const more = ms >= HOUR && ms < 24 * HOUR && minutes > 0 ? ` ${minutes}m` : "";
  return `${asked} · waits ${ageOf(ms)}${more}`;
}

/** What a session's card asks, in short. */
function cardWords(entry: Waiting): Omit<RowWords, "title"> {
  const { card } = entry;
  const command = commandOf(card);
  if (command !== null) return { words: command, command: true };
  if (card.kind === "question") {
    const [first, ...more] = card.questions;
    return { words: more.length > 0 ? `${more.length + 1} questions` : `${first?.options.length ?? 0} options` };
  }
  if (card.kind === "approval" && card.change) {
    const count = (kind: string) => card.change?.lines.filter((l) => l.kind === kind).length;
    return { words: `+${count("add")} −${count("del")} in ${card.change.path}` };
  }
  if (card.kind === "trust") return { words: card.settings.files.join(", ") || card.cwd };
  return { words: wordsOf(entry).body };
}

export function rowOf(entry: Listed, now: number): RowWords {
  const { row } = wordsOf(entry);
  if ("asked" in entry) return { title: row, words: whenAsked(entry, now) };
  if ("plan" in entry) return { title: entry.plan.plan, words: row };
  if ("mention" in entry) return { title: entry.mention.title, words: row };
  if ("push" in entry) return { title: entry.push.name, words: row };
  if ("comments" in entry) return { title: entry.comments[0].title, words: row };
  if ("cloud" in entry) return { title: row, words: `${entry.cloud.repository} @ ${entry.cloud.branch}` };
  if ("build" in entry) return { title: row, words: wordsOf(entry).body };
  return { title: row, ...cardWords(entry) };
}

/** What the last line of a row names after its place: what `aboutOf` says, less what its title says already. */
export function rowAbout(entry: Listed, about: string): string | null {
  if ("plan" in entry) return entry.plan.folder;
  if ("push" in entry) return null;
  return "comments" in entry && entry.comments.length > 1 ? numbered(entry.comments[0]) : about;
}
