// A pull request opened from the list of the last run, before the first sync is done: Claude starts on none of those, so
// it opens in Pull requests, and moves to its session once the sync is done (issue 1867).

import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef } from "react";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import type { Route } from "../window/route.js";
import { keyOf } from "./next.js";
import type { OpenAt } from "./place.js";

/** Whether the list shown is the last run's, so no session can start yet. */
export const isKept = (inbox: Inbox) => inbox.state === "synced" && inbox.kept === true;

/** Whether the review shown holds words not saved yet, in a tab of it that is hidden too: moving it would lose them. */
const writing = () =>
  [...document.querySelectorAll(".kd-review")].some(
    (review) =>
      !isAside(review) &&
      (review.hasAttribute("data-replying") ||
        review.querySelector("[data-words]") !== null ||
        [...review.querySelectorAll("textarea")].some((box) => box.value.trim() !== "")),
  );

/**
 * Has `start` start the session of a pull request that `wait` was called for, once the inbox has synced and while
 * it is still the one that Pull requests shows. `failed` says why a sync that failed leaves it without one; the
 * next good sync still starts it.
 */
export function useWhenSynced(props: {
  inbox: Inbox;
  route: Route;
  start: (pull: InboxPull, at: OpenAt) => void;
  failed: (pull: InboxPull, error: string) => void;
}): { wait: (pull: InboxPull, at: OpenAt) => void } {
  const { inbox, route, start, failed } = props;
  const shown = route.view === "pulls" ? route.pulls.open?.key : undefined;
  const waiting = useRef<{ key: string; at: OpenAt; said: string | null } | null>(null);
  // At every draw: a comment saved or put away draws the window, and nothing else says that none is being written.
  useEffect(() => {
    const it = waiting.current;
    if (!it || inbox.state !== "synced" || shown !== it.key) return;
    const pull = inbox.pulls.find((p) => keyOf(p) === it.key);
    if (!pull) return;
    if (!isKept(inbox)) {
      if (writing() || layerOpen()) return;
      waiting.current = null;
      start(pull, it.at);
    } else if (inbox.error !== null && inbox.error !== it.said) {
      it.said = inbox.error;
      failed(pull, inbox.error);
    }
  });
  return {
    wait: (pull, at) => {
      waiting.current = { key: keyOf(pull), at, said: null };
    },
  };
}
