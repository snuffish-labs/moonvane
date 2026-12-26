// The review below 960px, or in a narrow pane (board F-Narrow-pr): one column. The walkthrough opens over the diffs from
// a bar above them, and Ask Claude opens as a sheet at the bottom.

import { type ReactNode, type RefObject, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { closesOnEsc, useRoom } from "../review/shell.js";

/**
 * The review's narrow state: whether it has room for one column only, the walkthrough and Ask Claude open over the
 * diffs, and ⌘L, which then opens Ask Claude's sheet before `focusAsk` puts the focus in its box. What is being written
 * (`asking`, a question; `replying`, the thread a reply is for) opens its sheet when the review turns narrow.
 */
export function useNarrowReview(
  root: RefObject<HTMLElement | null>,
  focusAsk: () => void,
  written: { asking: boolean; replying: number | null },
) {
  const [walkOpen, setWalkOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  // The thread the sheet shows, by id: Show in Files picks it; null, the first.
  const [sheet, setSheet] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { room, small } = useRoom(root, (to, at) => {
    // Leaving zen for / can turn a pane narrow: the list stays open for what is typed in its filter.
    setWalkOpen(to === "narrow" && at?.closest(".kd-review-filter") != null);
    // Once open, the sheet stays so for when the rail goes.
    const asking = written.asking || at?.closest(".kd-ask") != null;
    setAskOpen((was) => was || (asking && to !== "wide"));
    if (to !== "narrow" || written.replying === null) return;
    setSheet(written.replying);
    setSheetOpen(true);
  });
  const narrow = room === "narrow";
  return {
    room,
    narrow,
    /** The window itself is below 960px, whatever the pane. */
    small,
    /** Too little room for the context rail beside the diffs. */
    cramped: room !== "wide",
    walkOpen,
    setWalkOpen,
    askOpen,
    setAskOpen,
    sheet,
    setSheet,
    sheetOpen,
    setSheetOpen,
    /** `beside`: Ask Claude has a place beside the diffs, so no sheet opens. */
    ask: (beside: boolean) => {
      setAskOpen(!beside);
      focusAsk();
    },
    /** The threads drawn under their lines: none while narrow, when they sit in the sheet instead. */
    inline: <T,>(threads: T[]): T[] => (narrow ? [] : threads),
    /** What shows beside the diffs only while the review isn't narrow. */
    wide: (node: ReactNode): ReactNode => (narrow ? null : node),
  };
}

/** Ask Claude without a place beside the diffs: a sheet under them, while open. Esc closes it from its box too, which keeps keys. */
export function AskSheet(props: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { onClose, children } = props;
  if (!props.open) return null;
  return (
    <section
      className="kd-pull-sheet kd-pull-ask-sheet"
      aria-label="Ask Claude about this PR"
      onKeyDownCapture={closesOnEsc(onClose)}
    >
      <header className="kd-pull-sheet-head">
        <b>Ask Claude about this PR</b>
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </header>
      {children}
    </section>
  );
}
