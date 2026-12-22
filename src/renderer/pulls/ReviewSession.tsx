import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ReviewPull } from "../../sessions.js";
import { Button } from "../../ui/components/Button.js";
import type { Reviewing } from "./count.js";
import { PullReview } from "./PullReview.js";
import "./pulls.css";

/** Why a review session has no review to show: the inbox no longer has its pull request, or not yet. */
function missing(inbox: Inbox, pull: ReviewPull): string {
  if (inbox.state === "syncing") return "Reading your pull requests from Azure DevOps…";
  if (inbox.state === "signed-out") return "Sign in to Azure DevOps in Settings › Accounts to go on with this review.";
  const failures = inbox.state === "synced" ? inbox.failures : [];
  const error = inbox.error ?? failures.find((f) => f.organization === pull.organization)?.error;
  if (error) return `Couldn't read your pull requests from Azure DevOps: ${error}`;
  return "It isn't in your inbox any more: it was completed or abandoned, or you no longer review it. Your drafts are kept.";
}

/** What a review session shows in place of the review while its pull request isn't in the inbox. */
function NoReview(props: { pull: ReviewPull; why: string; shown: boolean; onBack: () => void }) {
  const { pull, why, shown, onBack } = props;
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shown) root.current?.focus();
  }, [shown]);
  return (
    <section
      ref={root}
      className="kd-pull-missing"
      aria-label={`Review !${pull.id}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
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

const isIt = (a: ReviewPull, b: InboxPull) =>
  a.organization === b.organization && a.repositoryId === b.repositoryId && a.id === b.id;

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
  onReviewing,
  onBack,
  ...calls
}: {
  id: string;
  pull: ReviewPull;
  el: HTMLElement;
  inbox: Inbox;
  shown: boolean;
  /** What the review says of itself, for the session's row, the breadcrumb and the status bar. */
  onReviewing: (id: string, r: Reviewing | null) => void;
  onBack: (pull: ReviewPull) => void;
} & Omit<
  ComponentProps<typeof PullReview>,
  "pull" | "syncedAt" | "active" | "onReviewing" | "onBack" | "readYours" | "openFile"
>) {
  const reviewing = useCallback((r: Reviewing | null) => onReviewing(id, r), [onReviewing, id]);
  const found = inbox.state === "synced" ? inbox.pulls.find((p) => isIt(pull, p)) : undefined;
  return createPortal(
    found && inbox.state === "synced" ? (
      <PullReview
        {...calls}
        pull={found}
        syncedAt={inbox.at}
        active={shown}
        onReviewing={reviewing}
        readYours={undefined}
        onBack={() => onBack(pull)}
      />
    ) : (
      <NoReview pull={pull} why={missing(inbox, pull)} shown={shown} onBack={() => onBack(pull)} />
    ),
    el,
  );
}
