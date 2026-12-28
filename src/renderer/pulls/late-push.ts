// What someone else pushed to your own pull request after it was approved (issue 1859): See the push shows it, and which of it you
// have seen is kept in the page's own storage since the host doesn't know.

import type { InboxPull, LatePush, PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { errorText } from "../error-text.js";
import { readLists, writeList } from "../review/kept.js";
import type { PullKey } from "../window/came-from.js";
import type { Asked } from "./asked.js";
import type { BothInbox } from "./host.js";
import type { YourTab } from "./left.js";
import { keyOf, pushedLate } from "./next.js";

const STORE = "moonvane.pushesSeen";
const isText = (v: unknown): v is string => typeof v === "string";

const listeners = new Set<() => void>();
function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Keeps that you have seen what was pushed. Throws when the page's storage refuses it. */
function markSeen(pull: InboxPull, late: LatePush): void {
  writeList(STORE, isText, keyOf(pull), [late.head]);
  for (const tell of listeners) tell();
}

/** The last commit of someone else's that you saw, by pull request. */
function seenPushes(): Record<string, string[]> {
  try {
    return readLists(STORE, isText);
  } catch (err) {
    // Then each shows as not seen, which only asks you to look again.
    console.warn(`Couldn't read which pushes you have seen: ${errorText(err)}`);
    return {};
  }
}

/** The inbox without the pushes you have seen, so nothing else has to know of them. */
export function useUnseen(inbox: BothInbox): BothInbox {
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(STORE));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `kept` is what `seenPushes` reads.
  return useMemo(() => {
    if (inbox.state !== "synced") return inbox;
    const seen = seenPushes();
    const pulls = inbox.pulls.map((pull) => {
      const { late, ...rest } = pull;
      return late && !("error" in late) && seen[keyOf(pull)]?.[0] === late.head ? rest : pull;
    });
    return { ...inbox, pulls };
  }, [inbox, kept]);
}

/** The pushes since the approved commit up to the latest; null when the list lacks one of the two. */
function rangeSince(pushes: PullIteration[], { since }: LatePush, head: string | null): PushRange | null {
  const from = pushes.findLast((p) => p.head === since)?.id;
  const to = pushes.at(-1)?.id;
  // A list from before the latest push would leave that one out.
  if (from === undefined || to === undefined || !pushes.some((p) => p.head === head)) return null;
  return from < to ? { from, to } : null;
}

/** Whether See the push opened the page. */
export const asksPush = (asked: Asked | null | undefined) => asked != null && "part" in asked && asked.part === "new";

/**
 * Has Files show what was pushed since the approval, once, when See the push `asked` for it. `finding`: which pushes to
 * compare isn't known yet, so there is nothing to read. `trouble`: what went wrong, in words. `onShown` keeps that you
 * saw it, once Files has what was asked for.
 */
export function useSeePush(props: {
  pull: InboxPull;
  asked: Asked | null | undefined;
  iterations: (pull: PullKey) => Promise<PullIteration[]>;
  setRange: (range: PushRange | null) => void;
}): { finding: boolean; trouble: string | null; onShown: () => void } {
  const { pull, asked, iterations, setRange } = props;
  // As it was when it was asked for: it leaves the pull request once it is seen.
  const [late] = useState(() => (asksPush(asked) ? pushedLate(pull) : null));
  const [state, setState] = useState<"finding" | "showing" | "done">(late ? "finding" : "done");
  const [trouble, setTrouble] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is asked for once, as the page opens.
  useEffect(() => {
    if (!late) return;
    let current = true;
    const show = (range: PushRange | null, why: string) => {
      if (!current) return;
      setRange(range);
      setTrouble(range ? null : `${why}, so this is every change.`);
      setState("showing");
    };
    const { organization, repositoryId, id, head } = pull;
    iterations({ organization, repositoryId, id }).then(
      (pushes) => show(rangeSince(pushes, late, head), "Couldn't find the push that was approved"),
      (err: unknown) => show(null, `Couldn't read what was pushed: ${errorText(err)}`),
    );
    return () => {
      current = false;
    };
  }, []);
  const onShown = () => {
    if (state !== "showing" || !late) return;
    setState("done");
    try {
      markSeen(pull, late);
    } catch (err) {
      setTrouble(`Couldn't keep that you have seen this push: ${errorText(err)}`);
    }
  };
  return { finding: state === "finding", trouble, onShown };
}

/** Counts the push as seen once Files is the tab `shown` and its changes are `read`. */
export function useSeen({ onShown }: ReturnType<typeof useSeePush>, shown: YourTab, read: string): void {
  useEffect(() => {
    if (shown === "files" && read === "ready") onShown();
  });
}
