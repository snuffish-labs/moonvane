/** What controls are called, as a screen reader has it: a demonstration finds them by it, and `notice.ts` knows them by it. */

export const CONTROLS = "button, a[href], label, input, textarea, select, summary, img[alt], [role], [tabindex]";

export const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** An element's text without its key chips, or a menu's keys and the mark of a submenu. */
export function wordsOf(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  for (const chip of copy.querySelectorAll("kbd, .kd-ctx-keys, .kd-ctx-chevron")) chip.remove();
  return plain(copy.textContent);
}

export function nameOf(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label) return plain(label);
  const by = el.getAttribute("aria-labelledby");
  if (by)
    return plain(
      by
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" "),
    );
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const labels = [...(el.labels ?? [])].map(wordsOf).join(" ");
    return labels || plain(el.getAttribute("placeholder"));
  }
  return wordsOf(el) || plain(el.getAttribute("title") ?? el.getAttribute("alt"));
}
