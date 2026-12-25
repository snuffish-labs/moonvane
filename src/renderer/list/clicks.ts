import type { MouseEvent } from "react";

/**
 * How a row answers the pointer. With `onPick`, for a list that shows its picked row beside it, one click only picks and
 * a double-click opens; without it one click opens. ↵ and a hint click without a pointer (`detail` 0), and always open.
 */
export const clicks = (onOpen: () => void, onPick: (() => void) | undefined) => ({
  onClick: (e: MouseEvent) => (onPick && e.detail > 0 ? onPick() : onOpen()),
  onDoubleClick: onPick && onOpen,
});
