// Posting the drafts on a pull request that is still open and no longer asks you (issue 1868): as comments, never with a
// vote. Only what can be placed goes, and what can't is said.

import type { Newer, PostComment, PostOutcome, PostSettle, PullThread } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useEffect, useState } from "react";
import type { ReviewPull } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { useGone } from "../use-gone.js";
import { draftsKey, type PullDraft, putAway, readDrafts, readSettles, readUnsure } from "./drafts.js";
import { unsentOf } from "./ended.js";
import { Moved, NewerNotice, onChanged, toPost, whatGoes } from "./PostSheet.js";

/** What it asks of main, and `say`, the window's word for what comes back once you have left the review. */
export type LeftCalls = {
  post: (
    pull: ReviewPull,
    comments: PostComment[],
    settles: PostSettle[],
    seen: string | undefined,
  ) => Promise<PostOutcome>;
  threads: (pull: ReviewPull) => Promise<PullThread[]>;
  say: (why: string) => void;
};

export type LeftPost = ReturnType<typeof useLeftPost>;

/** What is kept on the pull request; nothing when it can't be read, which the review says. */
function kept(key: string): { drafts: PullDraft[]; settles: PostSettle[]; unsure: string | null } {
  try {
    return { drafts: readDrafts(key), settles: readSettles(key), unsure: readUnsure(key) };
  } catch {
    return { drafts: [], settles: [], unsure: null };
  }
}

/** The threads your replies and thread states are for: Azure DevOps refuses one in a thread that is gone. */
function useThreads(pull: ReviewPull, needed: boolean, read: LeftCalls["threads"]) {
  const [threads, setThreads] = useState<Set<number> | { error: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a session keeps its pull request, in a new object each time
  useEffect(() => {
    if (!needed) return;
    let on = true;
    read(pull).then(
      (all) => on && setThreads(new Set(all.map((t) => t.id))),
      (err: unknown) => on && setThreads({ error: errorText(err) }),
    );
    return () => {
      on = false;
    };
  }, [needed, read]);
  return threads;
}

/** Post on such a review: what goes, what stays and why, and how it went. `onSent`: all of it is in Azure DevOps. */
export function useLeftPost(pull: ReviewPull, calls: LeftCalls, onSent: () => void) {
  const key = draftsKey(pull);
  const { drafts, settles, unsure } = kept(key);
  const answers = drafts.some((d) => d.thread !== undefined) || settles.length > 0;
  const threads = useThreads(pull, answers, calls.threads);
  const isThere = (thread: number) => threads instanceof Set && threads.has(thread);
  // Without its push a comment would go on the latest one, where its line can be other code.
  const comments = drafts.filter((d) => (d.thread === undefined ? d.head !== null : isThere(d.thread)));
  const states = settles.filter((s) => isThere(s.thread));

  const [posting, setPosting] = useState(false);
  const [error, setError] = useState(unsure);
  /** The push that stopped the last Post, and where each of `comments` goes on it. */
  const [newer, setNewer] = useState<Newer | null>(null);
  const gone = useGone();
  const fail = (why: string) => {
    setError(why);
    if (gone.current) calls.say(`Your drafts on !${pull.id}: ${why}`);
  };
  const goes = whatGoes(comments.length, states.length);

  const ended = (outcome: PostOutcome) => {
    setPosting(false);
    if (outcome.newer) {
      setNewer(outcome.newer);
      if (gone.current)
        calls.say(`Your drafts on !${pull.id} weren't posted yet: someone pushed since you wrote them.`);
      return;
    }
    // What is left of a post that stopped is placed anew by the next one.
    setNewer(null);
    const sent = { comments: comments.slice(0, outcome.posted).map(toPost), settles: states.slice(0, outcome.settled) };
    try {
      putAway([{ pull, ...sent, unsure: outcome.unsure ? outcome.error : null }]);
    } catch (err) {
      return fail(`Posted, but MoonVane couldn't drop the drafts, so don't post them again: ${errorText(err)}`);
    }
    if (outcome.error !== null) fail(outcome.error);
    else if (unsentOf(pull)?.length === 0) onSent();
  };
  const reading = answers && threads === null;
  const send = () => {
    if (posting || reading || goes === "") return;
    setPosting(true);
    setError(null);
    calls.post(pull, comments.map(toPost), states, newer?.head).then(ended, (err: unknown) => {
      setPosting(false);
      fail(`Nothing was posted: ${errorText(err)}`);
    });
  };

  return {
    goes,
    posting,
    error,
    newer,
    send,
    /** Its lines changed in the newer push. */
    changed: newer?.landings.filter((to) => to === null).length ?? 0,
    reading,
    unread: threads !== null && "error" in threads ? threads.error : null,
    /** Comments nobody knows the push of. */
    unplaced: drafts.filter((d) => d.thread === undefined && d.head === null).length,
    /** Replies and thread states whose thread is gone. */
    orphans:
      threads instanceof Set
        ? [...drafts.flatMap((d) => d.thread ?? []), ...settles.map((s) => s.thread)].filter((t) => !isThere(t)).length
        : 0,
    /** Where the draft listed at `i` goes on the newer push; null while there is none to speak of. */
    whereNow: (i: number): ReactNode => {
      const c = drafts[i];
      const at = c ? comments.indexOf(c) : -1;
      return newer && c && at >= 0 ? <Moved c={c} to={newer.landings[at] ?? null} /> : null;
    },
  };
}

const waits = (n: number, one: string, more: string) =>
  n === 1 ? `1 draft can't be posted: ${one}` : `${n} drafts can't be posted: ${more}`;

/** What Post would do, what of your drafts it leaves out, and why the last one stopped. */
export function LeftNotes({ left }: { left: LeftPost }) {
  const { newer, changed, reading, unread, unplaced, orphans, error } = left;
  return (
    <>
      {newer && <NewerNotice newer={newer} vote={null} />}
      {changed > 0 && <p className="kd-pulls-note">{onChanged(changed)}</p>}
      {reading && <p className="kd-pulls-note">Reading the threads you answered from Azure DevOps…</p>}
      {unread !== null && (
        <p className="kd-pulls-error" role="alert">
          Couldn't read the threads you answered, so what you wrote in them can't be posted: {unread}
        </p>
      )}
      {unplaced > 0 && (
        <p className="kd-pulls-note">
          {waits(
            unplaced,
            "it doesn't say which push it was written on, so its line may be other code now.",
            "they don't say which push they were written on, so their lines may be other code now.",
          )}
        </p>
      )}
      {orphans > 0 && (
        <p className="kd-pulls-note">
          {waits(orphans, "the thread it answers is gone.", "the threads they answer are gone.")}
        </p>
      )}
      {error && (
        <p className="kd-pulls-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Post, with only what goes in its count; none while nothing can. */
export function PostLeft({ left }: { left: LeftPost }) {
  const { goes, posting, reading, send } = left;
  if (goes === "") return null;
  return (
    <Button
      variant="primary"
      kbd={modKey(isMac(), "↵")}
      disabled={posting || reading}
      onClick={(e) => {
        // A button that can't be pressed loses the focus, and Esc with it.
        e.currentTarget.closest<HTMLElement>("[data-view-focus]")?.focus();
        send();
      }}
    >
      {posting ? "Posting…" : `Post ${goes}`}
    </Button>
  );
}
