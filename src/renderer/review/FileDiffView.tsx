// One changed file in a review: its header, its hunks with the lines between them, and what is said on them.

import type { FileDiff, Hunk, DiffLine as Line } from "@moonvane/core";
import {
  type ComponentProps,
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  memo,
  type ReactNode,
  type Ref,
  type RefObject,
  useContext,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Code, DiffLine, numbersTo } from "../../ui/components/Diff.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { isKey, useKeys } from "../bound-keys.js";
import { goToTop, useCodeField } from "../code/code-field.js";
import { type EnclosingLine, languageOf, useColours } from "../code/highlight.js";
import { errorText } from "../error-text.js";
import { isMac, typing } from "../keys.js";
import type { AskAct } from "./ask-lines.js";
import { CodeLooks } from "./code-look.js";
import { useMarked } from "./commented.js";
import { lastLine, linesOf, type Spot } from "./comments.js";
import { Drafts, type FileComments } from "./Drafts.js";
import { type Editing, linesToEdit } from "./edit-lines.js";
import { FarFile } from "./FarFile.js";
import { type Gap, gapLines, gapsIn, gapsOf, type OpenGaps, openGaps } from "./gaps.js";
import { isGenerated } from "./generated.js";
import { useHoveredName } from "./hovered-name.js";
import { BinaryDiff } from "./ImageDiff.js";
import { guidesOf, hangOf } from "./indent.js";
import { LaterRows, useLaterFile } from "./LaterRows.js";
import { type EditActs, LineEditor } from "./LineEditor.js";
import { LongFile } from "./LongFile.js";
import { LinesMenu, opener, undoWords, useLineTarget, useNote } from "./menus.js";
import { useNameUses } from "./name-uses.js";
import { useNear } from "./near.js";
import { copyCode, selectFrom, usePickRange } from "./range.js";
import { splitRows } from "./split.js";
import type { ShownFile } from "./unchanged.js";
import { marked, marksOf, runsOf } from "./word-diff.js";

/** What a review asks of a file's diff: `goTo` a line of the file now, opening the gap that hides it. */
export type FileDiffHandle = { goTo: (line: number, land: (row: HTMLElement) => void) => void };

type FileDiffProps = {
  ref?: Ref<FileDiffHandle>;
  file: ShownFile;
  folded: boolean;
  comments?: FileComments;
  /**
   * What else shows under a line, such as teammates' threads on a pull request; `linesAt` reads the new side's lines
   * from one line to another, null where the diff doesn't hold them all. `said`: they stand under the whole change, as in
   * zen mode, and say which line they are on.
   */
  notesAt?: (spot: Spot, linesAt: (from: number, to: number) => string[] | null, said: boolean) => ReactNode;
  /** A box open under a line whatever the mode, such as the one that asks Claude about it. */
  boxAt?: (spot: Spot, linesAt: (from: number, to: number) => string[] | null) => ReactNode;
  /** Whether a line has a dot in the gutter, as one Claude suggests a comment on does. */
  markAt?: (spot: Spot) => boolean;
  /** Draw the file now, near the view or not: it holds notes or drafts that keys like N walk to. */
  keepDrawn?: boolean;
  /** It is in sight as the review opens, so its lines are drawn with it and not a frame later. */
  opensInSight?: boolean;
  /** The file's lines now, read when a gap is first opened. */
  lines: () => Promise<string[]>;
  /** Told how many lines the file has, once they are read. */
  onRead?: (count: number) => void;
  /** Told the lines of the gaps that are open, by the hunk each gap is before, and an empty map once they close. */
  onGaps?: (opened: OpenGaps) => void;
  /** Takes one hunk back out of the file; the diff reads again once it is done. None for a read-only diff. */
  revert?: (hunk: Hunk) => Promise<void>;
  /** Changing the file's lines yourself, and the ones being changed; none where they can't be. */
  edit?: FileEdit | undefined;
  /** Old and new side by side instead of one column. */
  split: boolean;
  /**
   * The hunks folded to their head, by their place in the file (zc in a pull request's review): their lines go, and
   * what shows under them (threads, drafts, suggestions) stays, under the head.
   */
  shut?: ReadonlySet<number> | undefined;
  /** Zen mode: the one hunk that shows, by its place in the file, and null for a file that isn't up; none out of zen. */
  only?: number | null | undefined;
  /** What the review says of the file under its path in zen mode: why it matters. */
  why?: string | undefined;
  /** Whether the file is marked viewed, and its header's Viewed box; none where a diff isn't reviewed. */
  viewed?: { on: boolean; changed: boolean; onToggle: () => void };
  /** Asks Claude about lines; none without a session to ask. */
  ask?: AskAct;
  /** Opens the file in Antigravity at a line (null: its top); none where MoonVane has no folder for it. */
  onOpen?: (line: number | null) => Promise<void>;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

type FileEdit = EditActs & { at: Editing | null; onEdit: (at: Editing) => void };

/** What a file's diff tells the review it is in. */
/** A review that only reads has none of the three that write comments. */
export type FileActs = Partial<Pick<FileComments, "onWrite" | "onAdd" | "onDiscard">> & {
  /** Asks Claude about lines; none without a session to ask. */
  ask?: AskAct | undefined;
  onToggle: (file: FileDiff) => void;
  lines: (file: FileDiff) => Promise<string[]>;
  onRead: (file: FileDiff, count: number) => void;
  onGaps: (file: FileDiff, opened: OpenGaps) => void;
  /** Changes lines of the files that are `edits`; none in a review that can't. */
  edit?: Omit<FileEdit, "at"> | undefined;
};

/** The review's functions for its files, in one ref: they are other ones at each draw, which would draw every file. */
export function useFileActs(acts: FileActs): RefObject<FileActs> {
  const latest = useRef(acts);
  latest.current = acts;
  return latest;
}

type ReviewedFileProps = Pick<
  FileDiffProps,
  | "file"
  | "folded"
  | "split"
  | "shut"
  | "only"
  | "why"
  | "mac"
  | "notesAt"
  | "boxAt"
  | "markAt"
  | "keepDrawn"
  | "opensInSight"
> &
  Pick<FileComments, "drafts" | "writing" | "asked" | "suggestedNote" | "quotesPart"> & {
    viewed: boolean;
    changed: boolean;
    /** The lines being changed, null for none; undefined where the file's can't be. */
    edits?: Editing | null | undefined;
    acts: RefObject<FileActs>;
    /** Where the review finds the file's handle, by path. */
    views?: RefObject<Map<string, FileDiffHandle>>;
    revert?: (path: string, hunk: Hunk) => Promise<void>;
    onOpen?: ((path: string, line: number | null) => Promise<void>) | undefined;
  };

/** Whether two props say the same; the drafts are filtered out anew at each draw, so of a list each entry counts. */
const isSame = (a: unknown, b: unknown) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

const sameProps = (was: ReviewedFileProps, now: ReviewedFileProps) =>
  (Object.keys({ ...was, ...now }) as (keyof ReviewedFileProps)[]).every((name) => isSame(was[name], now[name]));

/** A file in a review, drawn again only when something about it changed: a review can have a thousand. */
export const ReviewedFile = memo(function ReviewedFile(props: ReviewedFileProps) {
  const { file, viewed, changed, edits, acts, views, revert, onOpen, ...diff } = props;
  const { drafts, writing, asked = null, suggestedNote, quotesPart = false, ...shown } = diff;
  return (
    <FileDiffView
      {...shown}
      file={file}
      ref={(view) => {
        if (view) views?.current.set(file.path, view);
        else views?.current.delete(file.path);
      }}
      {...(!file.unchanged && { viewed: { on: viewed, changed, onToggle: () => acts.current.onToggle(file) } })}
      {...(acts.current.onWrite && {
        comments: {
          ...{ drafts, writing, asked },
          onWrite: (spot) => acts.current.onWrite?.(spot),
          onAdd: (d) => acts.current.onAdd?.(d),
          onDiscard: (d) => acts.current.onDiscard?.(d),
          ...(suggestedNote !== undefined && { suggestedNote }),
          quotesPart,
        },
      })}
      {...(acts.current.ask && {
        ask: { key: acts.current.ask.key, open: (lines: Spot) => acts.current.ask?.open(lines) },
      })}
      lines={() => acts.current.lines(file)}
      onRead={(count) => acts.current.onRead(file, count)}
      onGaps={(opened) => acts.current.onGaps(file, opened)}
      {...(edits !== undefined &&
        acts.current.edit && {
          edit: {
            at: edits,
            onEdit: (at) => acts.current.edit?.onEdit(at),
            onSave: async (hunk, caret) => acts.current.edit?.onSave(hunk, caret),
            onLeave: () => acts.current.edit?.onLeave(),
          },
        })}
      {...(revert && { revert: (hunk: Hunk) => revert(file.path, hunk) })}
      {...(onOpen && { onOpen: (line: number | null) => onOpen(file.path, line) })}
    />
  );
}, sameProps);

// Past this many rows a file's diff starts folded: a generated file can't stall the review.
const LARGE = 1000;

/** The file's lines now, for the gaps between hunks: read once, the first time one opens. */
type Whole =
  { state: "unread" } | { state: "reading" } | { state: "read"; lines: string[] } | { state: "error"; message: string };

/** The hunk asked about (Revert, then Revert this change?), being reverted, or that failed to. */
export type Reverting =
  { hunk: Hunk; state: "asking" | "reverting" } | { hunk: Hunk; state: "error"; message: string } | null;

export const sizeOf = (file: FileDiff) => file.hunks.reduce((n, h) => n + h.lines.length, 0);

/** Whether a file waits for Show: a very large diff, or a generated one. */
export const waitsForShow = (file: FileDiff) => sizeOf(file) > LARGE || isGenerated(file);

/**
 * Whether a file's rows are drawn: rows, colours and word marks only for a file near the viewport, so a long review
 * stays quick to open and scroll; a very large diff or a generated file waits for Show. The one that is `up` in zen mode
 * draws at once, for the cursor to go in.
 */
function useDrawn(
  article: RefObject<HTMLElement | null>,
  file: FileDiff,
  opensInSight: boolean | undefined,
  keepDrawn: boolean,
  up: boolean,
) {
  const near = useNear(article, ".kd-review-diffs", opensInSight);
  const size = sizeOf(file);
  const [showLarge, setShowLarge] = useState(false);
  const large = waitsForShow(file) && !showLarge && !keepDrawn;
  const foldedAs = `${isGenerated(file) ? "Generated" : "Large diff"} · ${size.toLocaleString("en")} ${size === 1 ? "line" : "lines"}`;
  const drawn = (near || keepDrawn || up) && !large;
  return { foldedAs, large, drawn, long: drawn && size > LARGE, setShowLarge };
}

/**
 * ← and → scroll an unwrapped file's lines from its header or the file itself, where ]f and Wrap leave the focus; from
 * inside the lines, the browser scrolls them.
 */
function scrollLines(e: KeyboardEvent): boolean {
  const by = { ArrowLeft: -40, ArrowRight: 40 }[e.key];
  if (by === undefined || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  const lines = e.currentTarget.querySelector(".kd-review-lines");
  if (!lines || lines.contains(e.target as Element)) return false;
  lines.scrollLeft += by;
  return true;
}

/**
 * A file's Wrap: its unified lines wrap as Settings says until W or the header's Wrap switches them here; split lines always wrap, and a file
 * that shows no lines (folded, or binary) shows no Wrap.
 */
function useWrap(split: boolean, folded: boolean, binary: boolean, mac: boolean) {
  const { wrapLines } = useContext(CodeLooks);
  const [picked, setPicked] = useState<boolean | null>(null);
  const wrap = picked ?? wrapLines;
  const toggle = () => setPicked(!wrap);
  return {
    // The article's data-wrap, which the CSS wraps by.
    data: wrap && !split ? true : undefined,
    button: split || folded || binary ? null : { on: wrap, toggle },
    onKeyDown: (e: KeyboardEvent) => {
      if (split) return;
      if (!wrap && scrollLines(e)) {
        e.preventDefault();
        return;
      }
      if (typing(e.target) || !isKey(e.nativeEvent, "review.wrap", mac)) return;
      e.preventDefault();
      e.stopPropagation();
      toggle();
    },
  };
}

/**
 * Marking a file viewed partway through it folds it, and the pane would be left as far down as the file was long, past
 * files not read yet: it goes back to the folded file's header instead.
 */
function useStayOnFold(article: RefObject<HTMLElement | null>, folded: boolean) {
  const was = useRef(folded);
  // Whether the pane's top was inside the file, measured as the diffs scroll: once it folds, a file that was wholly
  // above the pane looks the same as one that was being read.
  const reading = useRef(false);
  useEffect(() => {
    const el = article.current;
    const pane = el?.closest(".kd-review-diffs");
    if (!el || !pane) return;
    const measure = () => {
      const top = pane.getBoundingClientRect().top;
      const file = el.getBoundingClientRect();
      reading.current = file.top < top && file.bottom > top;
    };
    measure();
    pane.addEventListener("scroll", measure, { passive: true });
    return () => pane.removeEventListener("scroll", measure);
  }, [article]);
  useLayoutEffect(() => {
    if (folded && !was.current && reading.current) article.current?.scrollIntoView?.({ block: "start" });
    was.current = folded;
  }, [article, folded]);
}

/**
 * The new side's line at the top of a file's lines while its header is stuck: the first one below the header and the
 * sticky scroll line under it. Null while the file's own top is in sight.
 */
function topLineOf(article: HTMLElement, pane: Element): number | null {
  const head = article.querySelector(".kd-review-file-head");
  const file = article.getBoundingClientRect();
  const paneTop = pane.getBoundingClientRect().top;
  // Only the file under the pane's top has its rows measured: every drawn file listens as the diffs scroll.
  if (!head || file.top >= paneTop || file.bottom <= paneTop) return null;
  // jsdom has no stylesheet, so no row height: the line measured there is the one right under the header.
  const stickyLine = Number.parseFloat(getComputedStyle(article).getPropertyValue("--diff-head")) || 0;
  const below = head.getBoundingClientRect().bottom + stickyLine;
  const rows = article.querySelectorAll<HTMLElement>(".kd-review-row[data-line]");
  // Rows run down the file in order, so the first one reaching below the line is found by halving.
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((rows[mid]?.getBoundingClientRect().bottom ?? 0) > below) hi = mid;
    else lo = mid + 1;
  }
  const line = rows[lo]?.dataset.line;
  return line === undefined ? null : Number(line);
}

/** `topLineOf` the file, measured again as the diffs scroll, while `on`. */
function useTopLine(article: RefObject<HTMLElement | null>, on: boolean): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const el = article.current;
    const pane = el?.closest(".kd-review-diffs");
    if (!on || !el || !pane) {
      setTop(null);
      return;
    }
    const measure = () => setTop(topLineOf(el, pane));
    measure();
    pane.addEventListener("scroll", measure, { passive: true });
    return () => pane.removeEventListener("scroll", measure);
  }, [article, on]);
  return top;
}

/**
 * Sticky scroll (RX14): the declarations around the top line while the file is drawn, not folded, and its header is
 * stuck. They are found in the whole file, read the first time the file is scrolled into, since its hunks leave out the
 * declarations above them; a file with no grammar has none, and a file with no gaps is all in its hunks.
 */
function useStickyScroll(p: {
  article: RefObject<HTMLElement | null>;
  file: FileDiff;
  on: { drawn: boolean; folded: boolean };
  enclosingOf: (line: number) => EnclosingLine[];
  /** Reads the file the first time it is scrolled into; a read that failed is tried again only from a gap's button. */
  readWhole: () => void;
  whole: Whole["state"];
}): EnclosingLine[] {
  const { article, file, on, enclosingOf, readWhole, whole } = p;
  const top = useTopLine(article, on.drawn && !on.folded);
  const stuck = top !== null;
  const reads = languageOf(file.path) !== null && gapsOf(file).length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read when the file is scrolled into, not on every render.
  useEffect(() => {
    if (stuck && reads && whole === "unread") readWhole();
  }, [stuck, reads]);
  return top === null ? [] : enclosingOf(top);
}

/**
 * Goes to a line of the file now: `land` gets its row, once the gap that holds the line is open and drawn. A gap that
 * can't be read says so in the file, and nothing lands.
 */
function useGoToLine(
  article: RefObject<HTMLElement | null>,
  file: FileDiff,
  whole: Whole["state"],
  openGap: (gap: Gap) => void,
) {
  const [going, setGoing] = useState<{ line: number; land: (row: HTMLElement) => void } | null>(null);
  const rowAt = (line: number) => article.current?.querySelector<HTMLElement>(`.kd-review-row[data-line="${line}"]`);
  // After each render: the row is there once its gap's lines are drawn.
  useLayoutEffect(() => {
    if (going === null) return;
    const row = rowAt(going.line);
    if (row) going.land(row);
    // Given up on once the read ends without the line, so a later read doesn't jump there.
    if (row || whole === "read" || whole === "error") setGoing(null);
  });
  return (line: number, land: (row: HTMLElement) => void) => {
    const row = rowAt(line);
    if (row) {
      land(row);
      return;
    }
    const gap = gapsOf(file).find((g) => g.from <= line && (g.to === null || line <= g.to));
    if (!gap) return;
    setGoing({ line, land });
    openGap(gap);
  };
}

/**
 * Opens the gaps the first of `ranges` crosses, so the lines they hide show, marked as the others are. What opens may push the
 * box down out of sight: it is brought back into view.
 */
function useRangeGaps(
  article: RefObject<HTMLElement | null>,
  file: FileDiff,
  ranges: (Spot | null)[],
  gaps: { open: ReadonlySet<number>; whole: Whole["state"]; openGap: (gap: Gap) => void },
) {
  const { open, whole, openGap } = gaps;
  const range = ranges.find((r) => r !== null) ?? null;
  const opening = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per range; a gap stays open after.
  useEffect(() => {
    const closed = range ? gapsIn(file, range).filter((g) => !open.has(g.before)) : [];
    if (closed.length > 0) opening.current = true;
    closed.forEach(openGap);
  }, [range && `${range.removed} ${linesOf(range)}`]);
  // After each render: the lines are there once the file is read.
  useLayoutEffect(() => {
    if (!opening.current || whole === "unread" || whole === "reading") return;
    if (whole === "read" && range && gapsIn(file, range).some((g) => !open.has(g.before))) return;
    opening.current = false;
    const at = document.activeElement;
    if (article.current?.contains(at))
      at?.closest(".kd-review-box, .kd-ask-under")?.scrollIntoView?.({ block: "nearest" });
  });
}

/** One file's hunks, with the unchanged lines between them a click away; a viewed file folds to its header. */
/**
 * The new side's lines from one line to another, from the diff or the whole file once read; null where neither holds
 * them all. `picked` is those of the comment being written, on the side it is on, to quote them and for a suggested change
 * (RX17). A range can run over lines the diff folds away, so then it reads the whole file.
 */
function usePicked(file: FileDiff, whole: Whole, writing: Spot | null | undefined, readWhole: () => void) {
  const read = whole.state === "read" ? whole.lines : null;
  const { olds, news } = useMemo(() => {
    const folded = read ? gapsOf(file).flatMap((g) => gapLines(g, read)) : [];
    const all = [...file.hunks.flatMap((h) => h.lines), ...folded];
    const by = (side: "old" | "new") =>
      new Map(all.flatMap((l) => (l[side] === undefined ? [] : [[l[side], l.text] as const])));
    return { olds: by("old"), news: by("new") };
  }, [file, read]);
  const linesIn = (side: ReadonlyMap<number, string>, from: number, to: number): string[] | null => {
    const at: string[] = [];
    for (let n = from; n <= to; n++) {
      const text = side.get(n);
      if (text === undefined) return null;
      at.push(text);
    }
    return at;
  };
  const picked = writing ? linesIn(writing.removed ? olds : news, writing.line, lastLine(writing)) : null;
  const missing = !!writing && picked === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: readWhole reads the file once, however often it's called.
  useEffect(() => {
    if (missing) readWhole();
  }, [missing]);
  return { linesAt: (from: number, to: number) => linesIn(news, from, to), picked };
}

const spotIn = (file: FileDiff, l: Line): Spot => ({
  path: file.path,
  line: l.new ?? l.old ?? 0,
  removed: l.kind === "del",
});

/** The field over the lines of a file you are changing, and which lines it stands for. */
function useEditor(
  file: FileDiff,
  edit: FileEdit | undefined,
  of: {
    linesAt: (from: number, to: number) => string[] | null;
    whole: Whole;
    readWhole: () => void;
    mac: boolean;
  },
) {
  const { linesAt, whole, readWhole, mac } = of;
  const chips = useKeys(mac);
  const editing = edit?.at ?? null;
  // The lines are saved into the whole file, with the ones around them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: readWhole reads the file once, however often it's called.
  useEffect(() => {
    if (editing) readWhole();
  }, [editing]);
  const isEdited = (l: Line | null) =>
    editing !== null && l?.new !== undefined && l.new >= editing.line && l.new <= lastLine(editing);
  const lines = editing && linesAt(editing.line, lastLine(editing));
  /** The field, in the place of the first of its lines. */
  const editor = (l: Line | null) =>
    edit &&
    editing &&
    l?.new === editing.line && (
      <div className="kd-review-span" contentEditable={false}>
        {lines ? (
          <LineEditor
            {...{ lines, mac }}
            at={editing}
            whole={whole.state === "read" ? whole.lines : null}
            onSave={edit.onSave}
            onLeave={edit.onLeave}
          />
        ) : (
          <p className="kd-review-note">Reading the lines…</p>
        )}
      </div>
    );
  const menuEdit = edit && {
    lines: (l: Line) => linesToEdit(file, spotIn(file, l), 0, true),
    act: edit.onEdit,
    keys: chips("review.edit"),
  };
  return { editing, isEdited, editor, menuEdit };
}

/** The highest line number the file shows, on either side: its last hunk's, or its last line's once that gap is open. */
function lastShown(file: FileDiff, open: ReadonlySet<number>, whole: Whole): number {
  const last = file.hunks.at(-1);
  if (!last) return 0;
  const end = { old: last.oldStart + last.oldLines - 1, new: last.newStart + last.newLines - 1 };
  const after = open.has(file.hunks.length) && whole.state === "read" ? whole.lines.length - end.new : 0;
  return Math.max(end.old, end.new) + after;
}

/** A file's lines are one text field with a cursor, of which Split opens one side at a time. */
const isField = (file: FileDiff, drawn: boolean) => drawn && file.hunks.length > 0;

const NONE: readonly Hunk[] = [];

/**
 * The hunks to draw now, and what stands in for the lines of a file that `waits` to come near. That one's hunks come
 * once the review shows: most of a long review is in them, and none of it is seen yet.
 */
function useHunks(
  file: FileDiff,
  p: Omit<Parameters<typeof useLaterFile>[0], "hunks" | "on" | "gaps"> & {
    waits: boolean;
    drawn: boolean;
    gaps: number;
    shut: ReadonlySet<number> | undefined;
    open: ReadonlySet<number>;
  },
) {
  const { waits, drawn, gaps, shut, open, ...looks } = p;
  // A folded hunk has what is said of it under its head, and an open gap its lines.
  const counted = !shut?.size && open.size === 0;
  const on = waits && file.hunks.length > 0;
  const later = useLaterFile({ ...looks, hunks: file.hunks, on, gaps: counted ? gaps : null });
  // A file that comes near before that takes its hunks with it: without them or its room, the ones after it would jump.
  const filled = useDeferredValue(true, later.room === undefined) || drawn;
  const hunks = filled ? file.hunks : NONE;
  // Without its hunks, the gap after the last one waits too.
  return { later, isRoom: later.room && "", hunks, end: filled ? hunks.length : null };
}

export function FileDiffView(props: FileDiffProps) {
  const {
    ref,
    file,
    folded,
    comments,
    notesAt,
    boxAt,
    markAt,
    keepDrawn = false,
    opensInSight,
    lines,
    onRead,
    onGaps,
    revert,
    edit,
    split,
    shut,
    only,
    why,
    viewed,
    ask,
    onOpen,
    mac = isMac(),
  } = props;
  const chips = useKeys(mac);
  const { note, copy, open: opening } = useNote();
  // The file opens where its first change is.
  const firstLine = file.hunks[0]?.newStart ?? null;
  const openAt = opener(file, onOpen, opening);
  const openFile = () => openAt?.(firstLine);
  const [whole, setWhole] = useState<Whole>({ state: "unread" });
  const article = useRef<HTMLElement>(null);
  const { foldedAs, large, drawn, long, setShowLarge } = useDrawn(
    article,
    file,
    opensInSight,
    keepDrawn,
    typeof only === "number",
  );
  const colours = useColours(drawn ? file : null, whole.state === "read" ? whole.lines : null);
  const marks = useMemo(
    () => (drawn ? new Map(file.hunks.flatMap((h) => [...marksOf(h.lines)])) : new Map<Line, never>()),
    [file, drawn],
  );
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [reverting, setReverting] = useState<Reverting>(null);
  // A new or deleted file is all one kind of line, so a tint would say nothing: the bar and the gutter mark its rows.
  const wholeFile = file.status === "added" || file.status === "deleted";
  const spotOf = (l: Line) => spotIn(file, l);
  const lineTarget = useLineTarget();
  const { tabWidth } = useContext(CodeLooks);
  const wrap = useWrap(split, folded, file.binary, mac);
  useStayOnFold(article, folded);
  useHoveredName(article);
  useNameUses(article);
  const writes = useCodeField(article);
  const field = isField(file, drawn);
  const range = usePickRange(article, comments);
  useMarked(article, range.held, "held");
  // The file changed: its lines and gaps are of the version before.
  const blob = useRef(file.blob);
  useLayoutEffect(() => {
    if (blob.current === file.blob) return;
    blob.current = file.blob;
    setWhole({ state: "unread" });
    setOpen(new Set());
  }, [file.blob]);
  const readWhole = () => {
    if (whole.state !== "unread" && whole.state !== "error") return;
    setWhole({ state: "reading" });
    lines().then(
      (read) => {
        if (blob.current !== file.blob) return;
        setWhole({ state: "read", lines: read });
        onRead?.(read.length);
      },
      (err: unknown) => blob.current === file.blob && setWhole({ state: "error", message: errorText(err) }),
    );
  };

  const { linesAt, picked } = usePicked(file, whole, comments?.writing, readWhole);
  const { editing, isEdited, editor, menuEdit } = useEditor(file, edit, { linesAt, whole, readWhole, mac });

  const openGap = (gap: Gap) => {
    setOpen((was) => new Set(was).add(gap.before));
    readWhole();
  };

  const opened = useMemo(() => openGaps(file, open, whole.state === "read" ? whole.lines : null), [file, open, whole]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `onGaps` is another one at each draw.
  useEffect(() => {
    if (opened.size === 0) return;
    onGaps?.(opened);
    return () => onGaps?.(new Map());
  }, [opened]);

  useRangeGaps(article, file, [editing, range.settled], { open, whole: whole.state, openGap });

  const declared = useDeclaredAt(file, only, colours.enclosingOf, readWhole);

  const goTo = useGoToLine(article, file, whole.state, openGap);
  useImperativeHandle(ref, () => ({ goTo }));

  const enclosing = useStickyScroll({
    article,
    file,
    on: { drawn, folded },
    enclosingOf: colours.enclosingOf,
    readWhole,
    whole: whole.state,
  });

  /**
   * One line: the + that comments on it, and the line. `side` picks the numbers a split diff shows, and `guides` is how
   * far its indent guides run.
   */
  const cell = (l: Line, side: "both" | "old" | "new", hunk: Hunk | undefined, guides: number, commentable = true) => {
    const spot = spotOf(l);
    const newNo = side === "old" ? undefined : l.new;
    return (
      <div
        // Drawn afresh once an input method wrote in the lines.
        key={`${side} ${writes}`}
        className="kd-review-row"
        style={{ "--hang": hangOf(l.text, tabWidth), "--guides": `${guides}ch` } as CSSProperties}
        ref={lineTarget.track({ line: l, side, hunk, commentable })}
        {...range.row(l, side, spot, commentable)}
        // The new side's line, which the sticky scroll line follows.
        data-line={newNo}
        data-target={lineTarget.isTarget(l, side) || undefined}
        data-suggested={(commentable && !saidUnder && markAt?.(spot)) || undefined}
      >
        <DiffLine
          kind={l.kind === "context" ? "ctx" : l.kind}
          oldNo={side === "new" ? undefined : l.old}
          newNo={newNo}
          wholeFile={wholeFile}
        >
          {runsOf(marked(colours.tokensOf(l), marks.get(l) ?? [])).map((run, i) => {
            const words = run.map((t, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its run is its identity.
              <Fragment key={j}>
                {t.role ? (
                  <Code kind={t.role} inside={t.in}>
                    {t.text}
                  </Code>
                ) : (
                  t.text
                )}
              </Fragment>
            ));
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a run's place in its line is its identity.
              <Fragment key={i}>{run[0]?.marked ? <mark className="kd-diff-mark">{words}</mark> : words}</Fragment>
            );
          })}
          {/* An empty line's place for the cursor. */}
          {l.text === "" && <br />}
        </DiffLine>
      </div>
    );
  };

  // Zen mode has what is said of a change under all of it (board ZM-change); a generated file is never up there.
  const saidUnder = only !== undefined && !isGenerated(file);
  /** What shows under a line: its notes from outside the diff, then its drafts and the boxes to write in. */
  const notes = (l: Line) => {
    const spot = spotOf(l);
    return (
      <>
        {!saidUnder && notesAt?.(spot, linesAt, false)}
        {boxAt?.(spot, linesAt)}
        {comments && (
          <Drafts comments={comments} spot={spot} picked={picked} mac={mac} shows={saidUnder ? "box" : "all"} />
        )}
      </>
    );
  };
  const said = (h: Hunk) => (
    <div className="kd-review-span kd-zen-notes" contentEditable={false}>
      {h.lines.map((l) => {
        const spot = spotOf(l);
        const side = spot.removed ? "old" : "new";
        return (
          <div key={`${side} ${spot.line}`} data-said-at={spot.line} data-said-side={side}>
            {notesAt?.(spot, linesAt, true)}
            {comments && <Drafts comments={comments} spot={spot} picked={picked} mac={mac} shows="drafts" />}
          </div>
        );
      })}
    </div>
  );

  // Lines only change when the whole list is replaced, so a line's place is its identity.
  const rows = (ls: readonly Line[], key: string, hunk?: Hunk) => {
    const columns = guidesOf(ls, tabWidth);
    const guides = new Map(ls.map((l, i) => [l, columns[i] ?? 0]));
    const guidesAt = (l: Line) => guides.get(l) ?? 0;
    const half = (l: Line | null, side: "old" | "new", commentable: boolean) =>
      l ? cell(l, side, hunk, guidesAt(l), commentable) : <div className="kd-review-empty" contentEditable={false} />;
    return split
      ? splitRows(ls).map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: see above.
          <Fragment key={`${key} ${i}`}>
            {editor(r.right)}
            {/* Lines you are changing leave their room to the ones beside them, or none. */}
            {(r.left || !isEdited(r.right)) && (
              <>
                {half(r.left, "old", r.left !== r.right)}
                {half(isEdited(r.right) ? null : r.right, "new", true)}
              </>
            )}
            <div className="kd-review-span" data-under="old" contentEditable={false}>
              {r.left && r.left !== r.right && notes(r.left)}
            </div>
            <div className="kd-review-span" contentEditable={false}>
              {r.right && notes(r.right)}
            </div>
          </Fragment>
        ))
      : ls.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: see above.
          <div key={`${key} ${i}`}>
            {editor(l)}
            {!isEdited(l) && cell(l, "both", hunk, guidesAt(l))}
            <div className="kd-review-span" contentEditable={false}>
              {notes(l)}
            </div>
          </div>
        ));
  };

  const gaps = gapsShown(file, only);
  const lastNumber = lastShown(file, open, whole);
  const { later, isRoom, hunks, end } = useHunks(file, {
    ...{ split, wraps: wrap.data === true, reverts: revert !== undefined, gaps: gaps.size, shut, open },
    digits: String(lastNumber).length,
    buttons: [openAt, wrap.button].some(Boolean),
    waits: [folded, drawn, large].every((shows) => !shows),
    drawn,
  });
  const gapView = (before: number | null) => {
    const gap = before !== null && gaps.get(before);
    if (!gap) return null;
    const read = opened.get(before);
    if (read) return rows(read, `gap ${before}`);
    const size = gap.to === null ? null : gap.to - gap.from + 1;
    return (
      <button
        key={`gap ${before}`}
        type="button"
        className="kd-review-gap"
        contentEditable={false}
        data-line={gap.from}
        disabled={open.has(before) && whole.state === "reading"}
        onClick={() => openGap(gap)}
      >
        {size === null ? "Show the rest of the file" : `Show ${size} unchanged ${size === 1 ? "line" : "lines"}`}
      </button>
    );
  };

  return (
    <article
      ref={article}
      className="kd-review-file"
      data-focus-back
      data-path={file.path}
      aria-label={file.path}
      tabIndex={-1}
      data-wrap={wrap.data}
      data-colouring={colours.waiting}
      hidden={only === null}
      data-room={isRoom}
      style={{ ...numbersTo(lastNumber), ...later.room }}
      onKeyDown={wrap.onKeyDown}
      onMouseDown={(e) => {
        selectFrom(e);
        range.onMouseDown(e);
      }}
      onCopy={copyCode}
    >
      <Head
        zen={zenHead(only, declared, why)}
        file={file}
        onTop={() => article.current && goToTop(article.current)}
        {...(openAt ? { onOpen: openFile } : {})}
        wrap={wrap.button}
        {...(viewed ? { viewed } : {})}
        enclosing={enclosing}
        onGoTo={(line) => goTo(line, (row) => row.scrollIntoView?.({ block: "start" }))}
      />
      {note}
      <BinaryDiff file={file} shown={!folded && drawn} />
      <FarFile article={article} rows={field} />
      <LongFile {...{ article, long, split, folded, file, opened, shut, only, writes, editing }} wrap={wrap.data} />
      {!folded && large && (
        <p className="kd-review-note">
          {foldedAs}{" "}
          <Button variant="quiet" onClick={() => setShowLarge(true)}>
            Show
          </Button>
        </p>
      )}
      {!folded && colours.error && (
        <p className="kd-review-error" role="alert">
          {colours.error}
        </p>
      )}
      {!folded && whole.state === "error" && (
        <p className="kd-review-error" role="alert">
          {whole.message}
        </p>
      )}
      {!folded && (
        <LinesMenu
          path={file.path}
          field={field}
          lines={lineTarget}
          spotOf={spotOf}
          actions={{
            comment: comments?.onWrite,
            ask: ask && { act: ask.open, keys: chips(ask.key) },
            open: openAt,
            copy: (text) => void copy(text, "the line"),
            edit: menuEdit,
            revert: revert ? (hunk) => setReverting({ hunk, state: "asking" }) : undefined,
          }}
        >
          {hunks.map((h, i) => (
            <div
              key={`${h.oldStart},${h.newStart}`}
              className="kd-review-hunk"
              data-split={split || undefined}
              hidden={isOut(only, i)}
            >
              {gapView(i)}
              <div
                className="kd-review-hunk-head"
                contentEditable={false}
                tabIndex={-1}
                data-line={file.status === "deleted" ? h.oldStart : h.newStart}
              >
                <span className="kd-review-hunk-range">
                  {file.unchanged
                    ? linesWords(h)
                    : `@@ −${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@ ${h.section}`}
                </span>
                {revert && <RevertHunk hunk={h} reverting={reverting} onChange={setReverting} revert={revert} />}
                {!file.unchanged && (
                  <span className="kd-review-hunk-count">
                    hunk {i + 1} of {file.hunks.length}
                    {shut?.has(i) && " · folded"}
                  </span>
                )}
              </div>
              {reverting?.hunk === h && reverting.state === "error" && (
                <p className="kd-review-error" role="alert" contentEditable={false}>
                  {reverting.message}
                </p>
              )}
              {shut?.has(i) ? (
                h.lines.map((l, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in its hunk is its identity.
                  <div key={j} className="kd-review-span" contentEditable={false}>
                    {notes(l)}
                  </div>
                ))
              ) : drawn ? (
                rows(h.lines, "line", h)
              ) : (
                // Until they are drawn: as tall as they will be, so the scrollbar and jumps stay where they will be.
                // Lines that wait for Show are none, and zen mode knows by it that they weren't read.
                <LaterRows
                  lines={h.lines}
                  rows={later.rows[i]}
                  waits={large}
                  split={split}
                  wraps={wrap.data === true}
                  deleted={file.status === "deleted"}
                />
              )}
              {saidUnder && said(h)}
            </div>
          ))}
          <div className="kd-review-hunk" data-split={split || undefined}>
            {gapView(end)}
          </div>
        </LinesMenu>
      )}
    </article>
  );
}

/**
 * A file's header, stuck to the top of the diffs while any of the file shows: its path, what happened to it and how
 * much, Open in Antigravity, Wrap, and Viewed. Its name goes to the file's top.
 */
function FileHeader(props: {
  file: ShownFile;
  onTop: () => void;
  onOpen?: () => void;
  wrap: { on: boolean; toggle: () => void } | null;
  viewed?: { on: boolean; changed: boolean; onToggle: () => void };
  enclosing: EnclosingLine[];
  onGoTo: (line: number) => void;
}) {
  const { file, onTop, onOpen, wrap, viewed, enclosing, onGoTo } = props;
  const chips = useKeys();
  const named = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path;
  const folders = file.path.split("/");
  const name = folders.pop();
  return (
    <header className="kd-review-file-head">
      <div className="kd-review-file-what">
        <h3 className="kd-review-file-name">
          {/* The label is the path the crumbs show, so voice control finds the button by its words. */}
          <button type="button" className="kd-review-file-path" aria-label={named} onClick={onTop}>
            {file.oldPath && <span className="kd-review-crumb">{file.oldPath} →</span>}
            {folders.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a path's folders only change with the whole path.
              <Fragment key={i}>
                <span className="kd-review-crumb">{f}</span>
                <span className="kd-review-crumb" aria-hidden="true">
                  ›
                </span>
              </Fragment>
            ))}
            <span className="kd-review-crumb-name">{name}</span>
          </button>
        </h3>
        <FileState file={file} />
        {viewed?.changed && <span className="kd-pill kd-file-changed">changed since you viewed it</span>}
      </div>
      {onOpen && (
        // The label starts with the words on the button, so voice control finds it by them.
        <Button variant="quiet" aria-label={`Open in Antigravity: ${file.path}`} onClick={onOpen}>
          Open in Antigravity <span aria-hidden="true">↗</span>
        </Button>
      )}
      {wrap && (
        <Button variant="quiet" kbd={chips("review.wrap")} aria-pressed={wrap.on} onClick={wrap.toggle}>
          Wrap
        </Button>
      )}
      {viewed && (
        <label className="kd-review-viewed">
          <input type="checkbox" aria-label={`Viewed ${file.path}`} checked={viewed.on} onChange={viewed.onToggle} />
          Viewed <Kbd keys={chips("review.viewed")} />
        </label>
      )}
      {enclosing.length > 0 && <StickyScroll enclosing={enclosing} onGoTo={onGoTo} />}
    </header>
  );
}

/** The declarations around the top line, outermost first, each a link to its line, the name it gives in --fg. */
function StickyScroll({ enclosing, onGoTo }: { enclosing: EnclosingLine[]; onGoTo: (line: number) => void }) {
  return (
    <nav className="kd-review-sticky-scroll" aria-label="Enclosing declarations">
      {enclosing.map((s, i) => {
        const at = s.label.indexOf(s.name);
        return (
          <Fragment key={s.line}>
            {i > 0 && <span aria-hidden="true">›</span>}
            <button type="button" className="kd-review-sticky-link" onClick={() => onGoTo(s.line)}>
              {at < 0 ? (
                s.label
              ) : (
                <>
                  {s.label.slice(0, at)}
                  <span className="kd-review-sticky-name">{s.name}</span>
                  {s.label.slice(at + s.name.length)}
                </>
              )}
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}

const STATES: Record<FileDiff["status"], [string, "done" | "error" | undefined]> = {
  added: ["new file", "done"],
  deleted: ["deleted", "error"],
  // Not "changed": the file list says that of a file changed since you viewed it.
  modified: ["modified", undefined],
  renamed: ["renamed", undefined],
};

/** Whether zen mode hides a hunk, `only` being the one it shows. */
const isOut = (only: number | null | undefined, hunk: number) => only !== undefined && only !== hunk;

/** A file's gaps by the hunk they stand before; zen mode has none. */
const gapsShown = (file: FileDiff, only: number | null | undefined) =>
  new Map(only === undefined ? gapsOf(file).map((g) => [g.before, g]) : []);

type ZenHead = { hunk: number; declared: string | null; why: string | undefined };
const zenHead = (only: number | null | undefined, declared: string | null, why: string | undefined): ZenHead | null =>
  only === undefined ? null : { hunk: only ?? 0, declared, why };

/** A file's header, or zen mode's. */
const Head = ({ zen, ...head }: ComponentProps<typeof FileHeader> & { zen: ZenHead | null }) =>
  zen ? <ZenFileHead file={head.file} {...zen} /> : <FileHeader {...head} />;

/** Where a hunk is in the file as it is now, or as it was in a deleted one: "line 4", or "lines 34–45". */
function linesWords(h: Hunk): string {
  const [from, count] = h.newLines > 0 ? [h.newStart, h.newLines] : [h.oldStart, h.oldLines];
  return count > 1 ? `lines ${from}–${from + count - 1}` : `line ${from}`;
}

/** The declaration a hunk's first changed line is in, for zen mode, which hides the lines above it; it reads the file. */
function useDeclaredAt(
  file: FileDiff,
  hunk: number | null | undefined,
  enclosingOf: (line: number) => EnclosingLine[],
  readWhole: () => void,
): string | null {
  const lines = file.hunks[hunk ?? -1]?.lines;
  const reads = lines !== undefined && file.status !== "deleted" && languageOf(file.path) !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per change shown, not on every render.
  useEffect(() => {
    if (reads) readWhole();
  }, [reads, lines]);
  const at = lines?.find((l) => l.kind === "add" && l.new !== undefined)?.new;
  return at === undefined ? null : (enclosingOf(at).at(-1)?.name ?? null);
}

/** A file's header in zen mode: its path, and where in it the change shown is. */
function ZenFileHead({ file, hunk, declared, why }: ZenHead & { file: FileDiff }) {
  const cut = file.path.lastIndexOf("/") + 1;
  const at = file.hunks[hunk];
  const where = file.status === "modified" ? null : STATES[file.status][0];
  return (
    <header className="kd-zen-file">
      <h3>
        {file.oldPath && `${file.oldPath} → `}
        {file.path.slice(0, cut)}
        <b>{file.path.slice(cut)}</b>
        {[where, declared ?? (at && where === null ? linesWords(at) : null)].map((w) => w && ` · ${w}`)}
      </h3>
      {why && <p>{why}</p>}
    </header>
  );
}

/** What happened to a file and how many lines it adds and takes away. */
function FileState({ file }: { file: ShownFile }) {
  const [word, state] = file.unchanged ? [file.unchanged] : STATES[file.status];
  return (
    <span className="kd-pill kd-review-file-state" data-state={state}>
      {word}
      {(file.added > 0 || file.removed > 0) && <span aria-hidden="true">·</span>}
      {file.added > 0 && <span data-kind="add">+{file.added}</span>}
      {file.removed > 0 && <span data-kind="del">−{file.removed}</span>}
    </span>
  );
}

/** A hunk's Revert: asks once, then takes the hunk out of the file, or undoes the whole file it is. */
export function RevertHunk({
  hunk,
  reverting,
  onChange,
  revert,
  alone = false,
  waits,
}: {
  hunk: Hunk;
  reverting: Reverting;
  onChange: (r: Reverting) => void;
  revert: (hunk: Hunk) => Promise<void>;
  /** The hunk is the only one that shows, so the button needn't say what it takes back. */
  alone?: boolean;
  /** Why it can't be taken back just now. */
  waits?: string | undefined;
}) {
  const words = undoWords(hunk);
  const mine = reverting?.hunk === hunk ? reverting.state : null;
  const go = () => {
    onChange({ hunk, state: "reverting" });
    revert(hunk).catch((err: unknown) => onChange({ hunk, state: "error", message: errorText(err) }));
  };
  if (mine === "asking" || mine === "reverting")
    return (
      <span className="kd-review-hunk-actions">
        <span>{words.asks}</span>
        <Button variant="quiet" disabled={mine === "reverting"} onClick={() => onChange(null)}>
          Cancel
        </Button>
        <Button variant="secondary" disabled={mine === "reverting" || waits !== undefined} title={waits} onClick={go}>
          {words.does}
        </Button>
      </span>
    );
  return (
    <span className="kd-review-hunk-actions">
      <Button
        variant="quiet"
        disabled={waits !== undefined}
        title={waits}
        onClick={() => onChange({ hunk, state: "asking" })}
      >
        {alone && !hunk.whole ? words.does : words.offers}
      </Button>
    </span>
  );
}
