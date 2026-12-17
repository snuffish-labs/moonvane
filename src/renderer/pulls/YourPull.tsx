import type { Reviewer } from "@kladler/azure-devops/protocol";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PullThread } from "../../devops-threads.js";
import type { InboxPull } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";

type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;
type Loading = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; threads: PullThread[] };

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

/** Where a thread is: its file and line, its file, or the whole pull request. */
const placeOf = (t: PullThread) =>
  t.path === null ? "The pull request" : t.line ? `${t.path.slice(t.path.lastIndexOf("/") + 1)}:${t.line}` : t.path;

/** "AL" for Anna Lind: the first letters of the first two words. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** A reviewer's vote in words, and its tone. */
const VOTE: Record<Reviewer["vote"], { text: string; tone?: "success" | "waiting" | "error" }> = {
  10: { text: "approved", tone: "success" },
  5: { text: "approved with suggestions", tone: "success" },
  0: { text: "no vote yet" },
  [-5]: { text: "wait for author", tone: "waiting" },
  [-10]: { text: "rejected", tone: "error" },
};

/** A thread's fix session (YP3): starting, running under a session id, or why it couldn't start. */
type Fix = { state: "starting" } | { state: "started"; session: string } | { state: "failed"; error: string };
// Kept while the page lives, by pull request and thread, so going back to the inbox and opening the PR again keeps them.
const fixesByThread = new Map<string, Fix>();
const fixKey = (pull: InboxPull, t: PullThread) => `${pull.organization}/${pull.repositoryId}/${pull.id}/${t.id}`;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The author view of your own pull request (board F-Author, plan M6): the reviewers' threads to work through as cards,
 * beside the reviewers and their votes. N and J go to the next card, K to the one before, ↵ fixes the picked one in a
 * session on the PR's branch (YP3), Esc goes back to the inbox. Nothing here writes to Azure DevOps.
 */
export function YourPull(props: {
  pull: InboxPull;
  threads: (pull: Ref) => Promise<PullThread[]>;
  /** Starts a fix session on the PR's branch with the thread as its first message; resolves with the session's id. */
  onFix: (thread: PullThread) => Promise<string>;
  onOpenSession: (id: string) => void;
  onBack: () => void;
}) {
  const { pull, threads, onFix, onOpenSession, onBack } = props;
  const [loaded, setLoaded] = useState<Loading>({ state: "loading" });
  const [picked, setPicked] = useState<number | null>(null);
  const [, setFixes] = useState(0);
  const root = useRef<HTMLElement>(null);
  const { organization, repositoryId, id, head } = pull;

  // Read again when the author pushes: the threads move with the lines they are on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` is why it reads again.
  useEffect(() => {
    let current = true;
    threads({ organization, repositoryId, id }).then(
      (list) => current && setLoaded({ state: "ready", threads: list }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [threads, organization, repositoryId, id, head]);
  useEffect(() => root.current?.focus(), []);

  // A thread you started yourself is a note to the reviewers, not something they asked of you.
  const asked =
    loaded.state === "ready" ? loaded.threads.filter((t) => t.comments[0]?.author !== pull.author.name) : [];
  const open = asked.filter(isOpen);
  const current = open.find((t) => t.id === picked) ?? open[0];

  const fixOf = (t: PullThread) => fixesByThread.get(fixKey(pull, t)) ?? null;
  const setFix = (t: PullThread, fix: Fix) => {
    fixesByThread.set(fixKey(pull, t), fix);
    setFixes((n) => n + 1);
  };
  const fix = (t: PullThread) => {
    if (fixOf(t)?.state === "starting") return;
    setFix(t, { state: "starting" });
    onFix(t).then(
      (session) => setFix(t, { state: "started", session }),
      (err: unknown) => setFix(t, { state: "failed", error: errorText(err) }),
    );
  };

  const move = (by: number) => {
    const i = current ? open.indexOf(current) : -1;
    const next = open[Math.min(open.length - 1, Math.max(0, i + by))];
    if (next) {
      setPicked(next.id);
      document.getElementById(`kd-yours-thread-${next.id}`)?.scrollIntoView({ block: "nearest" });
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as Element).closest("input, textarea") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (e.key === "Escape") onBack();
    else if (key === "n" || key === "j") move(1);
    else if (key === "k") move(-1);
    else if (e.key === "Enter" && current && !(e.target as Element).closest("a, button")) fix(current);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <section
      ref={root}
      className="kd-review kd-yours"
      aria-label={`Your PR !${pull.id}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="kd-review-bar kd-pull-head">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          Pull requests
        </Button>
        <span className="kd-pull-id">!{pull.id}</span>
        <h2 className="kd-pull-title">{pull.title}</h2>
        <span className="kd-pull-author">
          <span className="kd-pulls-avatar" aria-hidden="true">
            {initials(pull.author.name)}
          </span>
          You · {pull.target} ← {pull.source}
        </span>
        <a
          className="kd-button kd-yours-devops"
          data-variant="secondary"
          href={pull.url}
          target="_blank"
          rel="noreferrer"
        >
          Open in DevOps ↗
        </a>
      </header>
      <div className="kd-pull-tabs" role="tablist" aria-label="Your PR">
        <button type="button" role="tab" aria-selected>
          Comments · {open.length}
        </button>
      </div>
      <div className="kd-yours-body">
        <div className="kd-yours-main">
          {loaded.state === "loading" && <p className="kd-pulls-note">Reading the reviewers' threads…</p>}
          {loaded.state === "error" && (
            <p className="kd-pulls-note" role="alert">
              Couldn't read the threads from Azure DevOps: {loaded.message}
            </p>
          )}
          {loaded.state === "ready" && (
            <>
              <div className="kd-yours-title">
                <h3>{workLine(open.length)}</h3>
                <span className="kd-pulls-tag">
                  {asked.length - open.length} of {asked.length} resolved
                </span>
                {open.length > 1 && (
                  <Button variant="secondary" kbd="N" onClick={() => move(1)}>
                    Next comment
                  </Button>
                )}
              </div>
              {open.length > 0 && (
                <p className="kd-yours-lede">
                  Oldest first. Fixes run in a session on {pull.source}; nothing is pushed or posted until you say so.
                </p>
              )}
              <ul className="kd-yours-list">
                {open.map((t) => (
                  <Card
                    key={t.id}
                    thread={t}
                    picked={t === current}
                    fix={fixOf(t)}
                    onPick={() => setPicked(t.id)}
                    onFix={() => fix(t)}
                    onOpenSession={onOpenSession}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
        <aside className="kd-yours-side" aria-label="Reviewers">
          <h3 className="kd-pulls-caps">Reviewers</h3>
          {pull.reviewers.length === 0 && <p className="kd-yours-none">No one is asked to review yet.</p>}
          <ul className="kd-yours-reviewers">
            {pull.reviewers.map((r) => (
              <li key={r.id} className="kd-yours-reviewer">
                <span className="kd-pulls-avatar" aria-hidden="true">
                  {initials(r.name)}
                </span>
                <b>{r.name}</b>
                <span className="kd-yours-vote" data-tone={VOTE[r.vote].tone}>
                  {VOTE[r.vote].text}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}

function workLine(n: number): string {
  if (n === 0) return "Nothing to work through";
  return n === 1 ? "1 comment to work through" : `${n} comments to work through`;
}

/**
 * One reviewer's thread: who started it, where, what they said, and how many replies followed; beside it, Fix in a
 * session and how that fix is going.
 */
function Card(props: {
  thread: PullThread;
  picked: boolean;
  fix: Fix | null;
  onPick: () => void;
  onFix: () => void;
  onOpenSession: (id: string) => void;
}) {
  const { thread, picked, fix, onPick, onFix, onOpenSession } = props;
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;
  if (!first) return null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: J, K and N pick a card from the keyboard.
    <li
      id={`kd-yours-thread-${thread.id}`}
      className="kd-yours-card"
      aria-current={picked || undefined}
      aria-label={`${first.author} on ${placeOf(thread)}`}
      onClick={onPick}
    >
      <span className="kd-pulls-avatar" aria-hidden="true">
        {initials(first.author)}
      </span>
      <div className="kd-yours-said">
        <p className="kd-yours-who">
          <b>{first.author}</b>
          <span className="kd-yours-place">{placeOf(thread)}</span>
        </p>
        <p className="kd-yours-text">{first.text}</p>
        {replies > 0 && <p className="kd-yours-replies">{replies === 1 ? "1 reply" : `${replies} replies`}</p>}
      </div>
      <div className="kd-yours-act">
        {fix?.state === "started" ? (
          <Button variant="secondary" onClick={() => onOpenSession(fix.session)}>
            Open the fix session
          </Button>
        ) : (
          <Button
            variant={picked ? "primary" : "secondary"}
            {...(picked ? { kbd: "↵" } : {})}
            disabled={fix?.state === "starting"}
            onClick={onFix}
          >
            Fix in a session
          </Button>
        )}
        {fix?.state === "starting" && <span className="kd-yours-note">Checking out the branch…</span>}
        {fix?.state === "started" && <span className="kd-yours-note">fixing in a session</span>}
        {fix?.state === "failed" && (
          <span className="kd-yours-note" role="alert">
            Couldn't start the fix: {fix.error}
          </span>
        )}
      </div>
    </li>
  );
}
