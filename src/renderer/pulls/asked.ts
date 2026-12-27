// What a review was asked to show as it opens from the list (issue 1219): only the pushes since your review, or all.

import type { PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef, useState } from "react";
import type { LinkPlace } from "../window/came-from.js";
import { pushedSince } from "./pushed.js";
import type { ReviewTab } from "./Threads.js";

export type Part = "new" | "whole";
/** One ask: a new object each time, so asking for the same again counts. */
export type Asked = { part: Part } | { place: LinkPlace };

/** The tab that shows it: only Files can leave pushes out, and a review opens on Overview otherwise, or as it was `left`. */
export function tabFor(asked: Asked | null, left: ReviewTab | null = null): ReviewTab {
  if (asked && "place" in asked) return "thread" in asked.place ? "threads" : "files";
  if (asked) return asked.part === "new" ? "files" : "overview";
  return left ?? "overview";
}

type Pushes = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: PullIteration[] };

/** The pushes since your vote, as the button says, not since this window first showed it; or why they aren't known. */
function whatIsNew(pushes: Pushes): { range: PushRange | null; why: string | null } {
  if (pushes.state === "error")
    return { range: null, why: `Couldn't find what's new since your review: ${pushes.message}` };
  const since = pushes.state === "ready" ? pushedSince(pushes.value, null) : null;
  return since
    ? { range: since.range, why: null }
    : { range: null, why: "Couldn't find the push you reviewed, so this is every change." };
}

/** What an ask that isn't done waits for. */
function waitWords(part: Part, writing: boolean): string {
  if (!writing) return "Looking for what's new since your review…";
  return `${part === "new" ? "What's new shows" : "Every change shows"} once you are done with your comment.`;
}

/**
 * Does what was asked, once. `show` gets the pushes to compare, or null for every change, and `onError` why it can't
 * tell what is new. Answers what it waits for, in words; null when it waits for nothing.
 */
export function useAsked(props: {
  asked: Asked | null;
  /** The pushes as last read, and the push they were read at. */
  pushes: Pushes & { key: string };
  /** The push the pull request is at now: until those are read, the ones before it can't say what is new. */
  push: string;
  /** Reads the pushes again. */
  readAgain: () => void;
  /** The boxes a comment is being written in, null when closed: showing other changes would take them away. */
  boxes: readonly unknown[];
  show: (range: PushRange | null) => void;
  onError: (why: string) => void;
}): string | null {
  const { pushes, push, readAgain, boxes, show, onError } = props;
  const asked = props.asked && "part" in props.asked ? props.asked : null;
  const [done, setDone] = useState<Asked | null>(null);
  const met = useRef<Asked | null>(null);
  const findsNew = asked?.part === "new";
  const loading = findsNew && (pushes.state === "loading" || pushes.key !== push);
  const writing = boxes.some((b) => b !== null);
  useEffect(() => {
    if (asked === null || done === asked) return;
    const first = met.current !== asked;
    met.current = asked;
    // A read that failed before this was asked may work now.
    if (first && findsNew && pushes.state === "error" && !loading) return readAgain();
    if (loading || writing) return;
    setDone(asked);
    const { range, why } = findsNew ? whatIsNew(pushes) : { range: null, why: null };
    show(range);
    if (why) onError(why);
  });
  if (asked === null || done === asked || !(writing || loading)) return null;
  return waitWords(asked.part, writing);
}
