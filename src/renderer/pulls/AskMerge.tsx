// The merge dialog of the host a pull request is on.

import type { PullsBridge } from "../../shared/ipc.js";
import { GitHubMerge } from "./GitHubMerge.js";
import { onGitHub } from "./host.js";
import { MergeDialog } from "./MergeDialog.js";
import type { Frame } from "./MergeFrame.js";

/** The bridge's `moonvane.pulls.merge`: asked only by a dialog's button. */
export type Merge = PullsBridge["merge"];

/**
 * `onSent`: the host took it, and only the next read says more. Not for the merge queue: its row says how it stands
 * there, and one that is thrown out can go back at the same commit. Nor for one GitHub is still at: its row says so
 * until main knows how it went.
 */
export function AskMerge({ merge, onSent, ...frame }: Frame & { merge: Merge; onSent: () => void }) {
  const send = async (ask: Parameters<Merge>[1]) => {
    const state = await merge(frame.pull, ask);
    if (!("way" in ask && (ask.way === null || state === "merging"))) onSent();
    return state;
  };
  return onGitHub(frame.pull) ? <GitHubMerge {...frame} merge={send} /> : <MergeDialog {...frame} merge={send} />;
}
