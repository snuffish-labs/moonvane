/**
 * Moves the focus to the next (or previous) element matching `selector` in `root`, after the one that has it or holds
 * it; from none, to the first (or last). The element scrolls into view, as focus does.
 */
export function moveFocus(root: HTMLElement | null, selector: string, step: 1 | -1): void {
  if (!root) return;
  const all = [...root.querySelectorAll<HTMLElement>(selector)];
  const at = all.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
  const next = at === -1 ? all.at(step === 1 ? 0 : -1) : all[Math.min(Math.max(at + step, 0), all.length - 1)];
  next?.focus();
}
