// Posting the drafts on a pull request that is still open and no longer asks you (issue 1868): as comments, never with a
// vote. Only what can be placed goes, and what can't is said.

import type { Newer, PostComment, PostOutcome, PostSettle, PullThread } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import type { ReviewPull } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { useGone } from "../use-gone.js";
import {
  draftsKey,
  onDrafts,
  type PullDraft,
  type PullSettle,
  putAway,
  readDrafts,
  readSettles,
  readUnsure,
} from "./drafts.js";
import { unsentOf } from "./ended.js";
import { hostOf, numberOf, onGitHub } from "./host.js";
import { inItsText, Moved, NewerNotice, onChanged, toPost, whatGoes } from "./PostSheet.js";

/** What it asks of main, and `say`, the window's word for what comes back while you don't see the review. */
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
function kept(key: string): { drafts: PullDraft[]; settles: PullSettle[]; unsure: string | null } {
  try {
    return { drafts: readDrafts(key), settles: readSettles(key), unsure: readUnsure(key) };
  } catch {
    return { drafts: [], settles: [], unsure: null };
  }
}

/**
 * The threads your replies and thread states are for: the pull request's host refuses one in a thread that is gone. Read again when
 * `asked` changes, with the ones from before shown meanwhile.
 */
function useThreads(pull: ReviewPull, needed: boolean, asked: string, read: LeftCalls["threads"]) {
  const [threads, setThreads] = useState<Set<number> | { error: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a session keeps its pull request, in a new object each time; `asked` is why it reads again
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
  }, [needed, asked, read]);
  return threads;
}

/** Why nothing went out yet, though nothing went wrong; null when it did go. */
function whyHeld({ newer, aside }: PostOutcome): string | null {
  if (newer) return "someone pushed since you wrote them.";
  return aside ? inItsText(aside.quoted) : null;
}

/**
 * Post on such a review: what goes, what stays and why, and how it went. `syncedAt` is when the inbox was last read, and
 * `onSent` says that all of it is out.
 */
export function useLeftPost(props: {
  pull: ReviewPull;
  shown: boolean;
  syncedAt: string | null;
  calls: LeftCalls;
  onSent: () => void;
}) {
  const { pull, shown, syncedAt, calls, onSent } = props;
  const key = draftsKey(pull);
  // A post that you left the review during drops what it sent only once it is back.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onDrafts(redraw), []);
  const { drafts, settles, unsure } = kept(key);
  const answers = drafts.some((d) => d.thread !== undefined) || settles.length > 0;
  const [refusals, refused] = useReducer((n: number) => n + 1, 0);
  const threads = useThreads(pull, answers, `${syncedAt} ${refusals}`, calls.threads);
  const isThere = (thread: number) => threads instanceof Set && threads.has(thread);
  // Someone else can have signed in and written on it since: theirs never goes out in your name.
  const isYours = ({ me }: { me?: string }) => me === pull.me;
  /** Of what is kept, what goes. */
  const goOf = (now: ReturnType<typeof kept>) => {
    // Without its push a comment would go on the latest one, where its line can be other code.
    const go = now.drafts.filter((d) => isYours(d) && (d.thread === undefined ? d.head !== null : isThere(d.thread)));
    const isReply = (d: PullDraft) => d.thread !== undefined;
    return {
      // GitHub takes the comments on lines as one review, and the replies after it.
      comments: onGitHub(pull) ? [...go.filter((d) => !isReply(d)), ...go.filter(isReply)] : go,
      states: now.settles.filter((s) => isYours(s) && isThere(s.thread)),
    };
  };
  const { comments, states } = goOf({ drafts, settles, unsure });

  const [posting, setPosting] = useState(false);
  const [error, setError] = useState(unsure);
  /** The push that stopped the last Post, and where each of `comments` goes on it. */
  const [newer, setNewer] = useState<Newer | null>(null);
  /** The comments GitHub takes on no line, which stopped the last Post though nobody pushed. */
  const [aside, setAside] = useState<PostOutcome["aside"] | null>(null);
  const gone = useGone();
  const seen = useRef(shown);
  seen.current = shown;
  const isUnseen = () => gone.current || !seen.current;
  const tell = (what: string) => {
    if (isUnseen()) calls.say(`Your drafts on ${numberOf(pull)}${what}`);
  };
  const fail = (why: string) => {
    setError(why);
    tell(`: ${why}`);
  };
  const goes = whatGoes(comments.length, states.length);

  const ended = (outcome: PostOutcome, { comments, states }: ReturnType<typeof goOf>) => {
    setPosting(false);
    // What is left of a post that stopped is placed anew by the next one.
    setNewer(outcome.newer ?? null);
    setAside(outcome.aside ?? null);
    const why = whyHeld(outcome);
    if (why !== null) return tell(` weren't posted yet: ${why}`);
    const sent = { comments: comments.slice(0, outcome.posted).map(toPost), settles: states.slice(0, outcome.settled) };
    try {
      putAway([{ pull, ...sent, unsure: outcome.unsure ? outcome.error : null, voteless: true }]);
    } catch (err) {
      return fail(`Posted, but MoonVane couldn't drop the drafts, so don't post them again: ${errorText(err)}`);
    }
    // A thread that is gone can be why: what is for it then stays, and the rest can go.
    if (outcome.error !== null) {
      refused();
      fail(outcome.error);
    } else if (unsentOf(pull)?.length === 0) onSent();
  };
  const reading = answers && threads === null;
  const send = () => {
    // Read anew: what is on screen can be from before an earlier post was put away.
    const now = goOf(kept(key));
    if (posting || reading || now.comments.length + now.states.length === 0) return;
    setPosting(true);
    setError(null);
    const settled = now.states.map(({ thread, status }) => ({ thread, status }));
    calls.post(pull, now.comments.map(toPost), settled, (newer ?? aside)?.head).then(
      (outcome) => ended(outcome, now),
      (err: unknown) => {
        setPosting(false);
        fail(`Nothing was posted: ${errorText(err)}`);
      },
    );
  };

  return {
    goes,
    posting,
    error,
    newer,
    send,
    /** Its lines changed in the newer push. */
    changed: newer?.landings.filter((to, i) => to === null && !newer.quoted?.[i]).length ?? 0,
    /** Comments GitHub takes on no line. */
    quoted: newer ? (newer.quoted?.filter(Boolean).length ?? 0) : (aside?.quoted ?? 0),
    reading,
    host: hostOf(pull),
    unread: threads !== null && "error" in threads ? threads.error : null,
    /** Comments nobody knows the push of. */
    unplaced: drafts.filter((d) => isYours(d) && d.thread === undefined && d.head === null).length,
    /** Drafts by someone else than the review began as, or by nobody knows whom. */
    others: [...drafts, ...settles].filter((d) => !isYours(d)).length,
    /** Replies and thread states whose thread is gone. */
    orphans:
      threads instanceof Set
        ? [...drafts, ...settles].filter((d) => isYours(d) && d.thread !== undefined && !isThere(d.thread)).length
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
  const { newer, changed, quoted, reading, host, unread, unplaced, others, orphans, error } = left;
  return (
    <>
      {newer && <NewerNotice newer={newer} vote={null} />}
      {changed > 0 && <p className="kd-pulls-note">{onChanged(changed)}</p>}
      {quoted > 0 && <p className="kd-pulls-note">{inItsText(quoted)}</p>}
      {reading && <p className="kd-pulls-note">Reading the threads you answered from {host}…</p>}
      {unread !== null && (
        <p className="kd-pulls-error" role="alert">
          Couldn't read the threads you answered, so what you wrote in them can't be posted until the next sync reads
          them: {unread}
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
      {others > 0 && (
        <p className="kd-pulls-note">
          {waits(
            others,
            "it wasn't written as the account this review began with.",
            "they weren't written as the account this review began with.",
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
