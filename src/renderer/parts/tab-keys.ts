import type { KeyboardEvent } from "react";

/** Moves focus and selection across a tablist on ArrowLeft, ArrowRight, Home, and End. */
export function onTabKeyDown(
  e: KeyboardEvent<HTMLDivElement>,
  ids: readonly string[],
  activeId: string | null,
  onSelect: (id: string) => void,
): void {
  if (ids.length === 0) return;
  const current = Math.max(0, ids.indexOf(activeId ?? ""));
  const next =
    e.key === "ArrowRight"
      ? (current + 1) % ids.length
      : e.key === "ArrowLeft"
        ? (current - 1 + ids.length) % ids.length
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? ids.length - 1
            : -1;
  const id = ids[next];
  if (id === undefined) return;
  e.preventDefault();
  onSelect(id);
  e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
}
