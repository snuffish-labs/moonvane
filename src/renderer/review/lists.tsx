// What stands in the file list's place in a session's Review: the files, Claude's answers to your comments (plan RV4) or
// what a review skill found (plan RV6), and the switch between them.

import type { FileDiff } from "@moonvane/core";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SentComment } from "./comments.js";
import { isGenerated } from "./generated.js";

type List = "files" | "answers" | "findings";

/** Which list shows, and `order`, the switch over it; none while there are only the files. */
export function useLists(props: {
  files: readonly FileDiff[] | null;
  sent: readonly SentComment[];
  /** How many findings there are. */
  found: number;
  /** Whether Review shows. */
  shown: boolean;
  root: RefObject<HTMLElement | null>;
}): { listed: List; switchTo: (to: List) => void; order: ReactNode } {
  const { files, sent, found, shown, root } = props;
  const [picked, setPicked] = useState<List>("files");
  // You come to Review for what is left to go through; while it shows, the list stays as you have it.
  const first = useRef<List>("files");
  first.current = found > 0 ? "findings" : sent.some((c) => c.answer && !c.settled) ? "answers" : "files";
  useEffect(() => {
    if (shown) setPicked(first.current);
  }, [shown]);
  const has = { files: true, answers: sent.length > 0, findings: found > 0 };
  const listed = has[picked] ? picked : "files";

  // The switch is drawn anew with the other list, and the review's keys go with the focus.
  const toSwitch = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the other list is why there is a new switch.
  useLayoutEffect(() => {
    if (toSwitch.current) root.current?.querySelector<HTMLElement>(".kd-review-order [aria-pressed=true]")?.focus();
    toSwitch.current = false;
  }, [listed]);
  const scope = (to: List, label: string) =>
    has[to] && (
      <button
        type="button"
        className="kd-review-scope"
        aria-pressed={listed === to}
        onClick={() => {
          toSwitch.current = true;
          setPicked(to);
        }}
      >
        {label}
      </button>
    );
  const order = (has.answers || has.findings) && (
    <fieldset className="kd-review-scopes kd-review-order">
      <legend className="kd-sr-only">What the list shows</legend>
      {scope("files", `Files ${files?.filter((f) => !isGenerated(f)).length ?? 0}`)}
      {scope("findings", `Findings ${found}`)}
      {scope("answers", `Answers ${sent.length}`)}
    </fieldset>
  );
  return { listed, switchTo: setPicked, order };
}
