// Two people's versions of one text (plan DO13): what differs between them, and both made into one.

import { commonWords } from "../../review/word-diff.js";

export type Part = { text: string; differs: boolean };

const wordsOf = (text: string) => text.match(/\s+|\S+/g) ?? [];
/** Each with its line break, also the last. */
const linesOf = (text: string) => text.split("\n").map((line) => `${line}\n`);

/** Past this many pairs of words, all between the first difference and the last counts as different. */
const MOST_PAIRS = 4_000_000;

/** How many of the words around a difference show with it, spaces counted. */
const AROUND = 24;

function partsOf(words: string[], kept: Set<number>): Part[] {
  const parts: Part[] = [];
  const isNew = (i: number) => i >= 0 && i < words.length && !kept.has(i);
  words.forEach((text, i) => {
    const last = parts.at(-1);
    // A space goes with the words around it.
    const differs = text.trim() === "" ? isNew(i - 1) && isNew(i + 1) : isNew(i);
    if (last && last.differs === differs) last.text += text;
    else parts.push({ text, differs });
  });
  return parts.map((part, i) => (part.differs ? part : { ...part, text: cut(part.text, i > 0, i < parts.length - 1) }));
}

/** What both have, without what is far from a difference before it (`after`) or after it (`before`). */
function cut(text: string, after: boolean, before: boolean): string {
  const words = wordsOf(text);
  if (words.length <= AROUND * (Number(after) + Number(before))) return text;
  return `${after ? words.slice(0, AROUND).join("") : ""}…${before ? words.slice(-AROUND).join("") : ""}`;
}

/** Both texts, each with the words the other doesn't have. */
export function versionsOf(mine: string, theirs: string): { mine: Part[]; theirs: Part[] } {
  const a = wordsOf(mine);
  const b = wordsOf(theirs);
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < most - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const between = [a.slice(start, a.length - end), b.slice(start, b.length - end)] as const;
  const few = between[0].length * between[1].length <= MOST_PAIRS;
  const { keptA, keptB } = few ? commonWords(...between) : { keptA: new Set<number>(), keptB: new Set<number>() };
  const all = (words: string[], kept: Set<number>) =>
    new Set([...words.keys()].filter((i) => i < start || i >= words.length - end || kept.has(i - start)));
  return { mine: partsOf(a, all(a, keptA)), theirs: partsOf(b, all(b, keptB)) };
}

type Clash = (was: string[], mine: string[], theirs: string[]) => string;

/** Every change of either to what was there; `clash` says what comes of a place both changed. */
function mergedOf(was: string[], mine: string[], theirs: string[], clash: Clash): string {
  const pairs = (other: string[]) => {
    const { keptA, keptB } = commonWords(was, other);
    const at = [...keptB];
    return new Map([...keptA].map((i, n) => [i, at[n] ?? 0]));
  };
  const inMine = pairs(mine);
  const inTheirs = pairs(theirs);
  let merged = "";
  let from: readonly [number, number, number] = [0, 0, 0];
  const upTo = (...to: readonly [number, number, number]) => {
    const [w, m, t] = [was.slice(from[0], to[0]), mine.slice(from[1], to[1]), theirs.slice(from[2], to[2])];
    const [had, yours, other] = [w.join(""), m.join(""), t.join("")];
    if (yours === had || yours === other) merged += other;
    else merged += other === had ? yours : clash(w, m, t);
    from = [to[0] + 1, to[1] + 1, to[2] + 1];
  };
  was.forEach((text, i) => {
    const [m, t] = [inMine.get(i), inTheirs.get(i)];
    // A space both have says nothing of where they are the same.
    if (m === undefined || t === undefined || text.trim() === "") return;
    upTo(i, m, t);
    merged += text;
  });
  upTo(was.length, mine.length, theirs.length);
  return merged;
}

/** One after the other, a space apart. */
function joined(first: string, second: string): string {
  if (first.trim() === "") return second;
  return second.trim() === "" ? first : `${first.trimEnd()} ${second.trimStart()}`;
}

/** Two versions of `was` as one text: where both changed the same words, theirs and then yours. */
export function bothOf(was: string, mine: string, theirs: string): string {
  const inWords: Clash = (_, m, t) => joined(t.join(""), m.join(""));
  const inLines: Clash = (w, m, t) => {
    // Lines changed one for one are the same lines still, so only their words can clash.
    if (w.length !== m.length || w.length !== t.length) return t.join("") + m.join("");
    return w.map((line, i) => mergedOf(wordsOf(line), wordsOf(m[i] ?? ""), wordsOf(t[i] ?? ""), inWords)).join("");
  };
  return mergedOf(linesOf(was), linesOf(mine), linesOf(theirs), inLines).replace(/\n$/, "");
}
