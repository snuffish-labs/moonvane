import type { FileDiff } from "@moonvane/core";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FindBox } from "../find/FindBox.js";
import { useFindKey } from "../find/find-key.js";
import { markFound } from "../find/marks.js";
import { typing } from "../keys.js";
import { cursorAt, pointAt, putCursor, takesComment } from "./code-field.js";
import type { useDiffs } from "./Diffs.js";
import { articleOf, pathAt } from "./file-at.js";
import { hidesLines, type Match, matchesIn, matchFrom, type Spot } from "./matches.js";

/** A line's name among its file's rows: its number on its side. */
const nameOf = (line: number, removed: boolean) => `${removed ? "old" : "new"} ${line}`;

/** The line a row draws, by its number and side. None for the copy of an unchanged line on Split's old side. */
function lineIn(row: Element | null): Pick<Spot, "line" | "removed"> | null {
  const { kind, old, new: now } = row?.querySelector<HTMLElement>(".kd-diff-line")?.dataset ?? {};
  return now !== undefined || kind === "del" ? { line: Number(now ?? old), removed: now === undefined } : null;
}

/** The drawn rows of a file by the names of their lines. */
function rowsOf(article: HTMLElement): Map<string, HTMLElement> {
  const rows = new Map<string, HTMLElement>();
  for (const row of article.querySelectorAll<HTMLElement>(".kd-review-row")) {
    const at = lineIn(row);
    if (at) rows.set(nameOf(at.line, at.removed), row);
  }
  return rows;
}

/** The matches of a file whose lines are drawn, and where each is. */
function drawnIn(article: HTMLElement, matches: readonly Match[]) {
  const rows = matches.length > 0 ? rowsOf(article) : null;
  return matches.flatMap((match) => {
    const row = rows?.get(nameOf(match.line, match.removed));
    if (!row) return [];
    const range = document.createRange();
    range.setStart(...pointAt(row, match.from));
    range.setEnd(...pointAt(row, match.to));
    return [{ match, range, row }];
  });
}

/** Where the reader is in the diffs: the cursor, else the first line under the pane's top. */
function readingAt(pane: HTMLElement, files: readonly FileDiff[]): Spot | null {
  const cursor = cursorAt();
  if (cursor && pane.contains(cursor.row)) {
    const at = lineIn(cursor.row) ?? lineIn(takesComment(cursor.row));
    const path = pathAt(cursor.row);
    if (path && at) return { path, ...at, from: cursor.column };
  }
  const { top } = pane.getBoundingClientRect();
  const below = (el: Element) => el.getBoundingClientRect().bottom > top;
  const article = [...pane.querySelectorAll<HTMLElement>(".kd-review-file")].find(below);
  const file = files.find((f) => f.path === article?.dataset.path);
  if (!article || !file) return null;
  // Rows, and what stands for them: a gap, a hunk's head, the plain lines of a file that isn't drawn yet.
  const first = [...article.querySelectorAll<HTMLElement>("[data-line], .kd-review-row")].find(
    (el) => below(el) && (!el.matches(".kd-review-row") || lineIn(el) !== null),
  );
  const standIn = { line: Number(first?.dataset.line ?? 0), removed: file.status === "deleted" };
  return { path: file.path, ...(lineIn(first ?? null) ?? standIn), from: 0 };
}

/** Brings a match into view, unless it is in sight already, clear of the find box. */
function show(range: Range, row: HTMLElement, box: Element | null): void {
  const at = row.getBoundingClientRect();
  const pane = row.closest(".kd-review-diffs")?.getBoundingClientRect();
  const top = box?.getBoundingClientRect().bottom ?? 0;
  if (at.height === 0 || at.top < top || at.bottom > (pane?.bottom ?? 0)) row.scrollIntoView?.({ block: "center" });
  // An unwrapped file's lines scroll sideways inside it.
  const lines = row.closest<HTMLElement>(".kd-review-lines");
  const [word, view] = [range.getBoundingClientRect?.(), lines?.getBoundingClientRect()];
  if (!lines || !word || !view || (word.left >= view.left && word.right <= view.right)) return;
  lines.scrollLeft += word.left - view.left - view.width / 2;
}

/** What the box says isn't searched, so its count is never quietly wrong. */
function leftOutOf(what: { gaps: boolean; noted: boolean; narrowed: boolean }): string | null {
  const names = [
    ...(what.gaps ? ["unchanged lines that are hidden"] : []),
    ...(what.noted ? ["comments"] : []),
    ...(what.narrowed ? ["files outside this chapter"] : []),
  ];
  const said = new Intl.ListFormat("en").format(names);
  return said === "" ? null : `${said[0]?.toUpperCase()}${said.slice(1)} aren't searched.`;
}

/**
 * ⌘F in a review: finds in every line its diffs show, drawn or not, and opens the file a match is in. It holds what is
 * typed itself, so typing draws the box and the marks and not the files.
 */
export function FindInDiffs(props: {
  of: ReturnType<typeof useDiffs>;
  /** Whether comments stand in the diffs. */
  noted: boolean;
  narrowed: boolean;
  onReveal: ((path: string) => void) | undefined;
}) {
  const { of, noted, narrowed, onReveal } = props;
  const { files, gaps, pane } = of;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Finding waits while a key is being answered, so typing stays quick in a long review.
  const looked = useDeferredValue(query);
  // Where the match gone to is looked for from: where the reader was, then each match stepped to.
  const [spot, setSpot] = useState<Spot | null>(null);
  // Whether the match is still to be gone to: its file may have to open and draw first.
  const going = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const was = useRef<Element | null>(null);

  const matches = useMemo(() => (open ? matchesIn(files, gaps, looked) : []), [open, files, gaps, looked]);
  const byFile = useMemo(() => {
    const own = new Map<string, Match[]>();
    for (const m of matches) {
      const had = own.get(m.path);
      if (had) had.push(m);
      else own.set(m.path, [m]);
    }
    return own;
  }, [matches]);
  const at = useMemo(() => matchFrom(files, gaps, matches, spot), [files, gaps, matches, spot]);
  const hides = useMemo(() => open && files.some((f) => hidesLines(f, gaps)), [open, files, gaps]);
  const now = matches[at];

  const start = () => {
    if (!open && pane.current) {
      was.current = document.activeElement;
      setSpot(readingAt(pane.current, files));
      going.current = query !== "";
      setOpen(true);
    }
    take();
  };
  const take = () => {
    field.current?.focus();
    field.current?.select();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `take` only reads the field.
  useLayoutEffect(() => {
    if (open) take();
  }, [open]);

  const close = () => {
    const back = was.current;
    // Esc pressed outside the box leaves the focus there.
    if (field.current?.closest(".kd-find")?.contains(document.activeElement)) {
      const row = now && articleOf(pane.current, now.path);
      const on = row && rowsOf(row).get(nameOf(now.line, now.removed));
      if (back instanceof HTMLElement && back.isConnected && typing(back)) back.focus({ preventScroll: true });
      else if (!on || !putCursor(on, now.from)) of.refocus();
    }
    setOpen(false);
  };
  useFindKey(pane, open, { onOpen: start, onClose: close });

  const step = (by: 1 | -1) => {
    going.current = true;
    // ↵ can come before what was just typed is found.
    const all = looked === query ? matches : matchesIn(files, gaps, query);
    const from = looked === query ? at : matchFrom(files, gaps, all, spot);
    // A new one each time, so the only match is gone to again too.
    const next = all[(from + by + all.length) % all.length];
    if (next) setSpot({ ...next });
  };

  const paint = () => {
    const articles = pane.current?.querySelectorAll<HTMLElement>(".kd-review-file") ?? [];
    const drawn = [...articles].flatMap((a) => drawnIn(a, byFile.get(a.dataset.path ?? "") ?? []));
    const gone = drawn.find((d) => d.match === now);
    // Its file opens first, and the one before folds, which both move the lines.
    if (gone && going.current && looked === query && of.revealed === gone.match.path) {
      going.current = false;
      const box = field.current?.closest(".kd-find") ?? null;
      show(gone.range, gone.row, box);
      // A box drawn anew as its file opened, such as a suggestion being edited, takes the focus.
      if (!box?.contains(document.activeElement)) field.current?.focus();
    }
    return markFound(
      drawn.map((d) => d.range),
      gone?.range,
    );
  };
  // After each draw, and each time the diffs draw: a file scrolled near, colours that arrive.
  useLayoutEffect(() => {
    if (!open || !pane.current) return;
    let unmark = paint();
    const drawn = new MutationObserver(() => {
      unmark();
      unmark = paint();
    });
    drawn.observe(pane.current, { childList: true, subtree: true });
    return () => {
      drawn.disconnect();
      unmark();
    };
  });

  // Opens the file of a match to go to; the draw that follows goes there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each match gone to; what it calls is new each draw.
  useEffect(() => {
    const file = files.find((f) => f.path === now?.path);
    if (!file || !going.current || looked !== query) return;
    if (of.revealed !== file.path) of.reveal(file);
    onReveal?.(file.path);
  }, [now, spot, looked]);

  if (!open) return null;
  return (
    <FindBox
      field={field}
      query={query}
      onQuery={(typed) => {
        going.current = true;
        setQuery(typed);
      }}
      at={at}
      count={matches.length}
      looking={looked !== query}
      leftOut={leftOutOf({ gaps: hides, noted, narrowed })}
      onStep={step}
      onClose={close}
    />
  );
}
