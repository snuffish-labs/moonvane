// The dialog that asks before your own draft is marked ready for review (decision 2915; board *PL-mark-ready*): what stands
// behind it, who is asked, and the only button that sends it.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { toAsk } from "./detail.js";
import { numberOf, onGitHub } from "./host.js";
import { type Frame, listed, MergeFrame } from "./MergeFrame.js";
import { count, type Reason, voters } from "./next.js";
import type { LeftHere, YoursActions } from "./YourPull.js";

/** Who is asked and who sees it, in the host's own way. */
function changesOf(pull: InboxPull): string {
  if (onGitHub(pull))
    return "GitHub asks its code owners for a review, where it has any, and everyone sees that it is ready.";
  const who = toAsk(pull);
  if (who.length === 0)
    return `Everyone sees in Azure DevOps that it is ready. ${voters(pull).length === 0 ? "Nobody is a reviewer on it yet." : "Its reviewers have voted already."}`;
  return `Azure DevOps asks ${listed(who)} for a review, and everyone sees that it is ready.`;
}

/** What a session's folder still has that reviewers won't see. */
function leftWords({ commits, files }: LeftHere): string {
  const parts = [
    commits > 0 && `${count(commits, "commit")} not pushed`,
    files > 0 && `${count(files, "changed file")} not committed`,
  ].filter(Boolean);
  return `On this computer: ${parts.join(", ")}`;
}

function Pushed({ left }: { left: LeftHere | { error: string } | null }) {
  if (left === null) return null;
  if ("error" in left)
    return (
      <li>
        <X size={14} aria-hidden="true" />
        Couldn't tell whether everything is pushed: {left.error}
      </li>
    );
  if (left.commits + left.files === 0)
    return (
      <li>
        <Check size={14} aria-hidden="true" />
        Everything in the branch is pushed
      </li>
    );
  return (
    <li>
      <StatusRing state="waiting" size={14} />
      {leftWords(left)}
    </li>
  );
}

/** `reason`: what is in its way, which doesn't keep it from being marked ready. */
export function MarkReady(
  props: Omit<Frame, "pull" | "onSeePush"> & {
    pull: InboxPull;
    reason: Reason | null;
    onSent: () => void;
  } & Pick<YoursActions, "markReady" | "leftHere">,
) {
  const { reason, onSent, markReady, leftHere, ...frame } = props;
  // As it was when it opened, like the frame's.
  const [pull] = useState(props.pull);
  const [left, setLeft] = useState<LeftHere | { error: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, as the dialog opens.
  useEffect(() => {
    let current = true;
    leftHere(pull).then(
      (found) => current && setLeft(found),
      (err: unknown) => current && setLeft({ error: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, []);
  // A push after an approval, and whether it merges, are for the merge to say.
  const { late: _late, ...shown } = pull;
  return (
    <MergeFrame
      {...frame}
      pull={{ ...shown, conflicts: null }}
      onSeePush={() => undefined}
      title={`Mark ${numberOf(pull)} ready for review?`}
      action="Mark ready"
      busyAction="Marking ready…"
      changes={changesOf(pull)}
      lines={
        <>
          {reason && (
            <li>
              {reason.tone === "error" ? <X size={14} aria-hidden="true" /> : <StatusRing state="idle" size={14} />}
              {reason.text}
            </li>
          )}
          <Pushed left={left} />
        </>
      }
      send={async () => {
        await markReady(pull);
        onSent();
        return undefined;
      }}
    />
  );
}
