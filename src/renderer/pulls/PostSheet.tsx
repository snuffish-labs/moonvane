// Finish review (plan M3 slice 3, T3; RX5; GH5): your draft comments on a teammate's pull request and your vote, or your
// verdict on GitHub, sent in one go. Nothing leaves MoonVane before Post, and no vote is picked for you.

import type {
  InboxPull,
  Newer,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PushRange,
} from "@moonvane/azure-devops/protocol";
import type { Verdict } from "@moonvane/github/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { linesOf, type Part, placeKey } from "../review/comments.js";
import { hostOf, numberOf, onGitHub, verdictWord } from "./host.js";
import { useLate } from "./refused.js";

/** What you say of the whole: a vote in Azure DevOps, a verdict on GitHub. */
export type Vote = PostVote | Verdict;
type Choice = { vote: Vote; label: string; note: string };

/** The votes, in Azure DevOps' words, from the kindest. */
const VOTES: Choice[] = [
  { vote: "approve", label: "Approve", note: "The changes can go in as they are." },
  { vote: "suggestions", label: "Approve with suggestions", note: "They can go in; your comments are worth a look." },
  { vote: "wait", label: "Wait for author", note: "The author should answer your comments first." },
  { vote: "reject", label: "Reject", note: "These changes shouldn't go in." },
];

/** The verdicts, in GitHub's. */
const COMMENT: Choice = { vote: "comment", label: "Comment", note: "What you wrote goes, without a verdict." };
const VERDICTS: Choice[] = [
  { vote: "approve", label: "Approve", note: "The changes can go in as they are." },
  { vote: "changes", label: "Request changes", note: "The author should answer your comments first." },
  COMMENT,
];

type Reviewed = Pick<InboxPull, "repositoryId" | "group">;

/** What the pull request's host takes from you: on your own, GitHub takes only comments. */
export function votesOn(pull: Reviewed): Choice[] {
  if (!onGitHub(pull)) return VOTES;
  return pull.group === "yours" ? [COMMENT] : VERDICTS;
}

/** Why GitHub would refuse the review as it is; null when it wouldn't. */
function lacks(pull: Reviewed, vote: Vote | null, comments: Listed[], settles: number): string | null {
  if (!onGitHub(pull)) return null;
  if (vote === "changes" && comments.every((c) => c.thread !== undefined))
    return "GitHub takes Request changes only with a comment on the code. Write one, or pick another verdict.";
  if (vote === "comment" && comments.length + settles === 0)
    return `There is no comment to send.${votesOn(pull).length > 1 ? " Pick another verdict." : ""}`;
  return null;
}

/** A draft the sheet lists: the code it is on, when that isn't its lines whole, names it among others on its line. */
export type Listed = Omit<PostComment, "head"> & { part?: Part; head: string | null };

/** Where a comment goes: its line, or the thread it replies in (on a line, a file or the whole pull request). */
function whereOf(c: Listed): string {
  const line = c.line > 0 ? `${c.path}:${linesOf(c)}${c.removed ? " (removed)" : ""}` : c.path;
  if (c.thread === undefined) return c.part ? `${line} · ${c.part.text}` : line;
  return line ? `reply in ${line}` : "reply on the pull request";
}

/** What goes to GitHub: one review with the verdict, if any, then what stands in threads that are there already. */
function toGitHub(comments: Listed[], settles: number, vote: Vote | null): string {
  const replies = comments.filter((c) => c.thread !== undefined).length;
  const onLines = comments.length - replies;
  const after = [
    ...(replies > 0 ? [replies === 1 ? "1 reply" : `${replies} replies`] : []),
    ...(settles > 0 ? [settles === 1 ? "1 resolved thread" : `${settles} resolved threads`] : []),
  ].join(" and ");
  const verdict = vote !== "comment";
  if (onLines === 0 && !verdict) return after && `${after} ${replies + settles === 1 ? "goes" : "go"} to GitHub.`;
  const review =
    onLines === 0
      ? "Your verdict goes to GitHub"
      : `${going(onLines)} to GitHub${verdict ? " with your verdict" : ""}, as one review`;
  return `${review}${after && `, then ${after}`}.`;
}

/** How the comments go: new threads on their lines, replies in teammates' threads, or both. */
function asWhat(comments: Listed[]): string {
  const replies = comments.filter((c) => c.thread !== undefined).length;
  if (replies === 0) return "as threads on their lines";
  if (replies === comments.length) return "as replies in their threads";
  return "as threads on their lines and replies in theirs";
}

// Settled before the vote, after the comments.
const settling = (n: number) =>
  n === 1
    ? "1 thread is resolved or marked won't fix before it"
    : `${n} threads are resolved or marked won't fix before it`;
const going = (n: number) => (n === 1 ? "1 comment goes" : `${n} comments go`);
// Replies whose thread isn't shown wait above the files.
export const staying = (n: number) =>
  n === 1 ? "1 other draft stays, above the files" : `${n} other drafts stay, above the files`;

function toAzure(comments: Listed[], settles: number): string {
  const what =
    comments.length === 0
      ? "Your vote goes to Azure DevOps, with no comments."
      : `${going(comments.length)} to Azure DevOps ${asWhat(comments)}, then your vote.`;
  return settles > 0 ? `${what} ${settling(settles)}.` : what;
}

/** A thread state to post, with where its thread is, as the sheet lists it. */
export type SheetSettle = PostSettle & { where: string };

/** Where a comment's lines are after a newer push; null when they changed or are gone. */
type Landing = Newer["landings"][number];

/** The vote a sheet opens with: none, but for the only one there is, and for what is left after a verdict that is in. */
function voteFor(pull: Reviewed, voted: boolean, left: number): Vote | null {
  const [first, ...others] = votesOn(pull);
  return first && others.length === 0 ? first.vote : voted && left > 0 ? "comment" : null;
}

/** The push that stopped a Post, where each comment goes on it, and which go in the review's own text. */
type Told<C> = { push: Newer; to: Map<C, Landing>; quoted: Set<C> };

/** Where a comment goes after a newer push: "src/pay.ts:10 → 14", or that its line changed. */
export function Moved({ c, to }: { c: Listed; to: Landing }) {
  if (c.thread !== undefined) return whereOf(c);
  if (to === null)
    return (
      <>
        {whereOf(c)} · <span className="kd-post-changed">{c.end === undefined ? "line changed" : "lines changed"}</span>
      </>
    );
  if (to.path !== c.path) return `${whereOf(c)} → ${to.path}:${linesOf(to)}`;
  return to.line === c.line ? whereOf(c) : `${whereOf(c)} → ${linesOf(to)}`;
}

/** "vote, Approve": the one picked, by its label; null before one is, and for a comment, which is none. */
function named(pull: Reviewed, vote: Vote | null): string | null {
  const picked = votesOn(pull).find((v) => v.vote === vote);
  return picked && vote !== "comment" ? `${verdictWord(pull)}, ${picked.label}` : null;
}

/** What was pushed while you reviewed, and what your vote, when one goes too, would mean then. */
export function NewerNotice({ newer, vote }: { newer: Newer; vote: string | null }) {
  const n = newer.commits.length;
  // A branch reset to an earlier commit is a push that brought none.
  const what = n === 0 ? "changed the branch" : `pushed ${counted(n, "commit")}`;
  return (
    <p className="kd-post-newer" role="alert">
      <strong>Nothing was posted yet.</strong> {newer.by} {what} while you reviewed
      {n === 1 ? `: “${newer.commits[0]}”` : ""}.{vote && ` Your ${vote}, would count for it too.`}
    </p>
  );
}

/** A draft as Post sends it. */
export const toPost = ({ path, line, end, removed, text, part, thread, head }: Listed): PostComment => ({
  path,
  line,
  ...(end === undefined ? {} : { end }),
  removed,
  text,
  ...(part === undefined ? {} : { part: { from: part.from, to: part.to } }),
  ...(thread === undefined ? {} : { thread }),
  ...(thread !== undefined || head === null ? {} : { head }),
});

/** What happens to the comments that GitHub takes on no line. */
export const inItsText = (n: number) =>
  `${going(n)} in the review's own text, with the file and line: GitHub takes comments only on lines it shows among the changes.`;

/** What happens to the comments whose lines a newer push changed. */
export const onChanged = (n: number) =>
  n === 1
    ? "The comment on the changed line goes on the version you read, so its author still sees what it was about."
    : `The ${n} comments on changed lines go on the version you read, so their author still sees what they were about.`;

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** What goes out: "2 comments, 1 thread", the threads you settled counted too. */
export const whatGoes = (comments: number, threads: number) =>
  [comments > 0 ? counted(comments, "comment") : "", threads > 0 ? counted(threads, "thread") : ""]
    .filter(Boolean)
    .join(", ");

/** What the send button does: "Post 2 comments and vote", or "Post 2 comments" when they go without a verdict. */
function sendLabel(pull: Reviewed, vote: Vote | null, comments: number, threads: number): string {
  const what = whatGoes(comments, threads);
  if (vote === "comment") return `Post ${what}`.trim();
  return what ? `Post ${what} and ${verdictWord(pull)}` : `Post your ${verdictWord(pull)}`;
}

/**
 * The header's Finish review (board V-PR, decision 0035): one primary split button with how many drafts it sends and
 * its key. The button opens the sheet with no vote picked; its ▾ lists the votes, each opening it with that one.
 */
export function FinishReview(props: {
  drafts: number;
  pull: Reviewed;
  mac: boolean;
  /** Secondary where another action comes first: Overview, while files are left to read. */
  variant: "primary" | "secondary";
  onFinish: (vote: Vote | null) => void;
}) {
  const { drafts, pull, mac, variant, onFinish } = props;
  return (
    <div className="kd-finish">
      <Button variant={variant} kbd={modKey(mac, "↵", true)} onClick={() => onFinish(null)}>
        Finish review
        {drafts > 0 && (
          <span className="kd-finish-count">
            {drafts}
            <span className="kd-sr-only"> {drafts === 1 ? "draft" : "drafts"}</span>
          </span>
        )}
      </Button>
      <Menu>
        <MenuTrigger
          className="kd-button kd-finish-votes"
          data-variant={variant}
          aria-label={`Finish with a ${verdictWord(pull)}`}
        >
          ▾
        </MenuTrigger>
        {/* The menu sits inside the review, whose Esc goes back to the inbox and whose single keys act. */}
        <MenuContent
          className="kd-ctx"
          aria-label={`Your ${verdictWord(pull)}`}
          align="end"
          sideOffset={4}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {votesOn(pull).map((v) => (
            <MenuItem key={v.vote} className="kd-ctx-item" value={v.vote} onSelect={() => onFinish(v.vote)}>
              <span className="kd-ctx-label">{v.label}</span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </div>
  );
}

/**
 * Finish review, mounted while open, with `picked` the vote chosen from Finish review's ▾, if any. `comments` are the
 * drafts Post sends, as they were when it opened, and `settles` the threads you resolved or marked won't fix; `older`
 * counts the other drafts (replies in a thread not shown), which stay. Each listed draft has
 * Jump, which closes the sheet and shows it (`onJump`), and Remove, which drops it from the review (`onRemove`).
 * `unsure` is what an earlier post that was cut off left unknown. When someone pushed since you read, the first Post sends
 * nothing: the sheet shows where each comment goes now, and the next Post sends them (`seen` names the push it showed).
 * `onPosted` gets the comments and states that went out, whether or not the post finished, so they stop being drafts.
 */
export function PostSheet<C extends Listed>(props: {
  pull: Pick<InboxPull, "repositoryId" | "id" | "group">;
  picked: Vote | null;
  comments: C[];
  settles: SheetSettle[];
  older: number;
  unsure: string | null;
  /** Your verdict went out before, and only what is left of that review hasn't. */
  voted: boolean;
  /** Whether a comment is on a line GitHub doesn't show among the changes. */
  isOutside: (comment: C) => boolean;
  post: (comments: PostComment[], settles: PostSettle[], vote: Vote, seen: string | null) => Promise<PostOutcome>;
  onPosted: (posted: C[], settled: SheetSettle[]) => void;
  onJump: (to: C | SheetSettle) => void;
  onSeeChanges: (range: PushRange) => void;
  onRemove: (draft: C) => void;
  onRemoveSettle: (settle: SheetSettle) => void;
  onClose: () => void;
}) {
  const { pull, picked, comments, settles, older, unsure, voted, isOutside, post } = props;
  const { onPosted, onJump, onSeeChanges, onRemove, onRemoveSettle, onClose } = props;
  const [vote, setVote] = useState<Vote | null>(picked ?? voteFor(pull, voted, comments.length + settles.length));
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState(unsure);
  // After a partial post, only the comments that didn't go out are left to send.
  const [left, setLeft] = useState(() =>
    // GitHub takes the comments on lines as one review, and the replies after it.
    onGitHub(pull)
      ? [...comments.filter((c) => c.thread === undefined), ...comments.filter((c) => c.thread !== undefined)]
      : comments,
  );
  const [leftSettles, setLeftSettles] = useState(settles);
  // The push that stopped the last Post, and where each comment goes on it.
  const [newer, setNewer] = useState<Told<C> | null>(null);

  const late = useLate();
  const lacking = lacks(pull, vote, left, leftSettles.length);
  const send = () => {
    if (vote === null || posting || lacking !== null) return;
    setPosting(true);
    setError(null);
    post(
      left.map(toPost),
      leftSettles.map(({ thread, status }) => ({ thread, status })),
      vote,
      newer?.push.head ?? null,
    ).then(
      (outcome) => {
        setPosting(false);
        if (outcome.newer) {
          const { landings, quoted = [] } = outcome.newer;
          setNewer({
            push: outcome.newer,
            to: new Map(left.map((c, i) => [c, landings[i] ?? null])),
            quoted: new Set(left.filter((_, i) => quoted[i])),
          });
          return;
        }
        if (outcome.posted > 0 || outcome.settled > 0)
          onPosted(left.slice(0, outcome.posted), leftSettles.slice(0, outcome.settled));
        setLeft(left.slice(outcome.posted));
        setLeftSettles(leftSettles.slice(outcome.settled));
        // The verdict is there, so only what is left goes next.
        if (outcome.voted) setVote("comment");
        if (outcome.error === null) onClose();
        else {
          late(outcome);
          setError(outcome.error);
        }
      },
      (err: unknown) => {
        late(err);
        setPosting(false);
        setError(`Nothing was posted: ${errorText(err)}`);
      },
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  // The sheet sits inside the review, whose Esc goes back to the inbox and whose V marks a file viewed.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" && !posting) onClose();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
    if (newer && !posting && e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      onSeeChanges(newer.push.range);
    }
  };
  // Remove unmounts the button that had the focus: it goes to the next draft's Remove, else the vote, or
  // See what changed where the votes are gone.
  const form = useRef<HTMLFormElement>(null);
  const seeChanges = useRef<HTMLButtonElement>(null);
  const [removedAt, setRemovedAt] = useState<number | null>(null);
  useEffect(() => {
    if (removedAt === null) return;
    const rows = form.current?.querySelectorAll(".kd-post-draft") ?? [];
    const row = rows[Math.min(removedAt, rows.length - 1)];
    (
      row?.querySelector<HTMLElement>("button:last-of-type") ??
      form.current?.querySelector<HTMLElement>('[role="radio"]') ??
      seeChanges.current
    )?.focus();
    setRemovedAt(null);
  }, [removedAt]);
  // The votes go when a push stops the post, and the focus with them: it goes to what sends nothing, before S or ↵ can
  // reach the sheet without it.
  useLayoutEffect(() => {
    if (newer) seeChanges.current?.focus();
  }, [newer]);
  const remove = (c: C) => {
    setRemovedAt(left.indexOf(c));
    setLeft(left.filter((x) => x !== c));
    onRemove(c);
  };
  const removeSettle = (s: SheetSettle) => {
    setRemovedAt(left.length + leftSettles.indexOf(s));
    setLeftSettles(leftSettles.filter((x) => x !== s));
    onRemoveSettle(s);
  };
  const listed = left.length + leftSettles.length;
  return (
    <Dialog open onOpenChange={(next) => !next && !posting && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label={`Finish review of ${numberOf(pull)}`} onKeyDown={onKeyDown}>
        <form ref={form} onSubmit={submit}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">Finish review · {numberOf(pull)}</h2>
            <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            {newer ? (
              <NewerNotice newer={newer.push} vote={named(pull, vote)} />
            ) : (
              <p className="kd-sheet-note">Nothing goes to {hostOf(pull)} until you post.</p>
            )}
            {listed > 0 && (
              <>
                <span className="kd-sheet-label" id="kd-post-drafts">
                  {newer && left.length > 0
                    ? `Where your ${counted(left.length, "comment")} ${left.length === 1 ? "goes" : "go"} now`
                    : counted(listed, "draft")}
                </span>
                <ul className="kd-post-drafts" aria-labelledby="kd-post-drafts">
                  {left.map((c) => (
                    <Draft
                      key={`${c.thread}:${c.path}:${placeKey(c)}:${c.text}`}
                      where={newer ? <Moved c={c} to={newer.to.get(c) ?? null} /> : whereOf(c)}
                      text={c.text}
                      busy={posting}
                      onJump={() => onJump(c)}
                      onRemove={() => remove(c)}
                    />
                  ))}
                  {leftSettles.map((s) => (
                    <Draft
                      key={s.thread}
                      where={`Thread on ${s.where}`}
                      text={s.status === "fixed" ? "Resolve this thread" : "Mark this thread won't fix"}
                      busy={posting}
                      onJump={() => onJump(s)}
                      onRemove={() => removeSettle(s)}
                    />
                  ))}
                </ul>
              </>
            )}
            {!newer && (
              <ToPost
                pull={pull}
                comments={left}
                settles={leftSettles.length}
                older={older}
                vote={vote}
                onVote={setVote}
              />
            )}
            <Notes left={left} newer={newer} isOutside={isOutside} voted={voted && listed > 0} />
            {lacking && !error && <p className="kd-sheet-note">{lacking}</p>}
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer className="kd-sheet-actions">
            {newer && (
              <Button
                ref={seeChanges}
                variant="secondary"
                kbd="S"
                disabled={posting}
                onClick={() => onSeeChanges(newer.push.range)}
              >
                See what changed
              </Button>
            )}
            <Button
              variant="primary"
              type="submit"
              kbd={modKey(isMac(), "↵")}
              disabled={vote === null || posting || lacking !== null}
            >
              {posting ? "Posting…" : sendLabel(pull, vote, left.length, leftSettles.length)}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What the sheet has to say of single comments: the ones on lines that changed or that GitHub doesn't show. */
function Notes<C extends Listed>(props: {
  left: C[];
  newer: Told<C> | null;
  isOutside: (comment: C) => boolean;
  voted: boolean;
}) {
  const { left, newer, isOutside, voted } = props;
  const onCode = left.filter((c) => c.thread === undefined);
  const quoted = onCode.filter((c) => (newer ? newer.quoted.has(c) : isOutside(c)));
  const changed = newer ? onCode.filter((c) => newer.to.get(c) === null && !newer.quoted.has(c)) : [];
  return (
    <>
      {changed.length > 0 && <p className="kd-sheet-note">{onChanged(changed.length)}</p>}
      {quoted.length > 0 && <p className="kd-sheet-note">{inItsText(quoted.length)}</p>}
      {voted && (
        <p className="kd-sheet-note">Your verdict is on GitHub already. Comment sends what is left without one.</p>
      )}
    </>
  );
}

/** What Post sends, and the vote to pick. */
function ToPost(props: {
  pull: Reviewed;
  comments: Listed[];
  settles: number;
  older: number;
  vote: Vote | null;
  onVote: (vote: Vote | null) => void;
}) {
  const { pull, comments, settles, older, vote, onVote } = props;
  const choices = votesOn(pull);
  return (
    <>
      <p className="kd-sheet-note">
        {onGitHub(pull) ? toGitHub(comments, settles, vote) : toAzure(comments, settles)}
        {older > 0 && ` ${staying(older)}.`}
      </p>
      <span className="kd-sheet-label" id="kd-post-vote">
        Your {verdictWord(pull)}
      </span>
      <RadioGroup
        className="kd-post-votes"
        aria-labelledby="kd-post-vote"
        value={vote ?? ""}
        onValueChange={(v) => onVote(choices.find((o) => o.vote === v)?.vote ?? null)}
      >
        {choices.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.vote} className="kd-post-vote">
            <Radio value={o.vote} className="kd-post-radio" />
            <span>
              <span className="kd-post-vote-label">{o.label}</span>
              <span className="kd-sheet-note">{o.note}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </>
  );
}

/** One draft in Finish review: where it goes and what it says on one line, then Jump and Remove. */
function Draft(props: { where: ReactNode; text: string; busy: boolean; onJump: () => void; onRemove: () => void }) {
  const { where, text, busy, onJump, onRemove } = props;
  return (
    <li className="kd-post-draft">
      <span className="kd-post-draft-text">
        <span className="kd-post-where">{where}</span>
        <span className="kd-post-draft-said">{text}</span>
      </span>
      <Button variant="quiet" disabled={busy} onClick={onJump}>
        Jump
      </Button>
      <Button variant="quiet" disabled={busy} onClick={onRemove}>
        Remove
      </Button>
    </li>
  );
}
