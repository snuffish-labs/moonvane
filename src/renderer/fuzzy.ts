// Fuzzy search for the window's search boxes: the palette, the shortcuts sheet, Settings, History, Review's files and the chat's / menu.

// A run counts for most, so "new" finds "new session" before "Next waiting".
const START = 1;
const WORD_START = 2;
const RUN = 4;

/** Whether `text[at]` starts a word: the text's start, after a space or punctuation, or a camelCase hump. */
function wordStart(text: string, at: number): boolean {
  if (at === 0) return true;
  const before = text.charAt(at - 1);
  const here = text.charAt(at);
  if (!/[\p{L}\p{N}]/u.test(before)) return true;
  return /\p{Ll}/u.test(before) && /\p{Lu}/u.test(here);
}

type Match = { score: number; marks: number[] };

/** Whether `lower` holds every letter of `word` in order, anywhere. */
function inOrder(word: string, lower: string): boolean {
  let at = -1;
  for (const ch of word) {
    at = lower.indexOf(ch, at + 1);
    if (at === -1) return false;
  }
  return true;
}

/** What matching a letter at `text[at]` scores, or null when it may not match there: neither in a run nor a word start. */
function letterScore(text: string, at: number, run: boolean): number | null {
  const start = wordStart(text, at);
  if (!run && !start) return null;
  return 1 + (run ? RUN : 0) + (start ? WORD_START : 0) + (at === 0 ? START : 0);
}

/**
 * How well `word` (lower case) matches `text`, or null when it doesn't. Every letter of the word must appear in order,
 * each one next to the letter before it or at the start of a word, so `startsess` and `stse` find "Start a session"
 * but `dot` doesn't find "keyboard shortcuts". Runs, word starts and the text's start score more. `marks` is where in
 * the text the letters matched.
 */
function matchWord(word: string, text: string): Match | null {
  const lower = text.toLowerCase();
  // Most texts don't hold the letters in order at all; skip the search for those.
  if (!inOrder(word, lower)) return null;
  const memo = new Map<number, Match | null>();
  // The best score for word[j..], with the letter before it matched just before text[i].
  const best = (j: number, i: number): Match | null => {
    if (j === word.length) return { score: 0, marks: [] };
    const key = j * (lower.length + 1) + i;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let top: Match | null = null;
    for (let k = lower.indexOf(word.charAt(j), i); k !== -1; k = lower.indexOf(word.charAt(j), k + 1)) {
      const here = letterScore(text, k, j > 0 && k === i);
      const rest = here === null ? null : best(j + 1, k + 1);
      if (here !== null && rest !== null && here + rest.score > (top?.score ?? 0))
        top = { score: here + rest.score, marks: [k, ...rest.marks] };
    }
    memo.set(key, top);
    return top;
  };
  return best(0, 0);
}

/**
 * How well `query` matches `fields`, or null when it doesn't: each of its words must match one field (see
 * matchWord), and a match in an earlier field counts for more, so a label beats a detail line. An empty query
 * matches everything with 0. `marks` is where in each field its letters matched.
 */
export function fuzzyMatch(
  query: string,
  fields: readonly string[],
): { score: number; marks: ReadonlySet<number>[] } | null {
  let total = 0;
  const marks = fields.map(() => new Set<number>());
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    let top: { score: number; field: number; marks: number[] } | null = null;
    for (const [i, field] of fields.entries()) {
      const match = matchWord(word, field);
      const score = (match?.score ?? 0) * (fields.length - i);
      if (match && (top === null || score > top.score)) top = { score, field: i, marks: match.marks };
    }
    if (top === null) return null;
    total += top.score;
    for (const at of top.marks) marks[top.field]?.add(at);
  }
  return { score: total, marks };
}

/** How well `query` matches `fields` alone (see fuzzyMatch), or null when it doesn't. */
export function fuzzyScore(query: string, fields: readonly string[]): number | null {
  return fuzzyMatch(query, fields)?.score ?? null;
}

/** Whether `query` fuzzy-matches `text`, for lists that keep their own order. */
export function fuzzyMatches(query: string, text: string): boolean {
  return fuzzyScore(query, [text]) !== null;
}

/** The items `query` matches, best first; in their own order for an empty query. */
export function ranked<T>(items: readonly T[], query: string, text: (item: T) => string): T[] {
  return items
    .flatMap((item) => {
      const score = fuzzyScore(query, [text(item)]);
      return score === null ? [] : [{ item, score }];
    })
    .sort((a, b) => b.score - a.score)
    .map((m) => m.item);
}
