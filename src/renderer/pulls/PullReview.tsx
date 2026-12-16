import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PullThread, ThreadStatus } from "../../devops-threads.js";
import type { FileDiff } from "../../diff.js";
import type { InboxPull } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Comment } from "../../ui/components/Comment.js";
import { FileRow } from "../../ui/components/Diff.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { FileDiffView, isChanged, isViewed, type Spot, STATUS, type Viewed } from "../review/ReviewView.js";
import { ageOf } from "../window/sessions.js";
import { inReadOrder } from "./read-order.js";

type Loading<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };
type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Pull request ids repeat across organizations and repositories, so viewed marks are kept by all three. */
const keyOf = (p: InboxPull) => `${p.organization}/${p.repositoryId}/${p.id}`;
// Kept while the page lives, so going back to the inbox and opening the pull request again keeps them.
const viewedByPull = new Map<string, Viewed>();
const NONE: Viewed = new Map();

/** A thread's state as Azure DevOps names it; the resolved ones are the quiet ones. */
const THREAD_STATUS: Record<ThreadStatus, string> = {
  active: "Active",
  pending: "Pending",
  fixed: "Resolved",
  wontFix: "Won't fix",
  closed: "Closed",
  byDesign: "By design",
  unknown: "Unknown",
};

const spotKey = (path: string, line: number, removed: boolean) => `${removed ? "-" : "+"}${line} ${path}`;

/**
 * Where a thread on each shown line goes: the spot of the line it shows under. An unchanged line is on both sides,
 * so a thread on either side of it shows under it; a folded (viewed) file shows no lines, so its threads go above.
 */
function shownSpots(files: FileDiff[], folded: (f: FileDiff) => boolean): Map<string, string> {
  const shown = new Map<string, string>();
  for (const f of files) if (!folded(f)) for (const h of f.hunks) for (const l of h.lines) addLine(shown, f.path, l);
  return shown;
}

function addLine(shown: Map<string, string>, path: string, l: FileDiff["hunks"][number]["lines"][number]) {
  const at = l.kind === "del" ? spotKey(path, l.old ?? 0, true) : spotKey(path, l.new ?? 0, false);
  shown.set(at, at);
  if (l.kind === "context" && l.old) shown.set(spotKey(path, l.old, true), at);
}

const threadSpot = (t: PullThread) => (t.path && t.line ? spotKey(t.path, t.line, t.removed) : null);

/** Where a thread not under a line is: the whole pull request, a file, or a line the diff doesn't show. */
function whereOf(t: PullThread): string | null {
  if (!t.path) return null;
  return t.line ? `${t.path}, line ${t.line}` : t.path;
}

function Thread({ thread, now, where }: { thread: PullThread; now: number; where?: string | null }) {
  return (
    <section className="kd-review-thread" aria-label={`Thread ${thread.id}`}>
      <p className="kd-review-thread-head">
        <span className="kd-pulls-tag" data-status={thread.status}>
          {THREAD_STATUS[thread.status]}
        </span>
        {where && <span className="kd-review-thread-where">{where}</span>}
      </p>
      {thread.comments.map((c) => (
        <Comment
          key={c.id}
          author={c.author}
          when={c.published ? ageOf(Math.max(0, now - Date.parse(c.published))) : "—"}
        >
          <p className="kd-review-comment">{c.text}</p>
        </Comment>
      ))}
    </section>
  );
}

/**
 * Reads `load` again whenever `key` changes, dropping an answer that comes after a newer ask. What it read last stays
 * shown while it reads again, so a refresh doesn't blank the view.
 */
function useLoad<T>(load: () => Promise<T>, key: string): Loading<T> {
  const [loaded, setLoaded] = useState<Loading<T>>({ state: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names everything `load` reads.
  useEffect(() => {
    let current = true;
    load().then(
      (value) => current && setLoaded({ state: "ready", value }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return loaded;
}

/**
 * A teammate's pull request in the review view (plan M3 R4b): its latest iteration's files and diff, read-only. You
 * can mark files viewed and read the lines around a change; comments and a vote stay in Azure DevOps for now.
 */
export function PullReview({
  pull,
  now,
  syncedAt,
  diff,
  lines,
  threads,
  onBack,
}: {
  pull: InboxPull;
  now: number;
  /** When the inbox last synced, ISO: each sync reads the threads again. */
  syncedAt: string;
  /** The bridge's `kladler.pulls.diff`. */
  diff: (pull: Ref) => Promise<FileDiff[]>;
  /** The bridge's `kladler.pulls.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (blob: string) => Promise<string[]>;
  /** The bridge's `kladler.pulls.threads`: teammates' comment threads. */
  threads: (pull: Ref) => Promise<PullThread[]>;
  /** Back to the inbox. */
  onBack: () => void;
}) {
  const key = keyOf(pull);
  const { organization, repositoryId, id, head } = pull;
  const [split, setSplit] = useState(false);
  const [viewed, setViewedNow] = useState<Viewed>(() => viewedByPull.get(key) ?? NONE);

  // Read again only when the branch moves, not on every sync that hands over a new copy of the same pull request.
  const loaded = useLoad(() => diff({ organization, repositoryId, id }), `${key}@${head}`);
  // Teammates write between pushes too, so the threads are read again on every sync.
  const talk = useLoad(() => threads({ organization, repositoryId, id }), `${key}@${head} ${syncedAt}`);

  const files = loaded.state === "ready" ? inReadOrder(loaded.value, pull.firstRead) : [];
  const shown = shownSpots(files, (f) => isViewed(viewed, f));
  const underOf = (t: PullThread) => {
    const at = threadSpot(t);
    return at === null ? undefined : shown.get(at);
  };
  // Until the diff is read, nobody knows which threads go under a line: none shows, rather than all above then moving.
  const all = talk.state === "ready" && loaded.state !== "loading" ? talk.value : [];
  const above = all.filter((t) => underOf(t) === undefined);
  const notesAt = (spot: Spot) =>
    all
      .filter((t) => underOf(t) === spotKey(spot.path, spot.line, spot.removed))
      .map((t) => <Thread key={t.id} thread={t} now={now} />);
  const toggle = (f: FileDiff) => {
    const next = new Map(viewed);
    if (isViewed(viewed, f)) next.delete(f.path);
    else next.set(f.path, f.blob);
    viewedByPull.set(key, next);
    setViewedNow(next);
  };

  // V: as in a session's review, the file the focus is in, else the first one not viewed yet. Escape: the inbox.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onBack();
      return;
    }
    if (e.key.toLowerCase() !== "v") return;
    e.preventDefault();
    const path = (e.target as Element).closest(".kd-review-file")?.getAttribute("aria-label");
    const file = files.find((f) => f.path === path) ?? files.find((f) => !isViewed(viewed, f));
    if (file) toggle(file);
  };

  // Review changes unmounts the button that had focus: take it here, so Esc and V work at once.
  const root = useRef<HTMLElement>(null);
  useEffect(() => root.current?.focus(), []);

  const seen = files.filter((f) => isViewed(viewed, f)).length;
  return (
    <section ref={root} className="kd-review" aria-label={`Review !${pull.id}`} tabIndex={-1} onKeyDown={onKeyDown}>
      <header className="kd-review-bar">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          Pull requests
        </Button>
        <span className="kd-review-pull">
          !{pull.id} {pull.title}
        </span>
        <fieldset className="kd-review-scopes">
          <legend className="kd-sr-only">Layout</legend>
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={split === on}
              className="kd-review-scope"
              onClick={() => setSplit(on)}
            >
              {on ? "Split" : "Unified"}
            </button>
          ))}
        </fieldset>
        {files.length > 0 && (
          <span className="kd-review-count">
            {seen} of {files.length} viewed <Kbd keys="V" />
          </span>
        )}
        <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps ↗
        </a>
      </header>
      {talk.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the comments: {talk.message}
        </p>
      )}
      {above.length > 0 && (
        <section className="kd-review-conversation" aria-label="Conversation">
          {above.map((t) => (
            <Thread key={t.id} thread={t} now={now} where={whereOf(t)} />
          ))}
        </section>
      )}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from Azure DevOps…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <p className="kd-review-note">This pull request changes no files.</p>
      )}
      {files.length > 0 && (
        <div className="kd-review-body">
          <nav className="kd-review-files" aria-label="Changed files">
            {files.map((f) => (
              <FileRow
                key={f.path}
                status={STATUS[f.status]}
                name={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                adds={f.added}
                dels={f.removed}
                viewed={isViewed(viewed, f)}
                changed={isChanged(viewed, f)}
                onToggleViewed={() => toggle(f)}
              />
            ))}
          </nav>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys. */}
          <section className="kd-review-diffs" aria-label="Diffs" tabIndex={0}>
            {files.map((f) => (
              <FileDiffView
                key={f.path}
                file={f}
                folded={isViewed(viewed, f)}
                lines={() => lines(f.blob ?? "")}
                notesAt={notesAt}
                split={split}
              />
            ))}
          </section>
        </div>
      )}
    </section>
  );
}
