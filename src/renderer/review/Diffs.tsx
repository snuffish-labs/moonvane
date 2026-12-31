// The diffs of a review: its files one under another with their lines, notes and drafts, the ruler at their edge, and
// what the review asks of them. The review around them keeps its own keys, header, file list and panels.

import { type ComponentProps, Fragment, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { backToCode, goToTop, land } from "../code/code-field.js";
import { articleOf, pathAt } from "../code/file-at.js";
import type { Editing } from "./edit-lines.js";
import { type FileActs, type FileDiffHandle, ReviewedFile, sizeOf, useFileActs, waitsForShow } from "./FileDiffView.js";
import { FindInDiffs } from "./FindInDiffs.js";
import type { OpenGaps } from "./gaps.js";
import { useFileInView } from "./in-view.js";
import { DiffsSizes, SizesProbe, useSizes } from "./LaterRows.js";
import { type Kind, move } from "./move.js";
import { WithRuler } from "./Ruler.js";
import type { RulerNote } from "./ruler-marks.js";
import { SelectionComment } from "./SelectionComment.js";
import type { ShownFile } from "./unchanged.js";
import { isChanged, isViewed, type Viewed } from "./viewed.js";

/** Where to go in the diffs: a file, at its top or at one of its lines now, or with `removed`, at one it lost. */
export type Place = { path: string; line: number | null; removed?: boolean };

/** The row of a line that takes a comment, while it is drawn. */
export function rowAt(pane: ParentNode | null, { path, line, removed }: Place): HTMLElement | null {
  const file = articleOf(pane, path);
  return (
    file?.querySelector<HTMLElement>(`.kd-review-row[data-side="${removed ? "old" : "new"}"][data-at="${line}"]`) ??
    null
  );
}

const center = (row: HTMLElement) => row.scrollIntoView?.({ block: "center" });

/** A review's hold on its diffs, which `Diffs` draws: where they are, and the ways to go in them. */
export function useDiffs(files: readonly ShownFile[], viewed: Viewed) {
  const pane = useRef<HTMLElement | null>(null);
  const inView = useFileInView(files);
  const { onShown } = inView;
  const views = useRef(new Map<string, FileDiffHandle>());
  const latest = useRef<Place | null>(null);
  const [gaps, setGaps] = useState<ReadonlyMap<string, OpenGaps>>(new Map());
  const [revealed, setRevealed] = useState<{ path: string; viewed: boolean } | null>(null);
  const shown = files.find((f) => f.path === revealed?.path);
  // Marked viewed there, or no longer, it folds as the others do.
  if (revealed && shown && isViewed(viewed, shown) !== revealed.viewed) setRevealed(null);
  return {
    files,
    viewed,
    pane,
    inView,
    views,
    /** The lines of each file's open gaps, by path. */
    gaps,
    onGaps: (f: ShownFile, opened: OpenGaps) => setGaps((was) => new Map(was).set(f.path, opened)),
    /** The path of the file ⌘F went into, which stays open and drawn until it goes into another. */
    revealed: revealed?.path ?? null,
    /**
     * Whether a file stays open and drawn whatever it is marked: where ⌘F is, and where a comment is being written, which
     * would lose its text.
     */
    held: (path: string, writing: { path: string } | null) => path === revealed?.path || path === writing?.path,
    reveal: (f: ShownFile) => setRevealed({ path: f.path, viewed: isViewed(viewed, f) }),
    /** The pane's ref. */
    draw: useCallback(
      (drawn: HTMLElement | null) => {
        pane.current = drawn;
        onShown(drawn);
      },
      [onShown],
    ),
    /**
     * Goes to a place, which takes the focus so the review's keys go on from there: the line, else the file's top. A line
     * the diff hides is gone to once its file has opened the gap; the top is where the file says so if it can't. With
     * `keep` the focus stays where it is, as in a palette. False when the file isn't among them.
     */
    go: useCallback((place: Place, keep = false): boolean => {
      latest.current = place;
      const { path, line, removed } = place;
      const file = articleOf(pane.current, path);
      if (!file) return false;
      if (line === null && !keep) {
        goToTop(file);
        return true;
      }
      const arrive = keep ? center : land;
      const row = rowAt(pane.current, place);
      if (row) {
        arrive(row);
        return true;
      }
      // The file itself holds the focus while its line is read, which says that the focus hasn't moved on.
      file.scrollIntoView?.({ block: "start" });
      if (!keep) file.focus({ preventScroll: true });
      // Reading the file can take a while: by then the focus may have moved on, or the palette gone elsewhere.
      const stayed = () => (keep ? latest.current === place : file.contains(document.activeElement));
      if (line !== null && !removed) views.current.get(path)?.goTo(line, (opened) => stayed() && arrive(opened));
      return true;
    }, []),
    /** Moves the focus to the next (`by` 1) or previous `kind`, going round the ends with `wrap`. */
    move: (kind: Kind, by: 1 | -1, wrap: boolean) => {
      if (pane.current) move(pane.current, kind, by, wrap);
    },
    /**
     * What V marks, pressed at `at`: the file it is in, else the first not viewed, so pressing it again walks down them.
     * One that didn't change has no mark.
     */
    fileForV: (at: Element): ShownFile | undefined => {
      const its = files.find((f) => f.path === pathAt(at)) ?? files.find((f) => !f.unchanged && !isViewed(viewed, f));
      return its?.unchanged ? undefined : its;
    },
    /** Gives the focus back once the box or button that had it has gone: to the line the cursor was on, else to `or`. */
    refocus: (or: HTMLElement | null = pane.current) => backToCode(pane.current) || or?.focus({ preventScroll: true }),
  };
}

/** The files the review opens with: the first one, and those after it while the lines before them leave room in the window. */
function filesInSight(files: readonly ShownFile[], folded: (f: ShownFile) => boolean): ReadonlySet<string> {
  const row = 20;
  const inSight = new Set<string>();
  let lines = 0;
  for (const f of files) {
    if (lines * row > window.innerHeight) break;
    inSight.add(f.path);
    lines += folded(f) || waitsForShow(f) ? 0 : sizeOf(f);
  }
  return inSight;
}

type FileProps = ComponentProps<typeof ReviewedFile>;

export function Diffs(props: {
  of: ReturnType<typeof useDiffs>;
  acts: Omit<FileActs, "onRead" | "onGaps">;
  /** The file a comment is being written in, and where. */
  writing: FileProps["writing"];
  /** The lines you are changing yourself. */
  editing?: Editing | null;
  /** What the ruler marks beside the changes, on any file. */
  notes: readonly RulerNote[];
  /** What a file shows of the review's own: whether it is folded, its drafts, and what can be done with it. */
  file: (f: ShownFile) => Omit<FileProps, "file" | "viewed" | "changed" | "writing" | "acts" | "views">;
  /** What stands over one file. */
  over?: (f: ShownFile) => ReactNode;
  /** What stands over the files and scrolls with them. */
  above?: ReactNode;
  /** What stands under the files and scrolls with them. */
  below?: ReactNode;
  /** Whether `of` holds only some of the review's files, as one chapter's. */
  narrowed?: boolean;
  /** Told where ⌘F goes, where the review folds or hides hunks of its own. */
  onReveal?: (place: Place) => void;
  /** Whether there are comments/threads/drafts outside the ruler marks (e.g. PR/file-level threads or replies). */
  hasNotes?: boolean;
}) {
  const { of, writing, editing = null, notes, file, over, above, below, narrowed = false, onReveal, hasNotes } = props;
  const { files, viewed, draw, inView, views } = of;
  const acts = useFileActs({ ...props.acts, onRead: inView.onRead, onGaps: of.onGaps });
  const probe = useRef<HTMLDivElement>(null);
  const sizes = useSizes(of.pane, probe);
  const opened = (f: ShownFile) => {
    const own = file(f);
    return of.held(f.path, writing) || f.path === editing?.path ? { ...own, folded: false, keepDrawn: true } : own;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a file folded later is drawn already, or comes near.
  const inSight = useMemo(() => filesInSight(files, (f) => opened(f).folded), [files]);
  return (
    <WithRuler file={inView.file} notes={notes} whole={inView.whole}>
      <section
        ref={draw}
        className="kd-review-diffs"
        aria-label="Diffs"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
        tabIndex={0}
        data-view-focus
        onScroll={inView.onScroll}
        onFocus={inView.onFocus}
      >
        {above}
        <SizesProbe ref={probe} />
        <DiffsSizes value={sizes}>
          {files.map((f) => (
            <Fragment key={f.path}>
              {over?.(f)}
              <ReviewedFile
                file={f}
                viewed={isViewed(viewed, f)}
                changed={isChanged(viewed, f)}
                writing={writing?.path === f.path ? writing : null}
                acts={acts}
                views={views}
                opensInSight={inSight.has(f.path)}
                {...opened(f)}
              />
            </Fragment>
          ))}
        </DiffsSizes>
        {below}
        {props.acts.onWrite && <SelectionComment onWrite={props.acts.onWrite} ask={props.acts.ask} />}
      </section>
      <FindInDiffs of={of} noted={hasNotes ?? notes.length > 0} narrowed={narrowed} onReveal={onReveal} />
    </WithRuler>
  );
}
