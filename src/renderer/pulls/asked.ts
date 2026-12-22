// What a review was asked to show as it opens from the list (issue 1219): only the pushes since your review, or all.

import type { PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef } from "react";
import { pushedSince } from "./pushed.js";

export type Part = "new" | "whole";
/** One ask: a new object each time, so asking for the same again counts. */
export type Asked = { part: Part };

type Pushes = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: PullIteration[] };

/**
 * Does what was asked once, when the pull request's pushes are read. `show` gets the pushes to compare, or null for
 * every change, and `onError` why it can't tell what is new. True while it waits for the pushes.
 */
export function useAsked(props: {
  asked: Asked | null;
  /** The pushes as last read, and the push they were read at. */
  pushes: Pushes & { key: string };
  /** The push the pull request is at now: until those are read, the ones before it can't say what is new. */
  push: string;
  show: (range: PushRange | null) => void;
  onError: (why: string) => void;
}): boolean {
  const { asked, pushes, push, show, onError } = props;
  const loading = pushes.state === "loading" || pushes.key !== push;
  const done = useRef<Asked | null>(null);
  useEffect(() => {
    if (asked === null || done.current === asked) return;
    if (asked.part === "new" && loading) return;
    done.current = asked;
    // Not what was new when this window first showed it, but since your vote, as the button says.
    const since = asked.part === "new" && pushes.state === "ready" ? pushedSince(pushes.value, null) : null;
    show(since?.range ?? null);
    if (asked.part === "whole" || since) return;
    onError(
      pushes.state === "error"
        ? `Couldn't find what's new since your review: ${pushes.message}`
        : "Couldn't find the push you reviewed, so this is every change.",
    );
  });
  return asked?.part === "new" && loading;
}
