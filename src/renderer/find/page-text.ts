// Where a pane's own text says what ⌘F looks for, read from the page. A match can run over a change of type, such as from
// a word into code, but not from one block into the next.

import { asShown } from "./query.js";

/** Not the pane's words: its buttons, key chips, what only a screen reader gets, and what is being written. */
const SKIPPED = `.kd-find, .kd-button, .kd-kbd, .kd-sr-only, .kd-steps-toggle, .kd-said-more, .kd-composer,
  [aria-hidden="true"], textarea, select, script, style`;

/** What a row says of a fold's own text. It is marked, but only the text itself is counted. */
const GIST = ".kd-fold";

/** `matches` in reading order, and the same words in the `gists` of folds. */
export type Found = { matches: Range[]; gists: Range[] };

/** What an element is to find: the nearest block it is in, and whether its text is left out, or a gist. */
type Kind = { block: Element; skipped: boolean; gist: boolean };

function kindsIn(pane: Element): (el: Element) => Kind {
  const kinds = new Map<Element, Kind>([[pane, { block: pane, skipped: false, gist: false }]]);
  const kindOf = (el: Element): Kind => {
    const had = kinds.get(el);
    if (had) return had;
    const around = el.parentElement ? kindOf(el.parentElement) : { block: el, skipped: true, gist: false };
    const { display, visibility } = getComputedStyle(el);
    const unseen = (display === "none" && !el.hasAttribute("data-folded-text")) || visibility === "hidden";
    const kind = {
      block: display.startsWith("inline") ? around.block : el,
      skipped: around.skipped || unseen || el.matches(SKIPPED),
      gist: around.gist || el.matches(GIST),
    };
    kinds.set(el, kind);
    return kind;
  };
  return kindOf;
}

/** The point `at` characters into `texts`, which stand one after the other; at a seam, the end of the one before it. */
function pointIn(texts: readonly Text[], at: number, end: boolean): [Text, number] | null {
  let left = at;
  for (const text of texts) {
    if (left < text.length || (end && left === text.length)) return [text, left];
    left -= text.length;
  }
  return null;
}

/** Every place in `pane` that says `query`, in what stands folded too. */
export function findIn(pane: Element, query: string): Found {
  const found: Found = { matches: [], gists: [] };
  if (query.trim() === "") return found;
  const looked = asShown(query);
  const kindOf = kindsIn(pane);
  let block: Element | null = null;
  let gist = false;
  let texts: Text[] = [];
  const look = () => {
    for (const m of texts
      .map((t) => t.data)
      .join("")
      .matchAll(looked)) {
      const [from, to] = [pointIn(texts, m.index, false), pointIn(texts, m.index + m[0].length, true)];
      if (!from || !to) continue;
      const range = document.createRange();
      range.setStart(...from);
      range.setEnd(...to);
      (gist ? found.gists : found.matches).push(range);
    }
  };
  const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const kind = text.parentElement && kindOf(text.parentElement);
    if (!kind || kind.skipped) continue;
    if (kind.block !== block) {
      look();
      texts = [];
    }
    ({ block, gist } = kind);
    texts.push(text);
  }
  look();
  return found;
}

/** What `pane` shows of itself but not to find: a sealed drawing, and what other tabs hold. */
export function unreadIn(pane: Element): string[] {
  return [
    ...(pane.querySelector("iframe") ? ["drawings with code"] : []),
    ...(pane.querySelector('[role="tab"][aria-selected="false"]') ? ["tabs that aren't open"] : []),
  ];
}

/** Whether a match at `at` is out of sight in `el`, which scrolls, or under the find box at `over`. */
function hides(el: Element, at: DOMRect, over: DOMRect | undefined): boolean {
  const view = el.getBoundingClientRect();
  const covered = over && at.top < over.bottom && at.bottom > over.top && at.right > over.left && at.left < over.right;
  return covered === true || at.top < view.top || at.bottom > view.bottom;
}

/** Scrolls what stands around a match so that it can be seen, and nothing when it can be already. */
export function bring(match: Range, pane: Element, box: Element | null): void {
  for (let el = match.startContainer.parentElement; el; el = el === pane ? null : el.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(el).overflow)) continue;
    const [at, view] = [match.getBoundingClientRect(), el.getBoundingClientRect()];
    if (el.scrollHeight > el.clientHeight && hides(el, at, box?.getBoundingClientRect()))
      el.scrollTop += at.top - view.top - view.height / 2;
    if (el.scrollWidth > el.clientWidth && (at.left < view.left || at.right > view.right))
      el.scrollLeft += at.left - view.left - view.width / 2;
  }
}

/** The first match that is at or under the top of what it scrolls in, so find starts from what you read. */
export function firstInSight(matches: readonly Range[]): number {
  const tops = new Map<Element | null, number>();
  const topAround = (range: Range) => {
    const log = range.startContainer.parentElement?.closest(".kd-chat, .kd-session-stage-pane") ?? null;
    const top = tops.get(log) ?? log?.getBoundingClientRect().top ?? 0;
    tops.set(log, top);
    return top;
  };
  const first = matches.findIndex((m) => {
    const at = m.getBoundingClientRect();
    return at.height > 0 && at.bottom > topAround(m);
  });
  return Math.max(0, first);
}
