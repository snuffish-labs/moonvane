import type { InboxPull, PullEnd, Unpushed } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReviewPull } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import type { WatchWaits } from "../chat/ChatColumn.js";
import { errorText } from "../error-text.js";
import type { SessionClient } from "../session/session-client.js";
import { unpushedWords } from "../window/sessions.js";
import type { Reviewing } from "./count.js";
import { type BothInbox, numberOf } from "./host.js";
import { KeepsReview } from "./left.js";
import { PullReview } from "./PullReview.js";
import { Missing, NotRunning, Unsent, unread, usePull } from "./ReviewSession.js";
import { Banner } from "./SyncState.js";
import { TrustBand } from "./TrustBand.js";
import { YourPull, type YoursActions } from "./YourPull.js";

const GONE = "It isn't in your inbox any more: it was completed or abandoned. Its session is still here.";

/** Says that the session has commits Files doesn't show, since Claude then answers about other lines. Read after each turn. */
function AheadOfFiles(props: { pull: InboxPull; claude: SessionClient } & Pick<YoursActions, "fixState">) {
  const { organization, repositoryId, id, head } = props.pull;
  const { busy } = useSyncExternalStore(props.claude.subscribe, props.claude.getSnapshot).state;
  const [read, setRead] = useState<{ ahead: number } | { error: string }>({ ahead: 0 });
  const fixState = useRef(props.fixState);
  fixState.current = props.fixState;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` moves when they are pushed.
  useEffect(() => {
    if (busy) return;
    let current = true;
    fixState.current({ organization, repositoryId, id }).then(
      (fix) => current && setRead({ ahead: fix?.ahead.length ?? 0 }),
      (err: unknown) => current && setRead({ error: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [organization, repositoryId, id, head, busy]);
  if ("error" in read) return <Banner title="Couldn't read what its session committed.">{read.error}</Banner>;
  if (read.ahead === 0) return null;
  return (
    <Banner title={`Its session has ${read.ahead} ${read.ahead === 1 ? "commit" : "commits"} you haven't pushed.`}>
      Files shows what is pushed, so lines Claude names can be off.
    </Banner>
  );
}

/**
 * The pull request of the session that works on it (decision 0054), shown over the session's chat: the author view, or
 * the review a teammate's gets when you chose Start review.
 */
export function OwnPull({
  id,
  pull,
  inbox,
  shown,
  asReviewer,
  thread,
  times,
  yours,
  claude,
  stopped,
  ended,
  unpushed,
  onDiscard,
  onArchive,
  onStart,
  onReviewing,
  onBack,
  watchWaits,
  ...calls
}: {
  id: string;
  pull: ReviewPull;
  inbox: BothInbox;
  /** Whether it stands over the chat; a review is also kept behind it. */
  shown: boolean;
  asReviewer: boolean;
  /** The thread Needs you asked for; null for the first card. */
  thread: number | null;
  /** Changes when it is opened again, which starts the author view over. */
  times: number;
  yours: YoursActions;
  claude: SessionClient;
  /** Why its session stopped, empty when nothing says why; null while it runs or starts. */
  stopped: string | null;
  /** How it ended, once a sync said so, and what its session never pushed; null when that couldn't be read. */
  ended: PullEnd | undefined;
  unpushed: Unpushed | null;
  /** Drops the drafts on it once it ended, and archives its session. */
  onDiscard: (id: string) => void;
  onArchive: (id: string) => void;
  /** Opens the pull request again, which starts the stopped session. */
  onStart: (pull: InboxPull) => void;
  onReviewing: (id: string, r: Reviewing | null) => void;
  onBack: (pull: ReviewPull) => void;
  watchWaits: WatchWaits;
} & Omit<
  ComponentProps<typeof PullReview>,
  "pull" | "syncedAt" | "active" | "stopped" | "claude" | "onReviewing" | "onBack" | "readYours" | "openFile"
>) {
  const chips = useKeys();
  const reviewing = useCallback((r: Reviewing | null) => onReviewing(id, r), [onReviewing, id]);
  const busy = useSyncExternalStore(claude.subscribe, () => claude.getSnapshot().state.busy);
  const [first] = useSyncExternalStore(claude.subscribe, () => claude.getSnapshot().state.cards);
  // A stopped session keeps the cards it had, and hears no answer.
  const trust = shown && stopped === null && first?.kind === "trust" && (
    <TrustBand key={first.id} card={first} claude={claude} watch={watchWaits} />
  );
  const why = unread(inbox, pull);
  const read = usePull(inbox, pull, why);
  const back = () => onBack(pull);
  const left = unpushedWords(unpushed);
  if (!read)
    return (
      <Missing pull={pull} label={`Your PR ${numberOf(pull)}`} shown onBack={back}>
        {ended ? (
          <Unsent pull={pull} end={ended} onDiscard={() => onDiscard(id)} />
        ) : (
          <p className="kd-pulls-note">{why ?? GONE}</p>
        )}
        {ended && left && (
          <p className="kd-pulls-note">Its session: {left}. That stays in its folder when you archive it.</p>
        )}
        {ended && (
          <Button variant="secondary" kbd={chips("session.archive")} onClick={() => onArchive(id)}>
            Archive
          </Button>
        )}
      </Missing>
    );
  return (
    <div className="kd-pull-session">
      {why !== null && <Banner title="This pull request may be out of date.">{why}</Banner>}
      {stopped !== null && (
        <NotRunning
          where={asReviewer ? "in this review" : "on this pull request"}
          why={stopped}
          onStart={() => onStart(read.pull)}
        />
      )}
      {asReviewer && <AheadOfFiles pull={read.pull} claude={claude} fixState={yours.fixState} />}
      {asReviewer ? (
        <KeepsReview key="review" pull={read.pull}>
          <PullReview
            {...calls}
            pull={read.pull}
            syncedAt={read.at}
            claude={claude}
            stopped={stopped !== null}
            active={shown}
            onReviewing={reviewing}
            readYours={yours.read}
            onBack={back}
          />
        </KeepsReview>
      ) : (
        <KeepsReview key={times} pull={read.pull}>
          <YourPull
            pull={read.pull}
            threads={calls.threads}
            actions={yours}
            diff={calls.diff}
            iterations={calls.iterations}
            lines={calls.lines}
            start={thread}
            asks={trust}
            place={calls.asked && "place" in calls.asked ? calls.asked.place : undefined}
            asked={calls.asked}
            busy={busy}
            now={calls.now}
            onBack={back}
          />
        </KeepsReview>
      )}
    </div>
  );
}
