import type { Chapter, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type ReactNode, useEffect, useState } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { useFileInView } from "../review/in-view.js";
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

/** The rail's state (board V-PR, plan RX11): whether ⌘\ hid it, and the file it follows, the one in view. */
export function useRail(files: FileDiff[], room: { narrow: boolean; cramped: boolean }) {
  // Until ⌘\ says which, it hides where the tree and the rail would leave the diffs too little room.
  const [picked, setPicked] = useState<boolean | null>(null);
  const hidden = picked ?? room.cramped;
  const inView = useFileInView(files);
  return {
    toggle: () => setPicked(!hidden),
    /** Whether there is room for it and ⌘\ didn't hide it. */
    shown: !hidden && !room.narrow,
    /** The file in view, whether the rail shows or not. */
    current: inView.file,
    /** The file it follows; none while it is hidden or the review is narrow. */
    file: hidden || room.narrow ? undefined : inView.file,
    whole: inView.whole,
    onRead: inView.onRead,
    onScroll: inView.onScroll,
    onFocus: inView.onFocus,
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
  /** Ask Claude's conversation in a review session (RS3), under what Claude read of the file. */
  ask: ReactNode;
};

/**
 * The context rail beside the diffs (board V-PR, plan RX11): what Claude's first read says about the file in view, its
 * chapter's checks to tick, where its names are used in the rest of the pull request, and its threads.
 */
export function ContextRail({ file, files, firstRead, threads, now, ticked, onTick, onGo, onThread, ask }: Props) {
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
      {ask}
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
