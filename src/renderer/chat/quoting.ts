// What you select in the conversation, read as a quote, and where a quote stands there. It is found by its words, since
// the log draws anew while Claude writes, and an older turn folds and opens again.

/** Where a note's quote stands: its turn, and which one of the same words from that turn's start it is. */
export interface Place {
  /** None for a note that came back with a message you rewound to: it is looked for from the top. */
  turn?: string | undefined;
  nth: number;
  /** It stands in what the turn did. What a turn did is otherwise no part of a quote. */
  aside?: boolean;
}

/**
 * Not said by anyone: buttons but for the links in the text, what only a screen reader gets, a code block's head, how
 * the turn goes, and what stands over the log.
 */
const SKIPPED = `button:not(.kd-file-link, .kd-session-link), .kd-sr-only, [aria-hidden=true], .kd-code-head,
  .kd-turn-now, .kd-turn-state, .kd-noting`;
/** What the turn did, which grows, opens and folds beside what Claude says. */
const ASIDE = ".kd-receipt, .kd-steps";
const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, div, td, th, dt, dd";

const elementOf = (node: Node | null) => (node instanceof Element ? node : (node?.parentElement ?? null));
const turnOf = (node: Node | null) => elementOf(node)?.closest<HTMLElement>("[data-turn]") ?? null;

/** The words of the log's turns from `start` on, with what they did for a quote that is `aside`. */
function wordsIn(log: Element, start: Element | null, aside: boolean): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(log, NodeFilter.SHOW_TEXT);
  if (start) walker.currentNode = start;
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (turnOf(text) && !text.parentElement?.closest(aside ? SKIPPED : `${SKIPPED}, ${ASIDE}`)) out.push(text);
  }
  return out;
}

const squash = (text: string) => text.replace(/\s/g, "");

/** What stands between two pieces of text: a new line, or a space from cell to cell in a table's row. */
function between(from: Element | null, to: Element | null): string {
  if (!from || from === to) return "";
  const row = from.closest("tr");
  return row && row === to?.closest("tr") ? " " : "\n";
}

/** The part of the range that is in `text`. */
function partIn(text: Text, range: Range): string {
  if (!range.intersectsNode(text)) return "";
  const from = text === range.startContainer ? range.startOffset : 0;
  return text.data.slice(from, text === range.endContainer ? range.endOffset : undefined);
}

function quoteIn(words: readonly Text[], range: Range): string {
  let quote = "";
  let last: Element | null = null;
  for (const text of words) {
    const block = text.parentElement?.closest(BLOCK) ?? null;
    const part = partIn(text, range);
    // Only the source's line breaks stand between blocks.
    if (!part || (block !== last && !part.trim())) continue;
    quote += between(last, block) + (block?.closest("pre") ? part : part.replace(/\s+/g, " "));
    last = block;
  }
  return quote.trim();
}

/** What is selected in the log's turns and where it stands; null for nothing, or a selection that starts elsewhere. */
export function selectedQuote(log: Element): { quote: string; place: Place; range: Range } | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const turn = turnOf(range.startContainer);
  if (!turn || !log.contains(turn)) return null;
  const aside = Boolean(elementOf(range.startContainer)?.closest(ASIDE));
  const words = wordsIn(log, turn, aside);
  const quote = quoteIn(words, range);
  const sought = squash(quote);
  if (!sought) return null;
  const first = words.findIndex((text) => partIn(text, range).trim());
  const before = words.slice(0, first).map((text) => text.data);
  const into = words[first] === range.startContainer ? words[first].data.slice(0, range.startOffset) : "";
  const from = squash(before.join("") + into).length;
  const all = squash(words.map((text) => text.data).join(""));
  let nth = 0;
  for (let at = all.indexOf(sought); at >= 0 && at < from; at = all.indexOf(sought, at + 1)) nth++;
  return { quote, place: { turn: turn.dataset.turn, nth, aside }, range };
}

/** The point in `words` that `count` characters, leaving out white space, stand before. */
function pointAt(words: readonly Text[], count: number): [Text, number] | null {
  let left = count;
  for (const text of words) {
    const length = squash(text.data).length;
    if (left < length) {
      const ink = [...text.data.matchAll(/\S/g)][left];
      return ink ? [text, ink.index] : null;
    }
    left -= length;
  }
  return null;
}

/** Where the quote stands in the log now; null while its turn is folded or its words are gone. */
export function findQuote(log: Element, quote: string, { turn, nth, aside = false }: Place): Range | null {
  const start =
    turn === undefined
      ? null
      : [...log.querySelectorAll<HTMLElement>("[data-turn]")].find((el) => el.dataset.turn === turn);
  if (start === undefined) return null;
  const words = wordsIn(log, start, aside);
  const all = squash(words.map((text) => text.data).join(""));
  const sought = squash(quote);
  let at = all.indexOf(sought);
  for (let n = 0; n < nth && at >= 0; n++) at = all.indexOf(sought, at + 1);
  if (at < 0 || !sought) return null;
  const [from, to] = [pointAt(words, at), pointAt(words, at + sought.length - 1)];
  if (!from || !to) return null;
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(to[0], to[1] + 1);
  return range;
}
