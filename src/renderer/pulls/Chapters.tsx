import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isGenerated } from "../review/generated.js";

/** A chapter's length as its row says it: about how many minutes, or "skim". */
const lengthOf = (c: Chapter) => (c.minutes > 0 ? `${c.minutes} min` : "skim");
const filesOf = (n: number) => (n === 1 ? "1 file" : `${n} files`);

/**
 * The Chapters lens of a pull request's review (board PRV-Chapters, plan M3 CH2): Claude's chapters in reading order
 * beside the open one, with what to check in it and its files. A chapter whose files are all viewed is ticked.
 */
export function Chapters(props: {
  chapters: Chapter[] | null;
  /** The pull request's files, for each one's counts. */
  files: FileDiff[];
  /** Why Claude put each file where it is in its reading order, by path. */
  why: ReadonlyMap<string, string>;
  isViewed: (path: string) => boolean;
  onToggle: (path: string) => void;
  /** The open chapter, by index. */
  at: number;
  onAt: (at: number) => void;
  /** Read this chapter: the files view with only its files. */
  onRead: (at: number) => void;
}) {
  const { chapters, files, why, isViewed, onToggle, at, onAt, onRead } = props;
  if (!chapters) return null;
  const open = chapters[at];
  const done = (c: Chapter) => c.paths.every(isViewed);
  const minutes = chapters.reduce((sum, c) => sum + c.minutes, 0);
  const total = chapters.reduce((sum, c) => sum + c.paths.length, 0);
  return (
    <div className="kd-chapters">
      <nav className="kd-chapters-list" aria-label="Chapters">
        <h3 className="kd-pull-walk-head">
          <Spark size={12} />
          Claude's reading order
          <span className="kd-chapters-sum">
            {filesOf(total)} · about {minutes} min
          </span>
        </h3>
        <ol>
          {chapters.map((c, i) => (
            <li key={c.title}>
              <button
                type="button"
                className="kd-chapters-row"
                aria-current={i === at || undefined}
                onClick={() => onAt(i)}
              >
                {done(c) ? <StatusRing state="done" size={16} /> : <span className="kd-chapters-n">{i + 1}</span>}
                <span className="kd-chapters-text">
                  <span className="kd-chapters-title">{c.title}</span>
                  <span className="kd-chapters-story">{c.story}</span>
                </span>
                <span className="kd-chapters-size">
                  {filesOf(c.paths.length)}
                  <br />
                  {lengthOf(c)}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="kd-chapters-hint">Files you mark viewed count in every view.</p>
      </nav>
      {open && (
        <section className="kd-chapter" aria-label={open.title}>
          <header className="kd-chapter-head">
            <span className="kd-pulls-caps">
              Chapter {at + 1} of {chapters.length}
            </span>
            <Button variant="secondary" kbd="[[" disabled={at === 0} onClick={() => onAt(at - 1)}>
              Previous chapter
            </Button>
            <Button variant="secondary" kbd="]]" disabled={at === chapters.length - 1} onClick={() => onAt(at + 1)}>
              Next chapter
            </Button>
          </header>
          <h2 className="kd-chapter-title">{open.title}</h2>
          {open.note && (
            <p className="kd-chapter-note">
              <Spark size={12} />
              {open.note}
            </p>
          )}
          <section className="kd-chapter-files" aria-label="Files in this chapter">
            <h3 className="kd-pulls-caps">
              Files in this chapter · {open.paths.filter(isViewed).length} of {open.paths.length} viewed
            </h3>
            <ul>
              {open.paths.map((path) => {
                const f = files.find((x) => x.path === path);
                return (
                  <li key={path}>
                    <input
                      type="checkbox"
                      aria-label={`Viewed ${path}`}
                      checked={isViewed(path)}
                      onChange={() => onToggle(path)}
                    />
                    <span className="kd-chapter-file">
                      <span className="kd-chapter-path">
                        {path}
                        {f && (
                          <span className="kd-pull-counts">
                            {f.added > 0 && <span data-kind="add">+{f.added}</span>}
                            {f.removed > 0 && <span data-kind="del">−{f.removed}</span>}
                          </span>
                        )}
                      </span>
                      {why.get(path) && <span className="kd-pull-walk-why">{why.get(path)}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
          <span>
            <Button variant="primary" kbd="↵" onClick={() => onRead(at)}>
              Read this chapter
            </Button>
          </span>
        </section>
      )}
    </div>
  );
}

type ChapterKey = "lens" | "read";

/** What a key does in a review with chapters: ⇧C switches lens; in Chapters, ↵ reads the open one ([[ and ]] are motions). */
function chapterKeyOf(e: KeyboardEvent, inChapters: boolean): ChapterKey | null {
  const target = e.target as Element;
  // Letters typed in a box are text, and ↵ on a button is that button's.
  if (target.closest("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.shiftKey) return e.key === "C" ? "lens" : null;
  if (!inChapters) return null;
  return e.key === "Enter" && !target.closest("button, a") ? "read" : null;
}

/**
 * A review's chapters (plan M3 CH2): which lens shows, the open chapter, and the chapter Read this chapter narrowed the
 * files to. `listed` is the files the files view shows; `onKey` takes the lens's keys and says whether it did.
 */
export function useChapters<F extends { path: string }>(chapters: Chapter[] | null, files: F[], refocus: () => void) {
  const [lens, setLens] = useState<"files" | "chapters">("files");
  const [picked, setPicked] = useState(0);
  const [folded, setFolded] = useState(false);
  const [only, setOnly] = useState<number | null>(null);
  // A new push's read can have fewer chapters: the open one stays in range, and a narrowing past the end lapses.
  const at = Math.min(picked, Math.max(0, (chapters?.length ?? 1) - 1));
  const reading = only === null ? undefined : chapters?.[only];
  const listed = reading ? files.filter((f) => reading.paths.includes(f.path)) : files;
  /** Opens a chapter, or folds the open one in the file tree with null: going to one opens it there again. */
  const setAt = (i: number | null) => {
    if (i !== null) setPicked(i);
    setFolded(i === null);
  };
  const read = (i: number) => {
    setAt(i);
    setOnly(i);
    setLens("files");
    refocus();
  };
  /** The files view with `path` in it: a file outside the chapter being read brings every file back. */
  const show = (path: string) => {
    if (!listed.some((f) => f.path === path)) setOnly(null);
    setLens("files");
  };
  const showAll = () => {
    setOnly(null);
    setLens("files");
  };
  const onKey = (e: KeyboardEvent): boolean => {
    const key = chapters ? chapterKeyOf(e, lens === "chapters") : null;
    if (key === null) return false;
    e.preventDefault();
    if (key === "lens") setLens(lens === "files" ? "chapters" : "files");
    else read(at);
    return true;
  };
  // ]] and [[ (decision 0040): the next or previous chapter, stopping at the ends as its buttons do.
  const step = (by: 1 | -1) => setAt(Math.min(Math.max(0, at + by), (chapters?.length ?? 1) - 1));
  const chapter = reading
    ? { label: `Chapter ${(only ?? 0) + 1}: ${reading.title}`, onAll: () => setOnly(null) }
    : null;
  return { lens, setLens, at, openAt: folded ? null : at, setAt, step, read, show, showAll, listed, chapter, onKey };
}

/**
 * Opens the chapter of the file in view each time the diffs move to another file. Until then one you folded
 * stays folded, and one you opened to look in, or picked in the Chapters lens, stays open.
 */
export function useChapterInView(props: {
  chapters: Chapter[] | null;
  lens: "files" | "chapters";
  inView: { file: FileDiff | undefined; restart: () => void };
  open: (at: number) => void;
  root: RefObject<HTMLElement | null>;
}) {
  const { chapters, lens, inView, open, root } = props;
  const [was, setWas] = useState<{ place?: string | undefined; lens: string; focused: boolean }>({
    lens,
    focused: false,
  });
  // The rows of a chapter that folds go, and the focus with them: the review takes it, so its keys still work.
  useLayoutEffect(() => {
    if (was.focused && document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  }, [was, root]);
  const { file } = inView;
  // The list has the generated files in a row of their own, whatever chapter names them.
  const at = file && !isGenerated(file) ? (chapters?.findIndex((c) => c.paths.includes(file.path)) ?? -1) : -1;
  // Without a read there is nothing to open. A push's new read can put the same file in another chapter.
  const place = chapters && file ? `${file.path} in ${chapters[at]?.title}` : was.place;
  if (place === was.place && lens === was.lens) return;
  // As it draws, so the list never shows the file's mark on a chapter that is about to open.
  setWas({ place, lens, focused: root.current?.contains(document.activeElement) === true });
  if (lens === was.lens) {
    if (lens === "files" && at >= 0) open(at);
  }
  // The diffs go, and are at their top when they are back.
  else if (lens === "chapters") inView.restart();
}

/** The review header's switch between the files and the chapters, while the read has chapters. */
export function LensSwitch(props: {
  chapters: boolean;
  lens: "files" | "chapters";
  onLens: (lens: "files" | "chapters") => void;
}) {
  const { chapters, lens, onLens } = props;
  if (!chapters) return null;
  return (
    <fieldset className="kd-review-scopes">
      <legend className="kd-sr-only">Lens</legend>
      <button type="button" aria-pressed={lens === "files"} className="kd-review-scope" onClick={() => onLens("files")}>
        Files
      </button>
      <button
        type="button"
        aria-pressed={lens === "chapters"}
        className="kd-review-scope"
        onClick={() => onLens("chapters")}
      >
        Chapters <Kbd keys="⇧C" />
      </button>
    </fieldset>
  );
}
