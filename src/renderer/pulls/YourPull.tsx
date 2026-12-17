import type { Reviewer } from "@kladler/azure-devops/protocol";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PostReply } from "../../devops-post.js";
import type { PullThread } from "../../devops-threads.js";
import type { InboxPull } from "../../ipc.js";
import type { FixState } from "../../pull-clones.js";
import { Button } from "../../ui/components/Button.js";
import { modKey } from "../keys.js";
import { ReReviewSheet } from "./ReReviewSheet.js";
import { reReviewDraft } from "./re-review.js";

const mac = navigator.userAgent.includes("Macintosh");
/** ⇧⌘R (Ctrl⇧R off the Mac) asks for re-review, wherever the focus is in the view. */
/** A key typed in a text field, or held with a modifier: not one of the view's single keys. */
const typingOrChord = (e: KeyboardEvent) =>
  (e.target as Element).closest("input, textarea") !== null || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey;
const isReReviewKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === "r" && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.altKey;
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

/**
 * What the author view does beyond reading: each is sent only when you press for it, and none writes to Azure DevOps
 * on its own (plan M6).
 */
export type YoursActions = {
  /** Starts a fix session on the PR's branch with the thread as its first message (YP3); resolves with its id. */
  fix: (pull: InboxPull, thread: PullThread) => Promise<string>;
  /** Posts your reply in the thread (YP2), resolving it if asked; rejects with what went out. */
  reply: (pull: Ref, reply: PostReply) => Promise<void>;
  /** The fix branch's commits to push and how many it lacks (YP4); null before a fix starts. */
  fixState: (pull: Ref) => Promise<FixState | null>;
  push: (pull: Ref) => Promise<void>;
  bringIn: (pull: Ref) => Promise<void>;
  /** Ask for re-review (YP7): a note to every reviewer, posted only from its sheet. */
  askReReview: (pull: Ref, text: string) => Promise<void>;
  onOpenSession: (id: string) => void;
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
  actions: YoursActions;
  onBack: () => void;
}) {
  const { pull, threads, actions, onBack } = props;
  const { onOpenSession } = actions;
  const [loaded, setLoaded] = useState<Loading>({ state: "loading" });
  const [picked, setPicked] = useState<number | null>(null);
  const [, setFixes] = useState(0);
  // The thread whose reply box is open, and whether it pushes back; one at a time.
  const [writing, setWriting] = useState<{ thread: number; pushBack: boolean } | null>(null);
  // Bumped after a reply goes out, so the threads are read again with it.
  const [replied, setReplied] = useState(0);
  const [asking, setAsking] = useState(false);
  const root = useRef<HTMLElement>(null);
  const { organization, repositoryId, id, head } = pull;

  // Read again when the author pushes: the threads move with the lines they are on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` and `replied` are why it reads again.
  useEffect(() => {
    let current = true;
    threads({ organization, repositoryId, id }).then(
      (list) => current && setLoaded({ state: "ready", threads: list }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [threads, organization, repositoryId, id, head, replied]);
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
    actions.fix(pull, t).then(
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
    if (isReReviewKey(e)) {
      e.preventDefault();
      if (loaded.state === "ready") setAsking(true);
      return;
    }
    if (typingOrChord(e)) return;
    const onButton = (e.target as Element).closest("a, button") !== null;
    const keys: Record<string, (() => void) | undefined> = {
      Escape: onBack,
      n: () => move(1),
      j: () => move(1),
      k: () => move(-1),
      r: current && (() => setWriting({ thread: current.id, pushBack: false })),
      // ↵ on a focused button presses that button instead.
      Enter: current && !onButton ? () => fix(current) : undefined,
    };
    const act = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!act) return;
    act();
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
                    writing={writing?.thread === t.id ? writing : null}
                    onWrite={(pushBack) => setWriting(pushBack === null ? null : { thread: t.id, pushBack })}
                    onReply={async (text, resolve) => {
                      await actions.reply(pull, { thread: t.id, text, resolve });
                      setWriting(null);
                      setReplied((n) => n + 1);
                    }}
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
          <h3 className="kd-pulls-caps">When you are done</h3>
          <p className="kd-yours-done">
            Push the fixes, reply to the rest, then ask the reviewers for a new look. Nothing goes to Azure DevOps
            before you press.
          </p>
          <PushFixes pull={pull} actions={actions} />
          <Button
            variant="secondary"
            kbd={modKey(mac, "R", true)}
            disabled={loaded.state !== "ready"}
            onClick={() => setAsking(true)}
          >
            Ask for re-review
          </Button>
        </aside>
      </div>
      {asking && loaded.state === "ready" && (
        <ReReviewSheet
          pull={pull}
          reviewers={pull.reviewers.map((r) => r.name)}
          draft={reReviewDraft(pull.author.name, loaded.threads)}
          post={(text) => actions.askReReview(pull, text)}
          onClose={() => setAsking(false)}
        />
      )}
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
  /** The reply box, when open on this card. */
  writing: { pushBack: boolean } | null;
  /** Opens the reply box (pushing back or not), or closes it with null. */
  onWrite: (pushBack: boolean | null) => void;
  onReply: (text: string, resolve: boolean) => Promise<void>;
}) {
  const { thread, picked, fix, onPick, onFix, onOpenSession, writing, onWrite, onReply } = props;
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
        {writing ? (
          <ReplyBox thread={thread.id} pushBack={writing.pushBack} onCancel={() => onWrite(null)} onReply={onReply} />
        ) : (
          <span className="kd-yours-answer">
            <Button variant="quiet" {...(picked ? { kbd: "R" } : {})} onClick={() => onWrite(false)}>
              Reply
            </Button>
            <Button variant="quiet" onClick={() => onWrite(true)}>
              Push back
            </Button>
          </span>
        )}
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

/**
 * Writing a reply in a reviewer's thread: ⌘↵ posts it (Reply, or Push back, which leaves the thread active); Reply and
 * resolve also marks it resolved. Nothing is sent before one of those is pressed; a failure keeps the text.
 */
function ReplyBox(props: {
  thread: number;
  pushBack: boolean;
  onCancel: () => void;
  onReply: (text: string, resolve: boolean) => Promise<void>;
}) {
  const { thread, pushBack, onCancel, onReply } = props;
  const [text, setText] = useState("");
  const [state, setState] = useState<{ state: "writing" } | { state: "posting" } | { state: "failed"; error: string }>({
    state: "writing",
  });
  const posting = state.state === "posting";
  const send = (resolve: boolean) => {
    if (!text.trim() || posting) return;
    setState({ state: "posting" });
    onReply(text, resolve).catch((err: unknown) => setState({ state: "failed", error: errorText(err) }));
  };
  return (
    <div className="kd-comment kd-review-box">
      <textarea
        className="kd-review-input"
        aria-label={`${pushBack ? "Push back" : "Reply"} in thread ${thread}`}
        // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to write in it.
        autoFocus
        value={text}
        disabled={posting}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The view's own keys (Esc back, N, R, ↵ Fix) must not fire while a reply is being written.
          e.stopPropagation();
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            send(false);
          }
        }}
      />
      {state.state === "failed" && (
        <p className="kd-yours-note" role="alert">
          {state.error}
        </p>
      )}
      <span className="kd-review-box-actions">
        <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onCancel}>
          Cancel
        </Button>
        {!pushBack && (
          <Button variant="secondary" disabled={!text.trim() || posting} onClick={() => send(true)}>
            Reply and resolve
          </Button>
        )}
        <Button variant="primary" kbd="⌘↵" disabled={!text.trim() || posting} onClick={() => send(false)}>
          {posting ? "Posting…" : pushBack ? "Push back" : "Reply"}
        </Button>
      </span>
    </div>
  );
}

type Pushing = { state: "reading" } | { state: "ready"; fix: FixState | null } | { state: "working" };

/**
 * The fix branch against Azure DevOps (YP4): the commits the fix sessions made, and Push, which sends them only when
 * pressed and never forced. When the PR's branch moved since, Push waits and Bring them in merges the new commits.
 */
function PushFixes(props: { pull: InboxPull; actions: YoursActions }) {
  const { pull, actions } = props;
  const [at, setAt] = useState<Pushing>({ state: "reading" });
  const [error, setError] = useState<string | null>(null);
  // Bumped after Push or Bring them in, so the branch is read again.
  const [done, setDone] = useState(0);
  const { organization, repositoryId, id, head } = pull;
  // The window makes `actions` afresh on each render, so the read follows the pull request, not the object.
  const fixState = useRef(actions.fixState);
  fixState.current = actions.fixState;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` and `done` are why it reads again.
  useEffect(() => {
    let current = true;
    fixState.current({ organization, repositoryId, id }).then(
      (fix) => current && setAt({ state: "ready", fix }),
      (err: unknown) => {
        if (!current) return;
        setAt({ state: "ready", fix: null });
        setError(`Couldn't read the fix branch: ${errorText(err)}`);
      },
    );
    return () => {
      current = false;
    };
  }, [organization, repositoryId, id, head, done]);

  const run = (act: (pull: Ref) => Promise<void>) => {
    setAt({ state: "working" });
    setError(null);
    act({ organization, repositoryId, id }).then(
      () => setDone((n) => n + 1),
      (err: unknown) => {
        setError(errorText(err));
        setDone((n) => n + 1);
      },
    );
  };

  const fix = at.state === "ready" ? at.fix : null;
  const n = fix?.ahead.length ?? 0;
  return (
    <section className="kd-yours-push" aria-label="Push">
      {at.state === "reading" && <p className="kd-yours-none">Reading the fix branch…</p>}
      {at.state === "working" && <p className="kd-yours-none">Talking to Azure DevOps…</p>}
      {fix && n === 0 && fix.behind === 0 && (
        <p className="kd-yours-none">Nothing to push: the fix branch matches {pull.source}.</p>
      )}
      {fix && n > 0 && (
        <ul className="kd-yours-commits" aria-label="Commits to push">
          {fix.ahead.map((subject, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two commits can share a subject line.
            <li key={i}>{subject}</li>
          ))}
        </ul>
      )}
      {fix && fix.behind > 0 && (
        <>
          <p className="kd-yours-moved">
            {pull.source} moved on Azure DevOps: {fix.behind === 1 ? "1 new commit" : `${fix.behind} new commits`}.
            Bring them in before you push.
          </p>
          <span>
            <Button variant="secondary" onClick={() => run(actions.bringIn)}>
              Bring them in
            </Button>
          </span>
        </>
      )}
      {fix && n > 0 && fix.behind === 0 && (
        <span>
          <Button variant="secondary" onClick={() => run(actions.push)}>
            {n === 1 ? "Push 1 commit" : `Push ${n} commits`}
          </Button>
        </span>
      )}
      {error && (
        <p className="kd-yours-note" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
