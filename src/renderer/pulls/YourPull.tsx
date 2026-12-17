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

/** The thread's page in Azure DevOps: the pull request with that discussion open. */
const threadUrl = (pull: InboxPull, t: PullThread) => `${pull.url}?_a=overview&discussionId=${t.id}`;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The author view of your own pull request (board F-Author, plan M6 YP1): the reviewers' threads to work through as
 * cards, beside the reviewers and their votes. N and J go to the next card, K to the one before, ↵ opens the picked one
 * in Azure DevOps, Esc goes back to the inbox. It only reads: nothing here writes to Azure DevOps.
 */
export function YourPull(props: {
  pull: InboxPull;
  threads: (pull: Ref) => Promise<PullThread[]>;
  onBack: () => void;
}) {
  const { pull, threads, onBack } = props;
  const [loaded, setLoaded] = useState<Loading>({ state: "loading" });
  const [picked, setPicked] = useState<number | null>(null);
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
    else if (e.key === "Enter" && current && !(e.target as Element).closest("a, button"))
      window.open(threadUrl(pull, current), "_blank", "noreferrer");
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
                  Each open thread a reviewer started, oldest first. ↵ opens the picked one in Azure DevOps.
                </p>
              )}
              <ul className="kd-yours-list">
                {open.map((t) => (
                  <Card key={t.id} pull={pull} thread={t} picked={t === current} onPick={() => setPicked(t.id)} />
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

/** One reviewer's thread: who started it, where, what they said, and how many replies followed. */
function Card(props: { pull: InboxPull; thread: PullThread; picked: boolean; onPick: () => void }) {
  const { pull, thread, picked, onPick } = props;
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
      <a className="kd-button" data-variant="secondary" href={threadUrl(pull, thread)} target="_blank" rel="noreferrer">
        Open in DevOps ↗
      </a>
    </li>
  );
}
