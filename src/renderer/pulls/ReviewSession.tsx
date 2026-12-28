import type { InboxPull, PullEnd } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type ReactNode, useCallback, useEffect, useReducer, useRef } from "react";
import type { ReviewPull } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import type { Reviewing } from "./count.js";
import { onDrafts } from "./drafts.js";
import { endWords, unsentOf } from "./ended.js";
import { type BothInbox, hostOf, numberOf, onGitHub } from "./host.js";
import { type LeftCalls, LeftNotes, type LeftPost, PostLeft, useLeftPost } from "./LeftPost.js";
import { KeepsReview } from "./left.js";
import { PullReview, useFocusOnOpen } from "./PullReview.js";
import { Banner } from "./SyncState.js";
import { samePull } from "./same-pull.js";
import "./pulls.css";

/** Why the inbox can't say whether it still has the pull request; null when it can. */
export function unread(inbox: BothInbox, pull: ReviewPull): string | null {
  return onGitHub(pull) ? unreadOnGitHub(inbox, pull) : unreadOnAzure(inbox, pull);
}

const reading = (pull: ReviewPull) => `Reading your pull requests from ${hostOf(pull)}…`;
const failed = (pull: ReviewPull, error: string) => `Couldn't read your pull requests from ${hostOf(pull)}: ${error}`;

function unreadOnAzure(inbox: BothInbox, pull: ReviewPull): string | null {
  if (inbox.state === "syncing" || inbox.reading === hostOf(pull)) return reading(pull);
  if (inbox.state === "synced" && inbox.kept && !inbox.error) return reading(pull);
  if (inbox.state === "signed-out" || inbox.gitHub === "alone")
    return "Sign in to Azure DevOps in Settings › Accounts to go on with this review.";
  const failures = inbox.state === "synced" ? inbox.failures.filter((f) => f.host !== "github") : [];
  const of = [pull.organization, "Azure DevOps"];
  const error = inbox.error ?? failures.find((f) => of.includes(f.organization))?.error;
  return error ? failed(pull, error) : null;
}

function unreadOnGitHub(inbox: BothInbox, pull: ReviewPull): string | null {
  if (inbox.state === "syncing" || inbox.reading === hostOf(pull)) return reading(pull);
  if (inbox.state === "failed") {
    const error = inbox.gitHub === "alone" ? inbox.error : inbox.gitHubError;
    return error === undefined ? "MoonVane hasn't read your pull requests on GitHub yet." : failed(pull, error);
  }
  if (inbox.state === "signed-out" || !inbox.gitHub)
    return "Let MoonVane use the GitHub CLI in Settings › Accounts to go on with this review.";
  const listed = inbox.pulls.some((p) => samePull(pull, p));
  // A repository GitHub left out may be the one a missing pull request is in, and says nothing of one that is here.
  const failure = inbox.failures.find((f) => f.host === "github" && !(f.partial && listed));
  return failure ? failed(pull, failure.error) : null;
}

const GONE =
  "It isn't in your inbox any more: it was completed or abandoned, or you no longer review it. Your drafts are kept.";
const GONE_ON_GITHUB =
  "It isn't in your inbox any more: it was merged or closed, you no longer review it, or its repository isn't tracked. Your drafts are kept.";

/**
 * The pull request as the inbox has it, or as it last had it while the inbox can't be read: a sync that fails would
 * otherwise take the review, and the comment being typed in it, away.
 */
export function usePull(inbox: BothInbox, pull: ReviewPull, why: string | null) {
  const last = useRef<{ pull: InboxPull; at: string } | null>(null);
  const found = inbox.state === "synced" ? inbox.pulls.find((p) => samePull(pull, p)) : undefined;
  if (found && inbox.state === "synced")
    last.current = { pull: found, at: (onGitHub(pull) && inbox.gitHubAt) || inbox.at };
  else if (why === null) last.current = null;
  return last.current;
}

/**
 * Why the session of an ended pull request is still here: what of yours was never sent, and the way to let it go. With
 * `left`, on one that is still open, also the way to post it.
 */
export function Unsent(props: { pull: ReviewPull; end: PullEnd; left?: LeftPost; onDiscard: () => void }) {
  const { pull, end, left, onDiscard } = props;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onDrafts(redraw), []);
  const unsent = unsentOf(pull);
  if (unsent === null)
    return (
      <p className="kd-pulls-note">{`It ${endWords(pull, end)}. Your drafts on it couldn't be read, so it stays.`}</p>
    );
  const n = unsent.length;
  const drafts = `${n} ${n === 1 ? "draft" : "drafts"}`;
  return (
    <>
      <p className="kd-pulls-note">
        {`It ${endWords(pull, end)}. ${n === 0 ? "" : `${drafts} on it ${n === 1 ? "was" : "were"} never sent.`}`}
      </p>
      {n > 0 && (
        <>
          <ul className="kd-pull-unsent" aria-label="Your drafts">
            {unsent.map((u, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two drafts can say the same on one line, and none moves
              <li key={i}>
                <span className="kd-post-where">{left?.whereNow(i) ?? u.where}</span>
                <p>{u.said}</p>
              </li>
            ))}
          </ul>
          {left && <LeftNotes left={left} />}
          <div className="kd-pull-unsent-ways">
            {left && <PostLeft left={left} />}
            <Button variant="secondary" disabled={left?.posting} onClick={onDiscard}>
              Discard {drafts} and archive
            </Button>
          </div>
        </>
      )}
    </>
  );
}

/** Over a pull request whose session stopped: why, and the way to start it again. */
export function NotRunning({ where, why, onStart }: { where: string; why: string; onStart: () => void }) {
  return (
    <Banner
      title={`Claude isn't running ${where}.`}
      action={
        <Button variant="secondary" onClick={onStart}>
          Start again
        </Button>
      }
    >
      You can still read it, draft and post. {why}
    </Banner>
  );
}

/** What a review session shows in place of the review while its pull request isn't in the inbox. */
function NoReview(props: {
  pull: ReviewPull;
  why: string;
  ended: PullEnd | undefined;
  shown: boolean;
  onDiscard: () => void;
  onBack: () => void;
}) {
  const { pull, why, ended, shown, onDiscard, onBack } = props;
  return (
    <Missing pull={pull} label={`Review ${numberOf(pull)}`} shown={shown} onBack={onBack}>
      {ended ? <Unsent pull={pull} end={ended} onDiscard={onDiscard} /> : <p className="kd-pulls-note">{why}</p>}
    </Missing>
  );
}

/** The same on one that is still open and no longer asks you: your drafts can still go there, as comments. */
function StillOpen(props: {
  pull: ReviewPull;
  shown: boolean;
  /** When the inbox was last read. */
  syncedAt: string | null;
  calls: LeftCalls;
  onDiscard: () => void;
  onBack: () => void;
}) {
  const { pull, shown, syncedAt, calls, onDiscard, onBack } = props;
  const left = useLeftPost({ pull, shown, syncedAt, calls, onSent: onDiscard });
  return (
    <Missing pull={pull} label={`Review !${pull.id}`} shown={shown} onBack={onBack} onSend={left.send}>
      <Unsent pull={pull} end="left" left={left} onDiscard={onDiscard} />
    </Missing>
  );
}

/** A pull request's session without the pull request: its name, why it isn't here, and the way back to the inbox. */
export function Missing(props: {
  pull: ReviewPull;
  label: string;
  shown: boolean;
  onBack: () => void;
  /** ⌘↵, where there is something to send. */
  onSend?: () => void;
  children: ReactNode;
}) {
  const { pull, label, shown, onBack, onSend, children } = props;
  const root = useRef<HTMLElement>(null);
  useFocusOnOpen(root, shown);
  return (
    <section
      ref={root}
      className="kd-pull-missing"
      aria-label={label}
      data-view-focus=""
      tabIndex={-1}
      onKeyDown={(e) => {
        // Not while it is held: that would go on past what the first press had to say. ⇧⌘↵ is Finish review's.
        const sends = onSend && e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.repeat;
        if (e.key !== "Escape" && !sends) return;
        e.preventDefault();
        if (sends) onSend();
        else onBack();
      }}
    >
      <h2 className="kd-pulls-preview-title">
        {numberOf(pull)} {pull.title}
      </h2>
      {children}
      <Button variant="secondary" kbd="Esc" onClick={onBack}>
        Pull requests
      </Button>
    </section>
  );
}

/**
 * A review session's view (RS2): the review of its pull request, in the box the stage gives the session, so it splits,
 * joins tabs and drags as any session's view does. `shown` is whether it is the session the window's keys act on.
 */
export function ReviewSession({
  id,
  pull,
  inbox,
  shown,
  stopped,
  ended,
  onDiscard,
  leftCalls,
  onStart,
  onReadNext,
  onReviewing,
  onBack,
  ...calls
}: {
  id: string;
  pull: ReviewPull;
  inbox: BothInbox;
  shown: boolean;
  /** Why its session stopped, empty when nothing says why; null while it runs or starts. */
  stopped: string | null;
  /** How its pull request ended, once a sync said so. */
  ended: PullEnd | undefined;
  /** Drop the drafts on its ended pull request, and archive it. */
  onDiscard: (id: string) => void;
  /** What posting your drafts asks of main once the pull request no longer asks you. */
  leftCalls: LeftCalls;
  /** Start review again, which starts the stopped session. */
  onStart: (pull: InboxPull) => void;
  /** Has Claude read the pull request next: it is shown, and its first read is in line. */
  onReadNext: (pull: InboxPull) => void;
  /** What the review says of itself, for the session's row, the breadcrumb and the status bar. */
  onReviewing: (id: string, r: Reviewing | null) => void;
  onBack: (pull: ReviewPull) => void;
} & Omit<
  ComponentProps<typeof PullReview>,
  "pull" | "syncedAt" | "active" | "stopped" | "onReviewing" | "onBack" | "readYours" | "openFile"
>) {
  const reviewing = useCallback((r: Reviewing | null) => onReviewing(id, r), [onReviewing, id]);
  const why = unread(inbox, pull);
  const read = usePull(inbox, pull, why);
  const back = () => onBack(pull);
  const queued = read?.pull.firstRead?.state === "queued";
  // biome-ignore lint/correctness/useExhaustiveDependencies: each time it shows or gets in line, not at each sync.
  useEffect(() => {
    if (read && shown && queued) onReadNext(read.pull);
  }, [shown, queued]);
  // MoonVane posts nothing on one of GitHub's that no longer asks you.
  if (!read && ended === "left" && !onGitHub(pull))
    return (
      <StillOpen
        {...{ pull, shown }}
        syncedAt={inbox.state === "synced" ? inbox.at : null}
        calls={leftCalls}
        onDiscard={() => onDiscard(id)}
        onBack={back}
      />
    );
  if (!read)
    return (
      <NoReview
        pull={pull}
        why={why ?? (onGitHub(pull) ? GONE_ON_GITHUB : GONE)}
        ended={ended}
        shown={shown}
        onDiscard={() => onDiscard(id)}
        onBack={back}
      />
    );
  return (
    <div className="kd-pull-session">
      {stopped !== null && <NotRunning where="in this review" why={stopped} onStart={() => onStart(read.pull)} />}
      {why !== null && <Banner title="This review may be out of date.">{why}</Banner>}
      <KeepsReview pull={read.pull}>
        <PullReview
          {...calls}
          pull={read.pull}
          syncedAt={read.at}
          active={shown}
          stopped={stopped !== null}
          onReviewing={reviewing}
          readYours={undefined}
          onBack={back}
        />
      </KeepsReview>
    </div>
  );
}
