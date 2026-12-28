// Dependency updates reviewed one after another (plan PL5): each opens once you have voted on the one before.

import type { Inbox, InboxPull, PostAt, PostComment, PostOutcome, PostSettle } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef } from "react";
import type { News } from "../window/messages.js";
import { keyOf } from "./next.js";
import type { Vote } from "./PostSheet.js";

type Post = (
  pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
  comments: PostComment[],
  settles: PostSettle[],
  vote: Vote,
  at: PostAt,
) => Promise<PostOutcome>;

type Run = {
  pulls: InboxPull[];
  at: number;
  voted: number;
  /** Its review has shown, so when another view shows, you have left. */
  shown: boolean;
  /** What the window says of it while it goes on. */
  says: string;
};

/** Goes through updates from one vote to the next, until you leave. */
export function useTogether(props: {
  inbox: Inbox;
  /** The pull request whose review shows. */
  showing: { id: number } | null;
  post: Post;
  /** Opens a pull request's review, or the list with null. */
  open: (next: InboxPull | null) => void;
  onNotice: (said: string | News | { over: string }) => void;
}) {
  const { post } = props;
  const showing = props.showing?.id;
  const run = useRef<Run | null>(null);
  const now = useRef(props);
  now.current = props;
  useEffect(() => {
    if (!run.current) return;
    if (showing === run.current.pulls[run.current.at]?.id) run.current.shown = true;
    else if (run.current.shown) {
      now.current.onNotice({ over: run.current.says });
      run.current = null;
    }
  }, [showing]);
  /** One can be merged or closed on the way. */
  const waits = (pull: InboxPull) => {
    const { inbox } = now.current;
    return inbox.state === "synced" && inbox.pulls.some((p) => keyOf(p) === keyOf(pull) && p.group !== "reviewed");
  };
  const go = (pulls: InboxPull[], from: number, voted: number) => {
    const at = pulls.findIndex((p, i) => i >= from && waits(p));
    const next = pulls[at];
    const all = pulls.length;
    const says = `Dependency updates, ${at + 1} of ${all}`;
    run.current = next ? { pulls, at, voted, shown: false, says } : null;
    now.current.open(next ?? null);
    if (next) now.current.onNotice(says);
    else if (voted === all) now.current.onNotice({ news: `All ${all} dependency updates have your vote.` });
    else
      now.current.onNotice({
        news: `${voted} of ${all} dependency updates have your vote. The rest were closed or voted on meanwhile, or couldn't be read.`,
      });
  };
  return {
    start: (pulls: InboxPull[]) => go(pulls, 0, 0),
    /** The review shown goes to its session, so its leaving this view isn't yours. */
    moves: () => {
      if (run.current) run.current.shown = false;
    },
    /** Posts a review, which always votes, and goes on when it was one of these. */
    post: async (...review: Parameters<Post>) => {
      const outcome = await post(...review);
      const at = run.current;
      const current = at?.pulls[at.at];
      const voted = outcome.error === null && !outcome.newer;
      if (at?.shown && current && keyOf(current) === keyOf(review[0]) && voted)
        // Once the sheet that posted has dropped the drafts that went out.
        setTimeout(() => run.current === at && go(at.pulls, at.at + 1, at.voted + 1));
      return outcome;
    },
  };
}
