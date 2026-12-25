// What stands folded, which ⌘F finds in too: while a find box is open it is in the page, unseen, and it unfolds once
// find goes to a match in it.

import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef } from "react";

/** Whether the find box of the pane around it is open. */
export const Finding = createContext(false);

const UNFOLD = "kd-unfold";

/** Asks every fold around `match` to open; whether one did. */
export const unfoldAround = (match: Range): boolean =>
  match.startContainer.parentElement?.dispatchEvent(
    new CustomEvent(UNFOLD, { bubbles: true, cancelable: true, detail: match }),
  ) === false;

/** Calls `onUnfold` when find goes to a match inside `at`. It opens what hides the match, and says whether anything did. */
export function useUnfold(at: RefObject<Element | null>, onUnfold: (match: Range) => boolean): void {
  const latest = useRef(onUnfold);
  latest.current = onUnfold;
  useEffect(() => {
    const el = at.current;
    const unfold = (e: Event) => {
      if (e instanceof CustomEvent && latest.current(e.detail)) e.preventDefault();
    };
    el?.addEventListener(UNFOLD, unfold);
    return () => el?.removeEventListener(UNFOLD, unfold);
  }, [at]);
}

/** Whether the fold around `match`, which `fold` selects and which cuts off what is too long for it, hides it. */
export function cutsOff(match: Range, fold: string): boolean {
  const seen = match.startContainer.parentElement?.closest(fold)?.getBoundingClientRect();
  const at = match.getBoundingClientRect();
  return seen !== undefined && (at.bottom > seen.bottom || at.right > seen.right);
}

function Unseen({ onUnfold, children }: { onUnfold: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useUnfold(box, () => {
    onUnfold();
    return true;
  });
  return (
    <div ref={box} hidden data-folded-text="">
      {children}
    </div>
  );
}

/** What a fold holds: drawn while it is `open`, and else unseen while find looks through the pane. */
export function Folded(props: { open: boolean; onUnfold: () => void; children: () => ReactNode }) {
  const finding = useContext(Finding);
  if (props.open) return props.children();
  return finding ? <Unseen onUnfold={props.onUnfold}>{props.children()}</Unseen> : null;
}
