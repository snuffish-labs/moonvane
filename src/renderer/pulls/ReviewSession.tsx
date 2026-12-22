import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import type { ReviewPull } from "../../sessions.js";
import { Button } from "../../ui/components/Button.js";
import type { Reviewing } from "./count.js";
import { PullReview, useFocusOnOpen } from "./PullReview.js";
import { Banner } from "./PullsView.js";
import { samePull } from "./same-pull.js";
import "./pulls.css";

/** Why the inbox can't say whether it still has the pull request; null when it can. */
function unread(inbox: Inbox, pull: ReviewPull): string | null {
  if (inbox.state === "syncing") return "Reading your pull requests from Azure DevOps…";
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
function usePull(inbox: Inbox, pull: ReviewPull, why: string | null) {
  const last = useRef<{ pull: InboxPull; at: string } | null>(null);
  const found = inbox.state === "synced" ? inbox.pulls.find((p) => samePull(pull, p)) : undefined;
  if (found && inbox.state === "synced") last.current = { pull: found, at: inbox.at };
  else if (why === null) last.current = null;
  return last.current;
}

/** What a review session shows in place of the review while its pull request isn't in the inbox. */
function NoReview(props: { pull: ReviewPull; why: string; shown: boolean; onBack: () => void }) {
  const { pull, why, shown, onBack } = props;
  const root = useRef<HTMLElement>(null);
  useFocusOnOpen(root, shown);
  return (
    <section
      ref={root}
      className="kd-pull-missing"
      aria-label={`Review !${pull.id}`}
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
      <p className="kd-pulls-note">{why}</p>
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
    read ? (
      <div className="kd-pull-session">
        {stopped !== null && (
          <Banner
            title="Claude isn't running in this review"
            action={
              <Button variant="secondary" onClick={() => onStart(read.pull)}>
                Start again
              </Button>
            }
          >
            You can still read it, draft and post. {stopped}
          </Banner>
        )}
        {why !== null && <Banner title="This review may be out of date">{why}</Banner>}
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
      <NoReview pull={pull} why={why ?? GONE} shown={shown} onBack={back} />
    ),
    el,
  );
}
