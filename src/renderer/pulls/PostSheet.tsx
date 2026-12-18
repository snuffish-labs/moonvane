// Post (plan M3 slice 3, T3): your draft comments on a teammate's pull request and your vote, sent to Azure DevOps in
// one go. Nothing reaches Azure DevOps before Post, and no vote is picked for you.

import type { PostComment, PostOutcome, PostSettle, PostVote } from "@kladler/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { isMac, modKey } from "../keys.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The votes, in Azure DevOps' words, from the kindest. */
export const VOTES: { vote: PostVote; label: string; note: string }[] = [
  { vote: "approve", label: "Approve", note: "The changes can go in as they are." },
  { vote: "suggestions", label: "Approve with suggestions", note: "They can go in; your comments are worth a look." },
  { vote: "wait", label: "Wait for author", note: "The author should answer your comments first." },
  { vote: "reject", label: "Reject", note: "These changes shouldn't go in." },
];

/** Where a comment goes: its line, or the thread it replies in (on a line, a file or the whole pull request). */
function whereOf(c: PostComment): string {
  const line = c.line > 0 ? `${c.path}:${c.line}${c.removed ? " (removed)" : ""}` : c.path;
  if (c.thread === undefined) return line;
  return line ? `reply in ${line}` : "reply on the pull request";
}

/** How the comments go: new threads on their lines, replies in teammates' threads, or both. */
function asWhat(comments: PostComment[]): string {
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
// Drafts from an earlier push, and replies whose thread isn't shown, wait above the files.
const staying = (n: number) =>
  n === 1 ? "1 other draft stays, above the files" : `${n} other drafts stay, above the files`;

/** A thread state to post, with where its thread is, as the sheet lists it. */
export type SheetSettle = PostSettle & { where: string };

/**
 * Mounted while open, with `picked` the vote chosen in the review's header, if any. `comments` are the drafts Post sends, as they were when it opened, and `settles` the threads you
 * resolved or marked won't fix; `older` counts the other drafts (from an earlier push, or replies in a thread not
 * shown), which stay. `onPosted` gets the comments and states that went out, whether or not the post finished, so
 * they stop being drafts.
 */
export function PostSheet<C extends PostComment>(props: {
  pull: { id: number; title: string };
  picked: PostVote | null;
  comments: C[];
  settles: SheetSettle[];
  older: number;
  post: (comments: PostComment[], settles: PostSettle[], vote: PostVote) => Promise<PostOutcome>;
  onPosted: (posted: C[], settled: SheetSettle[]) => void;
  onClose: () => void;
}) {
  const { pull, picked, comments, settles, older, post, onPosted, onClose } = props;
  const [vote, setVote] = useState<PostVote | null>(picked);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After a partial post, only the comments that didn't go out are left to send.
  const [left, setLeft] = useState(comments);
  const [leftSettles, setLeftSettles] = useState(settles);

  const send = () => {
    if (vote === null || posting) return;
    setPosting(true);
    setError(null);
    post(
      left.map(({ path, line, removed, text, thread }) => ({
        path,
        line,
        removed,
        text,
        ...(thread === undefined ? {} : { thread }),
      })),
      leftSettles.map(({ thread, status }) => ({ thread, status })),
      vote,
    ).then(
      (outcome) => {
        setPosting(false);
        if (outcome.posted > 0 || outcome.settled > 0)
          onPosted(left.slice(0, outcome.posted), leftSettles.slice(0, outcome.settled));
        setLeft(left.slice(outcome.posted));
        setLeftSettles(leftSettles.slice(outcome.settled));
        if (outcome.error === null) onClose();
        else setError(outcome.error);
      },
      (err: unknown) => {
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
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !posting && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label={`Post your review of !${pull.id}`} onKeyDown={onKeyDown}>
        <form onSubmit={submit}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">
              Post your review of !{pull.id} {pull.title}
            </h2>
            <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            <p className="kd-sheet-note">
              {left.length === 0
                ? "Your vote goes to Azure DevOps, with no comments."
                : `${going(left.length)} to Azure DevOps ${asWhat(left)}, then your vote.`}
              {leftSettles.length > 0 && ` ${settling(leftSettles.length)}.`}
              {older > 0 && ` ${staying(older)}.`}
            </p>
            {left.length + leftSettles.length > 0 && (
              <ul className="kd-post-comments">
                {left.map((c) => (
                  <li key={`${c.thread}:${c.path}:${c.line}:${c.removed}:${c.text}`}>
                    <code className="kd-post-where">{whereOf(c)}</code> {c.text}
                  </li>
                ))}
                {leftSettles.map((s) => (
                  <li key={s.thread}>
                    <code className="kd-post-where">{s.where}</code>{" "}
                    {s.status === "fixed" ? "Resolve this thread" : "Mark this thread won't fix"}
                  </li>
                ))}
              </ul>
            )}
            <span className="kd-sheet-label" id="kd-post-vote">
              Your vote
            </span>
            <RadioGroup
              className="kd-post-votes"
              aria-labelledby="kd-post-vote"
              value={vote ?? ""}
              onValueChange={(v) => setVote(VOTES.find((o) => o.vote === v)?.vote ?? null)}
            >
              {VOTES.map((o) => (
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
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer className="kd-sheet-actions">
            <Button variant="primary" type="submit" kbd={modKey(isMac(), "↵")} disabled={vote === null || posting}>
              {posting ? "Posting…" : "Post"}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
