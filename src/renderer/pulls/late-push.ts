// What someone else pushed to your own pull request after it was approved (issue 1859): See the push shows it, and which of it you
// have seen is kept in the page's own storage since the host doesn't know.

import type { InboxPull, LatePush, PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { errorText } from "../error-text.js";
import { isGenerated } from "../review/generated.js";
import { readLists, writeList } from "../review/kept.js";
import { isViewed, type Viewed } from "../review/viewed.js";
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

/** Keeps that you have seen what was pushed; `onError` gets why it couldn't. */
function keepSeen(pull: InboxPull, late: LatePush, onError: (why: string) => void): void {
  try {
    writeList(STORE, isText, keyOf(pull), [late.head]);
  } catch (err) {
    onError(`Couldn't keep that you have seen this push: ${errorText(err)}`);
    return;
  }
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
 * compare isn't known yet, so there is nothing to read. `trouble`: what went wrong, in words, also what `onTrouble` is
 * told unless something went wrong before. `onShown` keeps that you saw it, once Files has what was asked for.
 */
export function useSeePush(props: {
  pull: InboxPull;
  asked: Asked | null | undefined;
  iterations: (pull: PullKey) => Promise<PullIteration[]>;
  setRange: (range: PushRange | null) => void;
}): { finding: boolean; trouble: string | null; onShown: () => void; onTrouble: (why: string) => void } {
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
    keepSeen(pull, late, setTrouble);
  };
  return { finding: state === "finding", trouble, onShown, onTrouble: (why) => setTrouble((was) => was ?? why) };
}

/** Counts the push as seen once Files is the tab `shown` and its changes are `read`. */
export function useSeen({ onShown }: ReturnType<typeof useSeePush>, shown: YourTab, read: string): void {
  useEffect(() => {
    if (shown === "files" && read === "ready") onShown();
  });
}

type Pushes = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: PullIteration[] };
/** What Files shows: the pushes compared, null for every change, with its files and which of them you marked viewed. */
type InFiles = { range: PushRange | null; files: FileDiff[]; viewed: Viewed };
/** `onFiles`: Files is the tab shown. `stale`: its files are still those of the pushes compared before. */
type Files = InFiles & { onFiles: boolean; active: boolean; state: "loading" | "ready" | "error"; stale: boolean };

/**
 * Whether `shown` has had you read what was pushed: a comparison that begins at the approved push or before it, or among
 * every change, where nothing says which are new, each file it changed marked viewed.
 */
function hasRead(late: LatePush, head: string | null, pushes: PullIteration[], shown: InFiles): boolean {
  const { range, files, viewed } = shown;
  const since = pushes.findLast((p) => p.head === late.since)?.id;
  const last = pushes.at(-1)?.id;
  // A list from before the latest push would leave that one out.
  if (since === undefined || last === undefined || !pushes.some((p) => p.head === head)) return false;
  // Their last commit needn't be the last of its push.
  const theirs = pushes.find((p) => p.id > since && p.head === late.head)?.id ?? last;
  // From 0, the target branch, it is every change again.
  if (range && range.from > 0) return range.from <= since && range.to >= theirs;
  if (range && range.to < theirs) return false;
  const paths = new Set(pushes.filter((p) => p.id > since && p.id <= theirs).flatMap((p) => p.paths));
  // One it put back as the target has it isn't among the files, and only a comparison shows that.
  if ([...paths].some((path) => !files.some((f) => f.path === path))) return false;
  const changed = files.filter((f) => paths.has(f.path) && !isGenerated(f));
  return changed.length > 0 && changed.every((f) => isViewed(viewed, f));
}

/**
 * Counts what was pushed after the approval as seen once you have read it another way than with See the push (issue 2261).
 * Nothing counts while Files isn't what you see, or its changes aren't read.
 */
export function useReadPush(pull: InboxPull, pushes: Pushes, shown: Files, onError: (why: string) => void): void {
  const late = pull.group === "yours" ? pushedLate(pull) : null;
  const sees = shown.active && shown.onFiles && shown.state === "ready" && !shown.stale;
  const read = late !== null && sees && pushes.state === "ready" && hasRead(late, pull.head, pushes.value, shown);
  const unknown = late !== null && sees && pushes.state === "error" ? pushes.message : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: kept once for each push read, not for each sync's new `pull`.
  useEffect(() => {
    if (read && late) keepSeen(pull, late, onError);
  }, [read, late?.head]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: said once for each failure.
  useEffect(() => {
    if (unknown !== null) onError(`Couldn't read the pushes, so reading them here doesn't count as seen: ${unknown}`);
  }, [unknown]);
}
