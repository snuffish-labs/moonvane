// The diffs of a review: its files one under another with their lines, notes and drafts, the ruler at their edge, and
// what the review asks of them. The review around them keeps its own keys, header, file list and panels.

import type { FileDiff } from "@moonvane/core";
import { type ComponentProps, useCallback, useRef } from "react";
import { backToCode, goToTop } from "./code-field.js";
import { type FileActs, ReviewedFile, useFileActs } from "./FileDiffView.js";
import { articleOf, pathAt } from "./file-at.js";
import { useFileInView } from "./in-view.js";
import { type Kind, move } from "./move.js";
import { WithRuler } from "./Ruler.js";
import type { RulerNote } from "./ruler-marks.js";
import { SelectionComment } from "./SelectionComment.js";
import { isChanged, isViewed, type Viewed } from "./viewed.js";

/** A review's hold on its diffs, which `Diffs` draws: where they are, and the ways to go in them. */
export function useDiffs(files: readonly FileDiff[], viewed: Viewed) {
  const pane = useRef<HTMLElement | null>(null);
  const inView = useFileInView(files);
  const { onShown } = inView;
  return {
    files,
    viewed,
    pane,
    inView,
    /** The pane's ref. */
    draw: useCallback(
      (drawn: HTMLElement | null) => {
        pane.current = drawn;
        onShown(drawn);
      },
      [onShown],
    ),
    /** Brings a file's top to the diffs' top and the focus into it; false when it isn't among them. */
    goToFile: useCallback((path: string): boolean => {
      const file = articleOf(pane.current, path);
      if (file) goToTop(file);
      return file !== undefined;
    }, []),
    /** Moves the focus to the next (`by` 1) or previous `kind`, going round the ends with `wrap`. */
    move: (kind: Kind, by: 1 | -1, wrap: boolean) => {
      if (pane.current) move(pane.current, kind, by, wrap);
    },
    /** What V marks, pressed at `at`: the file it is in, else the first not viewed, so pressing it again walks down them. */
    fileForV: (at: Element): FileDiff | undefined =>
      files.find((f) => f.path === pathAt(at)) ?? files.find((f) => !isViewed(viewed, f)),
    /** Gives the focus back to the line the cursor was on, else to the diffs: the box or button that had it has gone. */
    refocus: () => backToCode(pane.current) || pane.current?.focus({ preventScroll: true }),
  };
}

type FileProps = ComponentProps<typeof ReviewedFile>;

export function Diffs(props: {
  of: ReturnType<typeof useDiffs>;
  acts: Omit<FileActs, "onRead">;
  /** The file a comment is being written in, and where. */
  writing: FileProps["writing"];
  /** What the ruler marks beside the changes, on any file. */
  notes: readonly RulerNote[];
  /** What a file shows of the review's own: whether it is folded, its drafts, and what can be done with it. */
  file: (f: FileDiff) => Omit<FileProps, "file" | "viewed" | "changed" | "writing" | "acts">;
}) {
  const { of, writing, notes, file } = props;
  const { files, viewed, draw, inView } = of;
  const acts = useFileActs({ ...props.acts, onRead: inView.onRead });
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
        {files.map((f) => (
          <ReviewedFile
            key={f.path}
            file={f}
            viewed={isViewed(viewed, f)}
            changed={isChanged(viewed, f)}
            writing={writing?.path === f.path ? writing : null}
            acts={acts}
            {...file(f)}
          />
        ))}
        <SelectionComment onWrite={props.acts.onWrite} />
      </section>
    </WithRuler>
  );
}
