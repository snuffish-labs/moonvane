import { type MouseEvent, useEffect, useRef } from "react";

/**
 * Returns focus to the list (`onRest`) once a pointer press inside a side panel ends, so marking text is never undone.
 * Ignores presses from portaled layers outside the panel or inside `.kd-write`, avoids stealing focus back from a
 * control or layer focused before release, and cleans up on `dragend` and unmount.
 */
export function useRestFocus(onRest: () => void) {
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);
  return ({ target, currentTarget }: MouseEvent<HTMLElement>) => {
    if (!(target instanceof Element) || !currentTarget.contains(target) || target.closest(".kd-write")) return;
    pending.current?.();
    const startedIn = document.activeElement;
    const clear = () => {
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("dragend", clear);
      pending.current = null;
    };
    const onUp = () => {
      clear();
      const active = document.activeElement;
      if (active?.closest("dialog, [role=dialog], [role=menu]")) return;
      if (active !== startedIn && active?.closest(".kd-write")) return;
      onRest();
    };
    pending.current = clear;
    window.addEventListener("mouseup", onUp, { once: true });
    window.addEventListener("dragend", clear, { once: true });
  };
}
