import type { FirstReadState, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { linesOf } from "../review/comments.js";
import { isGenerated } from "../review/generated.js";
import { Part } from "./About.js";
import type { PullDraft } from "./drafts.js";
import type { Pushed } from "./pushed.js";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The files to read, biggest first: where to start while no read of Claude's gives an order. */
export const biggestFirst = (files: FileDiff[]): FileDiff[] =>
  files.filter((f) => !isGenerated(f)).sort((a, b) => b.added + b.removed - a.added - a.removed);

/** Where the review stands, across the top of Overview, with the one thing it offers. */
function StateNote(props: { tone?: "error" | "done" | "new"; title: string; action?: ReactNode; children: ReactNode }) {
  const { tone, title, action, children } = props;
  return (
    <div className="kd-overview-state" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      <div>
        <b>{title}</b>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}

/** Why there is no walkthrough yet, and Read again once Claude's read failed. */
export function NoReadNote(props: {
  read: Exclude<FirstReadState, { state: "read" }> | null;
  /** Has Claude read it again; undefined where nothing can. */
  onReadAgain: (() => Promise<void>) | undefined;
}) {
  const { read, onReadAgain } = props;
  const chips = useKeys();
  const [refused, setRefused] = useState<string | null>(null);
  if (read?.state === "failed")
    return (
      <StateNote
        tone="error"
        title="Claude didn't finish reading"
        action={
          onReadAgain && (
            <Button
              variant="secondary"
              kbd={chips("pull.reply")}
              data-read-again=""
              onClick={() => {
                setRefused(null);
                onReadAgain().catch((err: unknown) => setRefused(errorText(err)));
              }}
            >
              Read again
            </Button>
          )
        }
      >
        {read.error} There is no walkthrough and no time estimate; the rest of the review works as usual.
        {refused && ` It couldn't be read again: ${refused}`}
      </StateNote>
    );
  if (read === null)
    return <StateNote title="Claude hasn't read this push">You can start on the files, biggest first.</StateNote>;
  return (
    <StateNote title={read.state === "reading" ? "Claude is reading this pull request" : "Claude reads this soon"}>
      {read.state === "queued" && "It reads one pull request at a time. "}
      The walkthrough appears here when it's done. You can start on the files now.
    </StateNote>
  );
}

/** "step 4", "steps 2 and 4", "steps 1, 2 and 4". */
const stepsIn = (nos: number[]) =>
  nos.length === 1 ? `step ${nos[0]}` : `steps ${nos.slice(0, -1).join(", ")} and ${nos.at(-1)}`;

/** What was pushed since you looked, which steps it touches (null until that is known), and the way to only that. */
export function PushedNote(props: {
  pushed: Pushed;
  steps: Step[] | null;
  changed: ReadonlySet<Step> | null;
  onNew: () => void;
}) {
  const { pushed, steps, changed, onNew } = props;
  const chips = useKeys();
  const { size } = pushed.paths;
  const touched = (steps ?? []).flatMap((s, i) => (changed?.has(s) ? [i + 1] : []));
  return (
    <StateNote
      tone="new"
      title={pushed.title}
      action={
        <Button variant="secondary" kbd={chips("pull.onlyNew")} data-show-new="" onClick={onNew}>
          Show only what's new
        </Button>
      }
    >
      {size === 1 ? "1 file changed." : `${size} files changed.`}
      {steps &&
        changed &&
        (touched.length > 0 ? ` Look at ${stepsIn(touched)} again.` : " No step is about what changed.")}
    </StateNote>
  );
}

/** The files biggest first, for a pull request Claude hasn't read. */
export function BiggestFiles(props: { files: FileDiff[]; at: number; onShow: (path: string) => void }) {
  const { files, at, onShow } = props;
  if (files.length === 0) return null;
  return (
    <Part name="Files, biggest first">
      <ul className="kd-overview-files">
        {files.map((f, i) => (
          <li key={f.path}>
            <button type="button" aria-current={i === at || undefined} title={f.path} onClick={() => onShow(f.path)}>
              <code>{nameOf(f.path)}</code>
              <span className="kd-pull-counts">
                <span data-kind="add">+{f.added}</span>
                <span data-kind="del">−{f.removed}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** Every file is viewed: what is left is your comments and the vote, by its `word`, and nothing goes out before Finish review. */
export function FinishedNote({ drafts, voted, word }: { drafts: number; voted: boolean; word: string }) {
  return (
    <StateNote tone="done" title="You've viewed every file">
      {drafts > 0 && `Your ${drafts === 1 ? "comment isn't" : "comments aren't"} posted yet. `}
      {drafts > 0 && `Read ${drafts === 1 ? "it" : "them"} through, then finish the review.`}
      {drafts === 0 &&
        (voted ? `Your ${word} is in, and you have no comments to post.` : `Choose a ${word} to finish.`)}
    </StateNote>
  );
}

/** Your drafts, to read through before Finish review posts them. */
export function DraftList({ drafts, onJump }: { drafts: PullDraft[]; onJump: (draft: PullDraft) => void }) {
  return (
    <Part name={drafts.length === 1 ? "Your comment" : `Your ${drafts.length} comments`}>
      <ul className="kd-overview-drafts">
        {drafts.map((d) => (
          <li key={`${d.path}:${d.line}:${d.removed}:${d.text}`}>
            <button type="button" title={d.path} onClick={() => onJump(d)}>
              <code>
                {nameOf(d.path)}:{linesOf(d)}
              </code>
              <span>{d.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}
