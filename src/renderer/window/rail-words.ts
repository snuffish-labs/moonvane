import { useRef } from "react";

/** Words that say little about a session, or start many names: passed while a name has a better one. */
const PLAIN = new Set(
  "coordinator the a an on to of for in and or from with fix add make move tidy build update two new".split(" "),
);

type Named = { id: string; name: string; path: string };
/** The word each session has on the rail, by its id, and the name it was picked for. */
export type Words = ReadonlyMap<string, { name: string; word: string }>;

/** The words that start with a letter, whole: with their apostrophes and combining marks. */
const wordsIn = (text: string) =>
  text.match(/(?<![\p{L}\p{N}\p{M}'’])\p{L}[\p{L}\p{N}\p{M}]*(['’][\p{L}\p{N}\p{M}]+)*/gu) ?? [];

/**
 * A word for each session on the rail, no two alike: the first of its name that says something and no other session
 * has, else one of its folder's, else a number before the first. A session keeps the word it had `before` while its
 * name stays, so words don't move between sessions as others come, go or change places.
 */
export function railWords(sessions: readonly Named[], before: Words = new Map()): Words {
  const words = new Map<string, { name: string; word: string }>();
  const taken = new Set<string>();
  const give = ({ id, name }: Named, word: string) => {
    words.set(id, { name, word });
    taken.add(word.toLowerCase());
  };
  for (const s of sessions) {
    const had = before.get(s.id);
    if (had?.name === s.name && !taken.has(had.word.toLowerCase())) give(s, had.word);
  }
  for (const s of sessions) {
    if (words.has(s.id)) continue;
    const all = wordsIn(s.name);
    const telling = all.filter((w) => w.length > 1 && !PLAIN.has(w.toLowerCase()));
    const folder = wordsIn(s.path.split("/").at(-1) ?? "");
    const first = telling[0] ?? all[0] ?? folder[0] ?? s.name;
    const free = [...telling, ...folder, first].find((w) => !taken.has(w.toLowerCase()));
    let word = free ?? first;
    for (let n = 2; taken.has(word.toLowerCase()); n++) word = `${n} ${first}`;
    give(s, word.charAt(0).toUpperCase() + word.slice(1));
  }
  return words;
}

/** The words while the window has the rail, each session's the same from one render to the next. */
export function useRailWords(rail: boolean, sessions: readonly Named[]): Words | null {
  const last = useRef<Words>(new Map());
  if (!rail) return null;
  last.current = railWords(sessions, last.current);
  return last.current;
}
