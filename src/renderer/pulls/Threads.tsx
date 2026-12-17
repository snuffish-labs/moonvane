import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { PullThread } from "../../devops-threads.js";
import type { FileDiff } from "../../diff.js";
import { Button } from "../../ui/components/Button.js";
import { DiffLine } from "../../ui/components/Diff.js";
import { ageOf } from "../window/sessions.js";
import type { PullDraft } from "./drafts.js";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

type Filter = "open" | "resolved" | "all";

/** Where a thread is: its file and line, its file, or the whole pull request. */
const placeOf = (path: string | null, line: number | null) =>
  path === null ? "The pull request" : line ? `${path.slice(path.lastIndexOf("/") + 1)}:${line}` : path;

/** The lines of the diff around the one a thread is on, as the pull request has them now. */
function linesAround(files: FileDiff[], t: PullThread) {
  const file = files.find((f) => f.path === t.path);
  if (!file || t.line === null) return [];
  const line = t.line;
  return file.hunks
    .flatMap((h) => h.lines)
    .filter((l) => {
      const at = t.removed ? l.old : l.new;
      return at !== undefined && Math.abs(at - line) <= 2;
    });
}

/**
 * The Threads tab of a pull request's review (board PRD-Threads, plan M3 TT1): every thread in one list, open and
 * resolved, and your drafts not yet posted, beside the picked thread with its lines and its comments. J and K move,
 * ↵ shows the thread in Files, R replies.
 */
export function ThreadsTab(props: {
  threads: PullThread[];
  /** Your drafts of new threads; replies show in their thread. */
  drafts: PullDraft[];
  files: FileDiff[];
  now: number;
  /** Your name as Azure DevOps writes it on comments, for Mine; null when the inbox doesn't say. */
  me: string | null;
  /** The thread as the review draws it: its comments, your draft replies and the reply box. */
  thread: (t: PullThread) => ReactNode;
  onReply: (t: PullThread) => void;
  /** Files, at this file. */
  onShow: (path: string) => void;
}) {
  const { threads, drafts, files, now, me, thread, onReply, onShow } = props;
  const [filter, setFilter] = useState<Filter>("all");
  const [mine, setMine] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const root = useRef<HTMLElement>(null);
  useEffect(() => root.current?.focus(), []);

  const yours = (t: PullThread) => me !== null && t.comments.some((c) => c.author === me);
  const fits = (t: PullThread) => (filter === "all" || (filter === "open") === isOpen(t)) && (!mine || yours(t));
  const shown = threads.filter(fits);
  const open = shown.filter(isOpen);
  const settled = shown.filter((t) => !isOpen(t));
  const order = [...open, ...settled];
  const current = order.find((t) => t.id === picked) ?? order[0];
  const newThreads = drafts.filter((d) => d.thread === undefined);

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as Element).closest("input, textarea") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const i = current ? order.indexOf(current) : -1;
    const move = { j: 1, k: -1 }[e.key.toLowerCase()];
    if (move !== undefined) setPicked(order[Math.min(order.length - 1, Math.max(0, i + move))]?.id ?? null);
    else if (e.key === "Enter" && current?.path && !(e.target as Element).closest("button")) onShow(current.path);
    else if (e.key.toLowerCase() === "r" && current) onReply(current);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const row = (t: PullThread) => {
    const first = t.comments[0];
    const last = t.comments.at(-1);
    return (
      <li key={t.id}>
        <button
          type="button"
          className="kd-threads-row"
          aria-current={t === current || undefined}
          onClick={() => setPicked(t.id)}
        >
          <span className="kd-threads-row-head">
            <span className="kd-threads-place">{placeOf(t.path, t.line)}</span>
            <span className="kd-pulls-tag" data-status={t.status}>
              {isOpen(t) ? "active" : "resolved"}
            </span>
          </span>
          {first && (
            <span className="kd-threads-said">
              <b>{first.author}</b> {first.text}
            </span>
          )}
          <span className="kd-threads-meta">
            {t.comments.length === 1 ? "1 comment" : `${t.comments.length} comments`}
            {last?.published && ` · ${ageOf(Math.max(0, now - Date.parse(last.published)))}`}
          </span>
        </button>
      </li>
    );
  };

  const group = (title: string, list: PullThread[]) =>
    list.length > 0 && (
      <section className="kd-threads-group" aria-label={title}>
        <h3 className="kd-pulls-caps">
          {title}
          <span>{list.length}</span>
        </h3>
        <ul>{list.map(row)}</ul>
      </section>
    );

  const count = (f: Filter) => threads.filter((t) => f === "all" || (f === "open") === isOpen(t)).length;
  const around = current ? linesAround(files, current) : [];
  return (
    <section ref={root} className="kd-threads" aria-label="Threads tab" tabIndex={-1} onKeyDown={onKeyDown}>
      <nav className="kd-threads-list" aria-label="Threads">
        <div className="kd-threads-filters">
          <fieldset className="kd-review-scopes">
            <legend className="kd-sr-only">Show</legend>
            {(["open", "resolved", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className="kd-review-scope"
                onClick={() => setFilter(f)}
              >
                {{ open: "Open", resolved: "Resolved", all: "All" }[f]} · {count(f)}
              </button>
            ))}
          </fieldset>
          {me !== null && (
            <button type="button" aria-pressed={mine} className="kd-review-scope" onClick={() => setMine(!mine)}>
              Mine
            </button>
          )}
        </div>
        {group("Open", open)}
        {group("Resolved", settled)}
        {newThreads.length > 0 && (
          <section className="kd-threads-group" aria-label="Your drafts">
            <h3 className="kd-pulls-caps">
              Your drafts<span>{newThreads.length}</span>
            </h3>
            <ul>
              {newThreads.map((d) => (
                <li key={`${d.path} ${d.line} ${d.text}`}>
                  <button type="button" className="kd-threads-row" onClick={() => onShow(d.path)}>
                    <span className="kd-threads-row-head">
                      <span className="kd-threads-place">{placeOf(d.path, d.line)}</span>
                      <span className="kd-pulls-tag" data-draft="">
                        draft
                      </span>
                    </span>
                    <span className="kd-threads-said">
                      <b>You</b> {d.text}
                    </span>
                    <span className="kd-threads-meta">not posted</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown.length === 0 && newThreads.length === 0 && <p className="kd-pulls-note">No threads here.</p>}
      </nav>
      {current && (
        <section className="kd-threads-open" aria-label={`Thread on ${placeOf(current.path, current.line)}`}>
          <header className="kd-threads-open-head">
            <span className="kd-threads-open-place">{current.path ?? "The pull request"}</span>
            {current.line !== null && <span className="kd-threads-meta">line {current.line}</span>}
            {current.path && (
              <Button variant="secondary" kbd="↵" onClick={() => current.path && onShow(current.path)}>
                Show in Files
              </Button>
            )}
          </header>
          {around.length > 0 && (
            <div className="kd-threads-lines">
              <p className="kd-threads-meta">As it is now</p>
              {around.map((l) => (
                <div
                  key={`${l.old} ${l.new}`}
                  data-here={(current.removed ? l.old : l.new) === current.line || undefined}
                >
                  <DiffLine kind={l.kind === "context" ? "ctx" : l.kind} oldNo={l.old} newNo={l.new}>
                    {l.text}
                  </DiffLine>
                </div>
              ))}
            </div>
          )}
          {thread(current)}
        </section>
      )}
    </section>
  );
}

/**
 * The review's tab, and Show in Files: switching to Files and bringing a file into view once the files are drawn.
 * `goTo` is how a file is brought into view.
 */
export function useTabs(goTo: (path: string) => void) {
  const [tab, setTab] = useState<"files" | "threads">("files");
  const [showing, setShowing] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "files" || showing === null) return;
    goTo(showing);
    setShowing(null);
  }, [tab, showing, goTo]);
  const show = (path: string) => {
    setTab("files");
    setShowing(path);
  };
  return { tab, setTab, show };
}
