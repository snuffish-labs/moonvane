import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, useCallback } from "react";
import type { ReviewPull } from "../../sessions.js";
import type { SessionClient } from "../session/session-client.js";
import type { Reviewing } from "./count.js";
import { PullReview } from "./PullReview.js";
import { Banner } from "./PullsView.js";
import { Missing, NotRunning, unread, usePull } from "./ReviewSession.js";
import { YourPull, type YoursActions } from "./YourPull.js";

const GONE = "It isn't in your inbox any more: it was completed or abandoned. Its session is still here.";

/**
 * The pull request of the session that works on it (decision 0054), shown over the session's chat: the author view, or
 * the review a teammate's gets when you chose Start review.
 */
export function OwnPull({
  id,
  pull,
  inbox,
  asReviewer,
  thread,
  yours,
  claude,
  stopped,
  onStart,
  onReviewing,
  onBack,
  ...calls
}: {
  id: string;
  pull: ReviewPull;
  inbox: Inbox;
  asReviewer: boolean;
  /** The thread Needs you asked for; null for the first card. */
  thread: number | null;
  yours: YoursActions;
  claude: SessionClient;
  /** Why its session stopped, empty when nothing says why; null while it runs or starts. */
  stopped: string | null;
  /** Opens the pull request again, which starts the stopped session. */
  onStart: (pull: InboxPull) => void;
  onReviewing: (id: string, r: Reviewing | null) => void;
  onBack: (pull: ReviewPull) => void;
} & Omit<
  ComponentProps<typeof PullReview>,
  "pull" | "syncedAt" | "active" | "stopped" | "claude" | "onReviewing" | "onBack" | "readYours" | "openFile"
>) {
  const reviewing = useCallback((r: Reviewing | null) => onReviewing(id, r), [onReviewing, id]);
  const why = unread(inbox, pull);
  const read = usePull(inbox, pull, why);
  const back = () => onBack(pull);
  if (!read)
    return (
      <Missing pull={pull} label={`Your PR !${pull.id}`} shown onBack={back}>
        <p className="kd-pulls-note">{why ?? GONE}</p>
      </Missing>
    );
  return (
    <div className="kd-pull-session">
      {why !== null && <Banner title="This pull request may be out of date">{why}</Banner>}
      {asReviewer && stopped !== null && <NotRunning why={stopped} onStart={() => onStart(read.pull)} />}
      {asReviewer ? (
        <PullReview
          {...calls}
          pull={read.pull}
          syncedAt={read.at}
          claude={claude}
          stopped={stopped !== null}
          onReviewing={reviewing}
          readYours={yours.read}
          onBack={back}
        />
      ) : (
        <YourPull
          pull={read.pull}
          threads={calls.threads}
          actions={yours}
          diff={calls.diff}
          lines={calls.lines}
          start={thread}
          onBack={back}
        />
      )}
    </div>
  );
}
