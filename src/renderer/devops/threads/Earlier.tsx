// The start of a long discussion, folded, with what was said in it in short (board threads-long, plan DO15).

import type { ItemComment, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Spark } from "../../../ui/components/Spark.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { SETTLE_MS } from "../item/WorkItemPage.js";
import { pressedIn } from "../ours.js";
import { dayOf } from "./words.js";

/** A discussion longer than this folds, but for its last comments. */
const LONG = 10;
const LATEST = 4;
/** The fold moves this many comments at a time, so Claude isn't asked anew for each that comes. */
const STEP = 5;

/** How many of the first comments fold; the one that `waits` for you never does. */
export function foldedCount(comments: readonly ItemComment[], waits: number | null): number {
  if (comments.length <= LONG) return 0;
  const at = comments.findIndex((c) => c.id === waits);
  const most = Math.min(comments.length - LATEST, at === -1 ? comments.length : at);
  return most - (most % STEP);
}

type Said = { of: string } & ({ text: string | null } | { error: string });

/** What was said up to the comment `upTo`, null when Settings has Claude read none; asked for once the item is read. */
function useSummary(item: WorkItemDetails | null, upTo: number, items: ItemsBridge) {
  const [said, setSaid] = useState<Said | null>(null);
  const [times, setTimes] = useState(0);
  const comments = !item || "error" in item.comments ? [] : item.comments;
  // An older copy of the item may lack the last ones, and main sums up the item as it was read.
  const last = comments.findIndex((c) => c.id === upTo);
  // An edit asks anew.
  const of = last === -1 ? null : JSON.stringify(comments.slice(0, last + 1).map((c) => c.text));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `of` stands for the item, which every read brings anew, and `times` is why it asks again.
  useEffect(() => {
    if (!item || !of) return;
    let current = true;
    const ask = () =>
      items.sumUp(item, upTo).then(
        (summary) => current && setSaid({ of, text: summary && summary.text }),
        (err: unknown) => current && setSaid({ of, error: errorText(err) }),
      );
    // Not for each discussion that you pass on the way to another.
    const settled = setTimeout(ask, SETTLE_MS);
    return () => {
      current = false;
      clearTimeout(settled);
    };
  }, [of, items, times]);
  const again = () => {
    setSaid(null);
    setTimes((n) => n + 1);
  };
  return { reading: of !== null && said?.of !== of, said: said?.of === of ? said : null, again };
}

function InShort({ count, reading, said, again }: { count: number } & ReturnType<typeof useSummary>) {
  if (reading)
    return (
      <li className="kd-thread-short" role="status">
        <p className="kd-write-by">
          <Spark size={12} spinner="working" />
          Claude is summing up the {count} earlier messages…
        </p>
      </li>
    );
  if (!said) return null;
  if ("error" in said)
    return (
      <li className="kd-thread-short">
        <p className="kd-write-by" data-failed role="alert">
          Claude couldn't sum up the {count} earlier messages: {said.error}
        </p>
        <Button variant="secondary" onClick={again}>
          Try again
        </Button>
      </li>
    );
  if (said.text === null) return null;
  return (
    <li className="kd-thread-short">
      <p className="kd-write-by">
        <Spark size={12} />
        The {count} earlier messages in short. Only you see it.
      </p>
      <p>{said.text}</p>
    </li>
  );
}

/** Their key unfolds them. */
function useKey(root: RefObject<HTMLElement | null>, onOpen: () => void) {
  // On the window: the focus can be in the list or the discussion.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !isKey(e, "devops.earlier") || !pressedIn(e, root.current)) return;
      e.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** The first rows of a long discussion: what unfolds it, and it in short while it is folded. */
export function Earlier(props: {
  /** The comments that fold. */
  comments: readonly [ItemComment, ...ItemComment[]];
  open: boolean;
  onOpen: () => void;
  now: number;
  item: WorkItemDetails | null;
  items: ItemsBridge;
  root: RefObject<HTMLElement | null>;
}) {
  const { comments, open, onOpen, now, item, items } = props;
  useKey(props.root, onOpen);
  const summary = useSummary(item, comments.at(-1)?.id ?? comments[0].id, items);
  return (
    <>
      <li className="kd-thread-earlier">
        <Button variant="quiet" kbd={useKeys()("devops.earlier")} aria-expanded={open} onClick={onOpen}>
          {open ? "Hide" : "Show"} {comments.length} earlier messages
        </Button>
        <span className="kd-item-mono">since {dayOf(comments[0].created, now)}</span>
      </li>
      {!open && <InShort count={comments.length} {...summary} />}
    </>
  );
}
