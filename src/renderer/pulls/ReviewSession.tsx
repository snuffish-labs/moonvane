import type { Inbox, InboxPull, PullEnd } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type ReactNode, useCallback, useEffect, useReducer, useRef } from "react";
import { createPortal } from "react-dom";
import type { ReviewPull } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import type { Reviewing } from "./count.js";
import { onDrafts } from "./drafts.js";
import { endWords, unsentOf } from "./ended.js";
import { PullReview, useFocusOnOpen } from "./PullReview.js";
import { Banner } from "./SyncState.js";
import { samePull } from "./same-pull.js";
import "./pulls.css";

/** Why the inbox can't say whether it still has the pull request; null when it can. */
export function unread(inbox: Inbox, pull: ReviewPull): string | null {
  if (inbox.state === "syncing" || (inbox.state === "synced" && inbox.kept && !inbox.error))
    return "Reading your pull requests from Azure DevOps…";
  if (inbox.state === "signed-out") return "Sign in to Azure DevOps in Settings › Accounts to go on with this review.";
  const failures = inbox.state === "synced" ? inbox.failures : [];
  const error = inbox.error ?? failures.find((f) => f.organization === pull.organization)?.error;
  return error ? `Couldn't read your pull requests from Azure DevOps: ${error}` : null;
}

const GONE =
  "It isn't in your inbox any more: it was completed or abandoned, or you no longer review it. Your drafts are kept.";

/**
 * The pull request as the inbox has it, or as it last had it while the inbox can't be read: a sync that fails would
 * otherwise take the review, and the comment being typed in it, away.
 */
export function usePull(inbox: Inbox, pull: ReviewPull, why: string | null) {
  const last = useRef<{ pull: InboxPull; at: string } | null>(null);
  const found = inbox.state === "synced" ? inbox.pulls.find((p) => samePull(pull, p)) : undefined;
  if (found && inbox.state === "synced") last.current = { pull: found, at: inbox.at };
  else if (why === null) last.current = null;
  return last.current;
}

/** Why the session of an ended pull request is still here: what of yours was never sent, and the way to let it go. */
export function Unsent({ pull, end, onDiscard }: { pull: ReviewPull; end: PullEnd; onDiscard: () => void }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onDrafts(redraw), []);
  const unsent = unsentOf(pull);
  if (unsent === null)
    return <p className="kd-pulls-note">{`It ${endWords(end)}. Your drafts on it couldn't be read, so it stays.`}</p>;
  const n = unsent.length;
  const drafts = `${n} ${n === 1 ? "draft" : "drafts"}`;
  return (
    <>
      <p className="kd-pulls-note">
        {`It ${endWords(end)}. ${n === 0 ? "" : `${drafts} on it ${n === 1 ? "was" : "were"} never sent.`}`}
      </p>
      {n > 0 && (
        <>
          <ul className="kd-pull-unsent" aria-label="Your drafts">
            {unsent.map((u, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two drafts can say the same on one line, and none moves
              <li key={i}>
                <span className="kd-post-where">{u.where}</span>
                <p>{u.said}</p>
              </li>
            ))}
          </ul>
          <Button variant="secondary" onClick={onDiscard}>
            Discard {drafts} and archive
          </Button>
        </>
      )}
    </>
  );
}

/** Over a pull request whose session stopped: why, and the way to start it again. */
export function NotRunning({ why, onStart }: { why: string; onStart: () => void }) {
  return (
    <Banner
      title="Claude isn't running in this review."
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
    <Missing pull={pull} label={`Review !${pull.id}`} shown={shown} onBack={onBack}>
      {ended ? <Unsent pull={pull} end={ended} onDiscard={onDiscard} /> : <p className="kd-pulls-note">{why}</p>}
    </Missing>
  );
}

/** A pull request's session without the pull request: its name, why it isn't here, and the way back to the inbox. */
export function Missing(props: {
  pull: ReviewPull;
  label: string;
  shown: boolean;
  onBack: () => void;
  children: ReactNode;
}) {
  const { pull, label, shown, onBack, children } = props;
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
        if (e.key !== "Escape") return;
        e.preventDefault();
        onBack();
      }}
    >
      <h2 className="kd-pulls-preview-title">
        !{pull.id} {pull.title}
      </h2>
      {children}
      <Button variant="secondary" kbd="Esc" onClick={onBack}>
        Pull requests
      </Button>
    </section>
  );
}

/**
 * A review session's view (RS2): the review of its pull request, drawn in `el`, the box the stage gives the session, so
 * it splits, joins tabs and drags as any session's view does. `shown` is whether it is the session the window's keys
 * act on.
 */
export function ReviewSession({
  id,
  pull,
  el,
  inbox,
  shown,
  stopped,
  ended,
  onDiscard,
  onStart,
  onReviewing,
  onBack,
  ...calls
}: {
  id: string;
  pull: ReviewPull;
  el: HTMLElement;
  inbox: Inbox;
  shown: boolean;
  /** Why its session stopped, empty when nothing says why; null while it runs or starts. */
  stopped: string | null;
  /** How its pull request ended, once a sync said so. */
  ended: PullEnd | undefined;
  /** Drop the drafts on its ended pull request, and archive it. */
  onDiscard: (id: string) => void;
  /** Start review again, which starts the stopped session. */
  onStart: (pull: InboxPull) => void;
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
  return createPortal(
    <ErrorBoundary view={`Review of !${pull.id}`}>
      {read ? (
        <div className="kd-pull-session">
          {stopped !== null && <NotRunning why={stopped} onStart={() => onStart(read.pull)} />}
          {why !== null && <Banner title="This review may be out of date.">{why}</Banner>}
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
        </div>
      ) : (
        <NoReview
          pull={pull}
          why={why ?? GONE}
          ended={ended}
          shown={shown}
          onDiscard={() => onDiscard(id)}
          onBack={back}
        />
      )}
    </ErrorBoundary>,
    el,
  );
}
