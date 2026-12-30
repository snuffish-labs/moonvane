// What a session's review says once the files have changed since it read them (SS2, board RN-newer): it stands still
// while you read, and R loads the newest.

import type { FileDiff } from "@moonvane/core";
import { useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { useShortcut } from "../answer-key.js";
import { useKeys } from "../bound-keys.js";
import { clock } from "../clock.js";
import { errorText } from "../error-text.js";

/** How long after one look at the files the next one starts. */
const NEWER_MS = 5_000;

/** A read of the diff, and when it was. */
type Read = { state: "ready"; files: FileDiff[]; at: number };
/** How many files have changed since the read at `at`, or why that isn't known. */
type Since = { at: number; files: number } | { error: string };

/**
 * Looks again and again at how many files have changed since `loaded`; null while it isn't shown. With no
 * file in the review (`isEmpty`) it calls `onNewer` instead of asking: nobody was reading it.
 */
export function useNewer(
  shown: boolean,
  loaded: Read | { state: "loading" | "error" },
  count: () => Promise<number>,
  isEmpty: boolean,
  onNewer: () => void,
): Since | null {
  const read = shown && loaded.state === "ready" ? loaded : null;
  const [seen, setSeen] = useState<{ read: Read; since: Since } | null>(null);
  useEffect(() => {
    if (!read) return;
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const look = () =>
      count().then(
        (files) => {
          if (!current) return;
          if (files > 0 && isEmpty) return onNewer();
          setSeen({ read, since: { at: read.at, files } });
          timer = setTimeout(look, NEWER_MS);
        },
        // Git can fail on a file that goes away just then, so it looks again.
        (err: unknown) => {
          if (!current) return;
          setSeen({ read, since: { error: errorText(err) } });
          timer = setTimeout(look, NEWER_MS);
        },
      );
    timer = setTimeout(look, NEWER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [read, count, isEmpty, onNewer]);
  return seen && seen.read === read ? seen.since : null;
}

export function Newer(props: {
  since: Since | null;
  /** What to finish first: a comment or an edit under way keeps the diff it is on. */
  first: string | undefined;
  onShow: () => void;
  /** Takes the focus back from the button, which goes once it is pressed. */
  refocus: () => void;
}) {
  const { since, first, onShow, refocus } = props;
  const isNewer = since !== null && "files" in since && since.files > 0;
  const chips = useKeys();
  useShortcut(isNewer && first === undefined, "review.newest", onShow);
  if (since && "error" in since)
    return (
      <p className="kd-review-error" role="alert">
        Couldn't look for newer changes: {since.error}
      </p>
    );
  if (!since || !isNewer) return null;
  const one = since.files === 1;
  return (
    <div className="kd-review-newer" role="status">
      <p>
        <strong>{one ? "1 file has" : `${since.files} files have`} changed since you opened this.</strong> You see{" "}
        {one ? "it as it was" : "them as they were"} at {clock(since.at, Date.now()).time}.
      </p>
      <Button
        variant="primary"
        kbd={chips("review.newest")}
        disabled={first !== undefined}
        onClick={() => {
          onShow();
          refocus();
        }}
      >
        Show the newest
      </Button>
      {first !== undefined && <p className="kd-review-newer-why">{first}</p>}
    </div>
  );
}
