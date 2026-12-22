// What a review was asked to show as it opens from the list (issue 1219): only the pushes since your review, or all.

import type { PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef, useState } from "react";
import { pushedSince } from "./pushed.js";

export type Part = "new" | "whole";
/** One ask: a new object each time, so asking for the same again counts. */
export type Asked = { part: Part };

type Pushes = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: PullIteration[] };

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
  /** A comment is being written, which showing other changes would take away. */
  writing: boolean;
  show: (range: PushRange | null) => void;
  onError: (why: string) => void;
}): string | null {
  const { asked, pushes, push, readAgain, writing, show, onError } = props;
  const [done, setDone] = useState<Asked | null>(null);
  const met = useRef<Asked | null>(null);
  const findsNew = asked?.part === "new";
  const loading = findsNew && (pushes.state === "loading" || pushes.key !== push);
  useEffect(() => {
    if (asked === null || done === asked) return;
    const first = met.current !== asked;
    met.current = asked;
    // A read that failed before this was asked may work now.
    if (first && findsNew && pushes.state === "error" && !loading) return readAgain();
    if (loading || writing) return;
    setDone(asked);
    // Since your vote, as the button says, not since this window first showed it.
    const since = findsNew && pushes.state === "ready" ? pushedSince(pushes.value, null) : null;
    show(since?.range ?? null);
    if (!findsNew || since) return;
    onError(
      pushes.state === "error"
        ? `Couldn't find what's new since your review: ${pushes.message}`
        : "Couldn't find the push you reviewed, so this is every change.",
    );
  });
  if (asked === null || done === asked) return null;
  if (writing) return `${findsNew ? "What's new shows" : "Every change shows"} once you are done with your comment.`;
  return loading ? "Looking for what's new since your review…" : null;
}
