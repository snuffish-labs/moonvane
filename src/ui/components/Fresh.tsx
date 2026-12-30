import { type MouseEvent, type ReactNode, useState } from "react";
import { UNREAD_MS } from "../../renderer/answer-key.js";

/** What just came where another stood, or changed there to another `as`, deaf to a click meant for what stood there before. */
export function Fresh({ as, children }: { as?: string; children: ReactNode }) {
  const [shown, setShown] = useState(() => ({ as, at: Date.now() }));
  if (shown.as !== as) setShown({ as, at: Date.now() });
  // The answers stand in the same place on every card, so a double-click on Allow would allow the next one too.
  // A click from the keyboard has no detail, and can't land here: the focus went with the answered card.
  const dropStray = (e: MouseEvent) => {
    if (e.detail === 0 || Date.now() - shown.at >= UNREAD_MS) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return <div onClickCapture={dropStray}>{children}</div>;
}
