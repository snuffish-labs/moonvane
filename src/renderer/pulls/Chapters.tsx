import type { Chapter, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { useKeys } from "../bound-keys.js";
import { isGenerated } from "../review/generated.js";
import { canReadAgain, chapterAt, whyMissed } from "./by-claude.js";
import { ReadAgain } from "./ReadAgain.js";

/** A chapter's note as items to tick: one per line or sentence, a leading "- " dropped. */
const checksOf = (note: string) =>
  note
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*•]\s+/, "").trim())
    .filter((s) => s.length > 0);

/** A chapter's files to read, which the generated ones aren't (decision 0037). */
function inChapter(chapter: Chapter, files: FileDiff[]) {
  const paths = new Set(chapter.paths);
  return files.filter((f) => paths.has(f.path) && !isGenerated(f));
}

/**
 * A review's chapters (plan M3 CH2, FT9): the open one, and the one Read this chapter narrowed the files to. `listed` is
 * the files Files shows, of which the list leaves out the ones you viewed (`isSeen`) with Hide viewed. `onNarrow` is told before they become others, and `refocus` takes the focus of a button that
 * goes with them.
 */
export function useChapters(
  chapters: Chapter[] | null,
  files: FileDiff[],
  isSeen: (f: FileDiff) => boolean,
  { onNarrow, refocus }: { onNarrow: () => void; refocus: () => void },
) {
  const [hideViewed, setHideViewed] = useState(false);
  const [picked, setPicked] = useState(0);
  const [folded, setFolded] = useState(false);
  const [only, setOnly] = useState<number | null>(null);
  const holding = (counts: (f: FileDiff) => boolean) =>
    (chapters ?? []).flatMap((c, i) => (inChapter(c, files).some(counts) ? [i] : []));
  const readable = holding(() => true);
  // A push can take the chapter you read away, or its files: then every file is back.
  const reading = only !== null && readable.includes(only) ? only : null;
  // The list has no row for a chapter with no file to show, so it is never the open one: `rowsOf` opens the first then.
  const inList = holding((f) => !(hideViewed && isSeen(f)));
  const at = reading ?? (inList.includes(picked) ? picked : (inList[0] ?? 0));
  const chapter = reading === null ? undefined : chapters?.[reading];
  const listed = chapter ? files.filter((f) => chapter.paths.includes(f.path)) : files;
  /** Opens a chapter, or folds the open one with null: going to one opens it again. */
  const setAt = (i: number | null) => {
    if (i !== null) setPicked(i);
    setFolded(i === null);
  };
  const narrow = (i: number | null) => {
    if (i !== reading) onNarrow();
    if (i !== null) setAt(i);
    setOnly(i);
  };
  return {
    at,
    openAt: folded || inList.length === 0 ? null : at,
    setAt,
    /**
     * ]] and [[ (decision 0040): opens the next or previous chapter, stopping at the ends, and reads it while one is
     * read. By folder the list has none to open otherwise. `onOpen` is told when it opened one; what it answers is for the status bar.
     */
    step: (by: 1 | -1, folders: boolean, onOpen: () => void): string => {
      const among = reading === null ? inList : readable;
      if (among.length === 0) return "No chapters";
      if (folders && reading === null) return "The chapters are in Suggested";
      const next = among[among.indexOf(at) + by];
      if (next === undefined) return `No ${by === 1 ? "next" : "previous"} chapter`;
      if (reading === null) setAt(next);
      else narrow(next);
      onOpen();
      return `chapter ${next + 1} of ${chapters?.length}`;
    },
    /** Read this chapter: only its files; null brings all of them back. */
    narrow,
    /** Makes sure `path` is in Files: one of the files outside the chapter being read brings them all back. */
    show: (path: string) => {
      const isIn = (among: readonly FileDiff[]) => among.some((f) => f.path === path);
      if (isIn(files) && !isIn(listed)) setOnly(null);
    },
    listed,
    reading,
    hideViewed,
    onHideViewed: () => setHideViewed(!hideViewed),
    /** What the list says over it while one chapter is read. */
    chapter: chapter
      ? {
          label: `Chapter ${at + 1}: ${chapter.title}`,
          onAll: () => {
            narrow(null);
            refocus();
          },
        }
      : null,
  };
}

/**
 * Opens the chapter of the file in view each time the diffs move to another file. Until then one you folded stays
 * folded, and one you opened to look in stays open.
 */
export function useChapterInView(props: {
  chapters: Chapter[] | null;
  file: FileDiff | undefined;
  open: (at: number) => void;
}) {
  const { chapters, file, open } = props;
  const [was, setWas] = useState<string>();
  // The list has the generated files in a row of their own, whatever chapter names them.
  const at = file && !isGenerated(file) ? (chapters?.findIndex((c) => c.paths.includes(file.path)) ?? -1) : -1;
  // Without a read there is nothing to open. A push's new read can put the same file in another chapter.
  const place = chapters && file ? `${file.path} in ${chapters[at]?.title}` : was;
  if (place === was) return;
  // As it draws, so the list never shows the file's mark on a chapter that is about to open.
  setWas(place);
  if (at >= 0) open(at);
}

/**
 * The chapter at the head of the context rail (board FT-suggested, plan FT9): its story, what to check in it to tick, how
 * far through it you are, and Read this chapter. It is the one being read, else the one open in the list, else the one
 * of the file in view.
 */
export function ChapterBlock(props: {
  chapters: Chapter[] | null;
  /** The open one, by index; null while it is folded. */
  openAt: number | null;
  /** Whether the list has the chapters, rather than the folders alone. */
  inList: boolean;
  /** The chapter Files is narrowed to, by index. */
  reading: number | null;
  file: FileDiff | undefined;
  /** Every file of the pull request in the pushes shown. */
  files: FileDiff[];
  isViewed: (f: FileDiff) => boolean;
  ticked: string[];
  onTick: (check: string) => void;
  onRead: (at: number | null) => void;
  firstRead: InboxPull["firstRead"];
  /** Has Claude read what it missed; undefined where nothing can. */
  onReadAgain: (() => Promise<void>) | undefined;
}) {
  const { chapters, openAt, inList, reading, file, files, isViewed, ticked, onTick, onRead } = props;
  const { firstRead, onReadAgain } = props;
  const chips = useKeys();
  const at =
    reading ?? (inList ? openAt : null) ?? chapters?.findIndex((c) => file && c.paths.includes(file.path)) ?? -1;
  const chapter = chapters?.[at];
  if (!chapter) return null;
  const toRead = inChapter(chapter, files);
  if (toRead.length === 0) return null;
  const [claudeAt, missed] = [chapterAt(firstRead, at), whyMissed(firstRead, at)];
  const checks = checksOf(chapter.note).map((item) => ({ item, id: `${chapter.title}\n${item}` }));
  return (
    <section className="kd-pull-rail-chapter" aria-label="This chapter">
      <h4 className="kd-pull-rail-head">
        <Spark size={12} />
        Chapter {at + 1} of {chapters?.length}
        <span className="kd-pull-rail-size">{chapter.minutes > 0 ? `${chapter.minutes} min` : "skim"}</span>
      </h4>
      <p className="kd-pull-rail-title">{chapter.title}</p>
      {chapter.story && <p className="kd-pull-rail-text">{chapter.story}</p>}
      {claudeAt === "reading" && <p className="kd-pull-rail-text">Claude is reading this chapter.</p>}
      {claudeAt === "in line" && <p className="kd-pull-rail-text">Claude reads this chapter soon.</p>}
      {missed !== null && (
        <>
          <p className="kd-pull-rail-text">
            {missed.alone
              ? "Claude read this chapter, but couldn't hold it against the others: "
              : "Claude couldn't read this chapter: "}
            {missed.why.replace(/\.?$/, ".")}
          </p>
          {onReadAgain && canReadAgain(firstRead) && (
            <span>
              <ReadAgain kbd={chips("pull.reply")} onReadAgain={onReadAgain} />
            </span>
          )}
        </>
      )}
      {checks.length > 0 && (
        <ul className="kd-pull-rail-list" aria-label="What to check">
          {checks.map(({ item, id }) => (
            <li key={id}>
              <label className="kd-pull-rail-check">
                <input type="checkbox" checked={ticked.includes(id)} onChange={() => onTick(id)} />
                <span>{item}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="kd-pull-rail-text">
        {toRead.filter(isViewed).length} of {toRead.length} {toRead.length === 1 ? "file" : "files"} viewed
      </p>
      <span>
        <Button variant="secondary" onClick={() => onRead(reading === null ? at : null)}>
          {reading === null ? "Read this chapter" : "All files"}
        </Button>
      </span>
    </section>
  );
}
