// What stands around the one change zen mode shows (plan ZM1; boards ZM-first and ZM-change): the bars that say how far
// you are, the story of a chapter where it starts, and the way on.

import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { firstLine, runsOf, type Stop } from "./zen-stops.js";

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// Past this many the bars stand edge to edge, so that they all fit in the window.
const MANY = 60;

// The names of this many files fit under their bars; with more only the file you are in is named.
const NAMES = 8;

/** One part of the way: its bars, and the name under them. */
type Run = { key: string; name: string | false; count: number };

/** A bar for each step of the way, in runs with a name under them, and which one you are `at`. */
export function ZenBars(props: { label: string; runs: readonly Run[]; at: number; isTight?: boolean }) {
  const { label, runs, at } = props;
  const isMany = runs.reduce((sum, r) => sum + r.count, 0) > MANY;
  const isTight = props.isTight ?? (isMany || runs.length > NAMES);
  let from = 0;
  const placed = runs.map((run) => {
    const its = { ...run, from };
    from += run.count;
    return its;
  });
  const isIn = (r: (typeof placed)[number]) => at >= r.from && at < r.from + r.count;
  return (
    <div
      className="kd-zen-map"
      role="img"
      aria-label={label}
      data-many={isMany || undefined}
      data-tight={isTight || undefined}
    >
      <div className="kd-zen-parts">
        {placed.map((r) => (
          <span key={r.key} className="kd-zen-part" data-on={isIn(r) || undefined}>
            <span className="kd-zen-bars">
              {Array.from({ length: r.count }, (_, i) => {
                const step = r.from + i;
                return <span key={step} data-state={step === at ? "on" : step < at ? "done" : undefined} />;
              })}
            </span>
            {!isTight && r.name && <span className="kd-zen-part-name">{r.name}</span>}
          </span>
        ))}
      </div>
      {isTight && <span className="kd-zen-part-name">{placed.find(isIn)?.name}</span>}
    </div>
  );
}

/**
 * A bar for each change, in runs with a name under them: one chapter's, or in a review without chapters (`byFile`) one
 * file's.
 */
export function ZenMap(props: { stops: Stop[]; index: number; chapters: Chapter[] | null; byFile?: boolean }) {
  const { stops, index: at, chapters, byFile = false } = props;
  if (at === -1) return null;
  const nameOf = ({ chapter, path }: Stop) =>
    byFile ? nameIn(path) : chapter !== null && `${chapter + 1} · ${chapters?.[chapter]?.title}`;
  return (
    <ZenBars
      label={at === stops.length ? `All ${at} changes` : `Change ${at + 1} of ${stops.length}`}
      at={at}
      runs={runsOf(stops, byFile ? "path" : "chapter").map(({ first, from, count }) => ({
        ...{ key: String(from), name: nameOf(first), count },
      }))}
      // A chapter's name shows however many there are.
      {...(!byFile && { isTight: false })}
    />
  );
}

/** The chapter that starts at the change shown. */
export function ZenChapter({ chapters, at }: { chapters: Chapter[]; at: number }) {
  const chapter = chapters[at];
  if (!chapter) return null;
  return (
    <header className="kd-zen-chapter">
      <p className="kd-pull-rail-head">
        <Spark size={12} />
        Chapter {at + 1} of {chapters.length} · {chapter.minutes > 0 ? `${chapter.minutes} min` : "skim"}
      </p>
      <h2>{chapter.title}</h2>
      {chapter.story && <p className="kd-zen-story">{chapter.story}</p>}
    </header>
  );
}

/** Where the next change is: "Same file, line 52", or the name of its file. */
function nextWords(from: Stop, to: Stop, files: readonly FileDiff[]): string {
  const { line } = firstLine(files.find((f) => f.path === to.path)?.hunks[to.hunk]);
  const name = from.path === to.path ? "Same file" : nameIn(to.path);
  return line === null ? name : `${name}, line ${line}`;
}

/** The way on, and where it goes: J from anywhere in the review. `children` is what else the change can be given. */
export function ZenNext(props: {
  stops: Stop[];
  index: number;
  files: readonly FileDiff[];
  onNext: () => void;
  children?: ReactNode;
}) {
  const { stops, index, files, onNext, children } = props;
  const [from, to] = [stops[index], stops[index + 1]];
  if (!from) return null;
  return (
    <p className="kd-zen-next">
      <Button variant="primary" kbd="J" onClick={onNext}>
        {to ? "Next change" : "Finish reading"}
      </Button>
      <span>{to ? nextWords(from, to, files) : "What you did, and what still waits"}</span>
      {children}
    </p>
  );
}
