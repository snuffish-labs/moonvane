// Merging your own pull request on GitHub (plan GH7, decision 0061), or putting it in its target's merge queue.

import type { GitHubMergeAsk } from "@moonvane/github/protocol";
import type { MergeWay } from "@moonvane/pulls/protocol";
import { useState } from "react";
import { Choice, type Frame, type Merged, MergeFrame } from "./MergeFrame.js";

/** The ways to merge, close to GitHub's words. */
const WAYS: readonly { value: MergeWay; label: string }[] = [
  { value: "squash", label: "Squash and merge" },
  { value: "merge", label: "Merge with a merge commit" },
  { value: "rebase", label: "Rebase and merge" },
];

type Props = Frame & { merge: (ask: GitHubMergeAsk) => Promise<Merged> };

export function GitHubMerge(props: Props) {
  // As it was when the dialog opened, also when it is queued behind it.
  const [queued] = useState(Boolean(props.pull.merging?.queue));
  return queued ? <Queue {...props} /> : <Direct {...props} />;
}

function Queue({ merge, ...frame }: Props) {
  const [{ id, target, head }] = useState(frame.pull);
  return (
    <MergeFrame
      {...frame}
      title={`Put #${id} in the queue for ${target}?`}
      action="Put in the queue"
      busyAction="Putting it in…"
      changes={`This changes ${target} on GitHub once it is through, and everyone sees it.`}
      stillMerging={`GitHub is still putting #${id} in the queue. Its row says when it is there.`}
      send={() => merge({ head, way: null, deleteBranch: false })}
    >
      {() => (
        <p className="kd-merge-lines">
          {target} has a merge queue. GitHub tests it there with what is ahead of it, then merges it.
        </p>
      )}
    </MergeFrame>
  );
}

function Direct({ merge, ...frame }: Props) {
  const [{ id, target, head, source, fork, merging }] = useState(frame.pull);
  const [way, setWay] = useState(merging?.first ?? "merge");
  const [deleteBranch, setDeleteBranch] = useState(true);
  // GitHub leaves a fork's branches alone, and so does this.
  const itself = merging?.deletesBranch === true && fork === undefined;
  const canDelete = !itself && fork === undefined;
  return (
    <MergeFrame
      {...frame}
      title={`Merge #${id} into ${target}?`}
      action={{ name: "Ways to merge", all: WAYS.filter((w) => merging?.ways.includes(w.value)), way, onWay: setWay }}
      busyAction="Merging…"
      changes={`This changes ${target} on GitHub, and everyone sees it.${itself ? ` GitHub then deletes the branch ${source}.` : ""}`}
      stillMerging={`GitHub has taken the merge and is still merging. #${id} leaves the list when it is done.${canDelete && deleteBranch ? ` The branch ${source} isn't deleted.` : ""}`}
      send={() => merge({ head, way, deleteBranch: canDelete && deleteBranch })}
    >
      {(busy) => (
        <div className="kd-merge-lines">
          {canDelete && (
            <Choice on={deleteBranch} set={setDeleteBranch} busy={busy}>
              Delete the branch {source}
            </Choice>
          )}
        </div>
      )}
    </MergeFrame>
  );
}
