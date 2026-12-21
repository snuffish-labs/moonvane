import type { Chapter, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type UIEvent, useEffect, useState } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { ageOf } from "../window/sessions.js";
import { readChecks, writeChecks } from "./drafts.js";
import { usedIn } from "./used-in.js";

/** A chapter's note as items to tick: one per line or sentence, a leading "- " dropped. */
const checksOf = (note: string) =>
  note
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*•]\s+/, "").trim())
    .filter((s) => s.length > 0);

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// Below this the sidebar, the tree and the rail leave the diffs too little room, so the rail starts hidden; ⌘\ still
// shows it.
const CRAMPED = "(max-width: 1279px)";

/** Whether `inner`'s box shows any part inside `outer`'s. */
const overlaps = (inner: DOMRect, outer: DOMRect) => inner.top < outer.bottom && inner.bottom > outer.top;

/**
 * The rail's state (board V-PR, plan RX11): whether ⌘\ hid it, and the file it follows: the one the focus went to (a
 * pick in the tree, V's target) while any of it shows, else the last whose top has passed a third of the way down the
 * diffs as they scroll, else the first of `files`.
 */
export function useRail(files: FileDiff[], narrow: boolean) {
  const [hidden, setHidden] = useState(() => window.matchMedia(CRAMPED).matches);
  const [inView, setInView] = useState<string | null>(null);
  const current = files.find((f) => f.path === inView) ?? files[0];
  return {
    toggle: () => setHidden(!hidden),
    /** The file in view, whether the rail shows or not. */
    current,
    /** The file it follows; none while it is hidden or the window is narrow. */
    file: hidden || narrow ? undefined : current,
    onScroll: (e: UIEvent<HTMLElement>) => {
      const region = e.currentTarget.getBoundingClientRect();
      // A short file picked near the end can't scroll up to the line, so the one before it would take its place.
      const focused = document.activeElement?.closest<HTMLElement>(".kd-review-file");
      if (focused && e.currentTarget.contains(focused) && overlaps(focused.getBoundingClientRect(), region)) return;
      const line = region.top + region.height / 3;
      const passed = [...e.currentTarget.querySelectorAll<HTMLElement>(".kd-review-file")].filter(
        (f) => f.getBoundingClientRect().top <= line,
      );
      setInView(passed.at(-1)?.getAttribute("aria-label") ?? null);
    },
    onFocus: (e: { target: EventTarget }) => {
      const file = e.target instanceof Element ? e.target.closest(".kd-review-file") : null;
      if (file) setInView(file.getAttribute("aria-label"));
    },
  };
}

/** The checks ticked on a pull request, kept with its drafts; a failure to keep them shows where the drafts' does. */
export function useChecks(key: string, onError: (message: string) => void) {
  const [ticked, setTicked] = useState<string[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only for another pull request.
  useEffect(() => {
    try {
      setTicked(readChecks(key));
    } catch (err) {
      onError(`Couldn't read your ticked checks: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [key]);
  return {
    ticked,
    toggle: (check: string) => {
      const next = ticked.includes(check) ? ticked.filter((c) => c !== check) : [...ticked, check];
      setTicked(next);
      try {
        writeChecks(key, next);
      } catch (err) {
        onError(`Couldn't keep your ticked checks: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}

type Props = {
  /** The file in view; none draws no rail. */
  file: FileDiff | undefined;
  files: FileDiff[];
  firstRead: InboxPull["firstRead"];
  threads: PullThread[];
  now: number;
  ticked: string[];
  onTick: (check: string) => void;
  /** A use's `file:line`: go there in the diffs. */
  onGo: (path: string, line: number) => void;
  /** A thread's card: show the thread under its line. */
  onThread: (id: number) => void;
};

/**
 * The context rail beside the diffs (board V-PR, plan RX11): what Claude's first read says about the file in view, its
 * chapter's checks to tick, where its names are used in the rest of the pull request, and its threads.
 */
export function ContextRail({ file, files, firstRead, threads, now, ticked, onTick, onGo, onThread }: Props) {
  if (!file) return null;
  const read = firstRead?.state === "read" ? firstRead.read : null;
  const chapter: Chapter | undefined = read?.chapters?.find((c) => c.paths.includes(file.path));
  const why = read?.order.find((o) => o.path === file.path)?.why || chapter?.story;
  const checks = chapter ? checksOf(chapter.note).map((item) => ({ item, id: `${chapter.title}\n${item}` })) : [];
  const uses = usedIn(file, files);
  const onFile = threads.filter((t) => t.path === file.path && t.comments.length > 0);
  return (
    <aside className="kd-pull-rail" aria-label="Context">
      <p className="kd-pull-rail-file">{nameOf(file.path)}</p>
      {why && (
        <section aria-label="This file">
          <h4 className="kd-pull-rail-head">
            <Spark size={12} />
            This file · Claude's read
          </h4>
          <p className="kd-pull-rail-text">{why}</p>
        </section>
      )}
      {checks.length > 0 && (
        <section aria-label="What to check">
          <h4 className="kd-pull-rail-head">What to check</h4>
          <ul className="kd-pull-rail-list">
            {checks.map(({ item, id }) => (
              <li key={id}>
                <label className="kd-pull-rail-check">
                  <input type="checkbox" checked={ticked.includes(id)} onChange={() => onTick(id)} />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      {uses.length > 0 && (
        <section aria-label="Used in this PR">
          <h4 className="kd-pull-rail-head">Used in this PR</h4>
          <ul className="kd-pull-rail-list">
            {uses.map((u) => (
              <li key={`${u.path}:${u.line}`}>
                <button
                  type="button"
                  className="kd-pull-rail-use"
                  title={`${u.name} in ${u.path}, line ${u.line}`}
                  onClick={() => onGo(u.path, u.line)}
                >
                  <span className="kd-pull-rail-use-name">{nameOf(u.path)}</span>
                  <span className="kd-pull-rail-use-line">:{u.line}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {onFile.length > 0 && (
        <section aria-label="Threads on this file">
          <h4 className="kd-pull-rail-head">Threads on this file · {onFile.length}</h4>
          {onFile.map((t) => {
            const [first] = t.comments;
            return (
              <button key={t.id} type="button" className="kd-pull-rail-thread" onClick={() => onThread(t.id)}>
                <span className="kd-pull-rail-who">
                  <b>{first?.author}</b>
                  {first?.published && <span>{ageOf(Math.max(0, now - Date.parse(first.published)))}</span>}
                </span>
                <span className="kd-pull-rail-said">{first?.text}</span>
              </button>
            );
          })}
        </section>
      )}
      {!why && checks.length === 0 && uses.length === 0 && onFile.length === 0 && (
        <p className="kd-pull-rail-text" data-quiet="">
          Nothing more on this file.
        </p>
      )}
    </aside>
  );
}
