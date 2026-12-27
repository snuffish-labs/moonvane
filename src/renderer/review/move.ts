// Moves over a review's diffs: to the next file, change, thread or suggestion, a file's ends, and a hunk's fold.

import { focusedAt, goToTop, land, lineOver, OPEN_ROW, reveal } from "../code/code-field.js";
import { pathAt } from "../code/file-at.js";

/** What a review moves to by key (plan RX13, decision 0040). */
export type Kind = "change" | "thread" | "suggestion" | "file";

const SELECTORS: Record<Kind, string> = {
  change: ".kd-review-hunk-head",
  thread: ".kd-pull-thread",
  suggestion: "[data-suggestion]",
  file: ".kd-review-file",
};

/** The line or the element the focus is on inside `diffs`, or null when it is on the diffs themselves or elsewhere. */
function cursorIn(diffs: HTMLElement): Element | null {
  const at = focusedAt();
  return at !== null && at !== diffs && diffs.contains(at) ? at : null;
}

/**
 * The line the cursor goes to for `el`: the first one a hunk changes, or the one a thread or a suggestion stands under.
 * Null where that isn't in a field, as above the files or in a folded hunk: `el` takes the focus itself.
 */
function lineOf(el: HTMLElement, kind: Kind): HTMLElement | null {
  if (kind === "file") return null;
  if (kind !== "change") return lineOver(el);
  return firstChanged(el.closest(".kd-review-hunk"));
}

/** The first line a hunk changes, once its lines are drawn. */
export function firstChanged(hunk: Element | null | undefined): HTMLElement | null {
  const lines = hunk?.querySelectorAll('[role="textbox"] .kd-diff-line:not([data-kind="ctx"])');
  const rows = [...(lines ?? [])].map((line) => line.closest<HTMLElement>(".kd-review-row"));
  // In Split the cursor stays on its side where the change has a line there.
  return rows.find((row) => row?.matches(OPEN_ROW)) ?? rows[0] ?? null;
}

/** Goes to a thread or a suggestion, which opens as it gets the focus, and leaves the cursor on its line. */
export function landOn(el: HTMLElement, kind: Kind): void {
  // First, since a change that didn't show may not have its lines drawn.
  reveal(el);
  const line = lineOf(el, kind);
  if (kind === "file") goToTop(el);
  else el.focus({ preventScroll: line !== null });
  if (line) land(line);
  // In zen mode it stands under the whole change, which can be taller than the view.
  if (el.closest("[data-said-at]")) el.scrollIntoView?.({ block: "nearest" });
}

/** Where a motion can stop: what takes the cursor or the focus there, and the element it goes to. */
type Stop = readonly [at: HTMLElement, el: HTMLElement];

/** Which of `stops` is the next (`by` 1) or the previous from `from`; past either end when there is none. */
function stepFrom(from: Element | null, stops: Stop[], by: 1 | -1): number {
  if (!from) return by === 1 ? 0 : stops.length - 1;
  const holds = ([at, el]: Stop) => at.contains(from) || el.contains(from);
  // Two suggestions can share a line, and the current one is where N or ]s went.
  const current = stops.findIndex((stop) => holds(stop) && stop[1].dataset.current === "true");
  const on = current >= 0 ? current : stops.findIndex(holds);
  if (on >= 0) return on + by;
  // Between two of them, the one before the focus counts as the one it is on, so ]c goes to the next change.
  const before = stops.filter(([at]) => at.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING).length;
  return by === 1 ? before : before - 1;
}

/**
 * Moves the focus to the next (`by` 1) or previous `kind` in `diffs`, counted from the focus, going round the ends
 * with `wrap`; from no focus, the first or the last. Says where it landed, as the status bar shows it.
 */
export function move(diffs: HTMLElement, kind: Kind, by: 1 | -1, wrap: boolean): string {
  const all = [...diffs.querySelectorAll<HTMLElement>(SELECTORS[kind])];
  if (all.length === 0) return `No ${kind}s`;
  const each = all.map((el): Stop => [lineOf(el, kind) ?? el, el]);
  // Two threads under one line are one stop: from there the next would be the same line again. A suggestion opens as it
  // is gone to, so each is a stop of its own.
  const stops = kind === "suggestion" ? each : each.filter(([at], i) => each.findIndex((s) => s[0] === at) === i);
  let to = stepFrom(cursorIn(diffs), stops, by);
  if (to < 0 || to >= stops.length) {
    if (!wrap) return `No ${by === 1 ? "next" : "previous"} ${kind}`;
    to = (to + stops.length) % stops.length;
  }
  const el = stops[to]?.[1];
  if (!el) return `No ${kind}s`;
  landOn(el, kind);
  return `${kind} ${all.indexOf(el) + 1} of ${all.length}`;
}

/** gg and G: the focus to the top or the bottom of the file it is in, else of the first file. */
export function end(diffs: HTMLElement, to: "top" | "bottom"): string | null {
  const file = cursorIn(diffs)?.closest<HTMLElement>(".kd-review-file") ?? diffs.querySelector(".kd-review-file");
  if (!file) return null;
  const path = pathAt(file) ?? "";
  if (to === "top") {
    goToTop(file);
    return `Top of ${path}`;
  }
  // A file whose rows aren't drawn yet ends at its last hunk's head.
  const last = [...file.querySelectorAll<HTMLElement>(`${OPEN_ROW}, .kd-review-hunk-head`)].at(-1) ?? file;
  if (last.matches(".kd-review-row")) land(last);
  else {
    reveal(last);
    last.focus();
  }
  return `Bottom of ${path}`;
}

/** A hunk the review folds to its head, by its file and its place in that file. */
export type Fold = { path: string; hunk: number; open: boolean };

/** zc and zo: the hunk the focus is in, which keeps the focus on its head once its lines fold away. */
export function fold(diffs: HTMLElement, open: boolean, onFold: (f: Fold) => void): string | null {
  const head = cursorIn(diffs)?.closest(".kd-review-hunk")?.querySelector<HTMLElement>(".kd-review-hunk-head");
  const file = head?.closest(".kd-review-file");
  if (!head || !file) return null;
  const heads = [...diffs.querySelectorAll(SELECTORS.change)];
  onFold({
    path: pathAt(file) ?? "",
    hunk: [...file.querySelectorAll(SELECTORS.change)].indexOf(head),
    open,
  });
  head.focus();
  return `change ${heads.indexOf(head) + 1} of ${heads.length} ${open ? "unfolded" : "folded"}`;
}
