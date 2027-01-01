import type { InboxPull, PullIteration, PullThread, PushRange } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { useEffect, useState } from "react";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import type { Chips } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { PUSHES } from "../review/panels.js";
import { hostOf } from "./host.js";
import { lastRange } from "./Iterations.js";
import type { YourTab } from "./left.js";
import { keyOf } from "./next.js";
import { type Loading, PushesTab } from "./PullReview.js";

/** The tab's keys at the foot (board F-Author-iterations), once there are pushes to compare. */
export const pushHints = (count: number | null, chips: Chips): readonly KeyHint[] =>
  count
    ? [
        [["J", "K"], "move"],
        [["F"], "from"],
        [["T"], "to"],
        [["↵"], "Files"],
        [[chips("pull.everyChange")], "all changes"],
      ]
    : [];

/**
 * Your pull request's pushes, with yours by "You". They take several requests, so they are read once a tab that needs them is `open`,
 * and again there only after a push or a read that failed. An open tab keeps the list, and what you picked in it, while it
 * is read again; one that opens later starts from the new list.
 */
export function usePushes(
  read: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullIteration[]>,
  pull: InboxPull,
  open: YourTab | false,
): { loaded: Loading<PullIteration[]>; count: number | null } {
  const { organization, repositoryId, id } = pull;
  const key = `${keyOf(pull)}@${pull.head}`;
  const [had, setHad] = useState<{ key: string; pushes: PullIteration[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const has = had?.key === key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again for another key, not for each sync's new `pull`.
  useEffect(() => {
    setFailed(null);
    if (has) return;
    if (!open) {
      setHad(null);
      return;
    }
    let current = true;
    read({ organization, repositoryId, id }).then(
      (pushes) => current && setHad({ key, pushes }),
      (err: unknown) => current && setFailed(errorText(err)),
    );
    return () => {
      current = false;
    };
  }, [open, has, key]);
  if (failed !== null) return { loaded: { state: "error", message: failed }, count: null };
  if (!had) return { loaded: { state: "loading" }, count: null };
  const byYou = (p: PullIteration) => (p.authorId === pull.author.id ? { ...p, author: "You" } : p);
  return { loaded: { state: "ready", value: had.pushes.map(byYou) }, count: had.pushes.length };
}

/** The Iterations tab of your own pull request (board F-Author-iterations): a review's, without Claude's read of a push. */
export function YourPushes(props: {
  pull: InboxPull;
  pushes: Loading<PullIteration[]>;
  now: number;
  threads: PullThread[];
  changes: (range: PushRange) => Promise<FileDiff[]>;
  onOpen: (range: PushRange | null) => void;
  wrap: boolean;
}) {
  const { pull, pushes, ...rest } = props;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a tab's page has no element of its own.
    <div className="kd-yours-pushes" role="tabpanel" aria-label="Iterations">
      <PushesTab
        {...rest}
        pushes={pushes}
        host={hostOf(pull)}
        target={pull.target}
        pushRead={null}
        start={pushes.state === "ready" ? lastRange(pushes.value) : null}
        panel={PUSHES}
        help="yours.pushes"
      />
    </div>
  );
}
