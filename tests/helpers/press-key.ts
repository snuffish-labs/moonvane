import { fireEvent } from "@testing-library/react";

/** Another key for a shortcut: one that types a sign, and one with modifiers, which a view's plain keys never have. */
export const NEW_KEYS = ["%", "Mod+Shift+U"] as const;

/** A key of the key map as a keyboard sends it, a Mac's unless `mac` is false. */
export function pressKey(
  key: string,
  on: Element | Window = document.activeElement ?? document.body,
  { mac = true } = {},
): void {
  const last = key.slice(key.lastIndexOf("+", key.length - 2) + 1);
  const has = (mod: string) => key.includes(`${mod}+`);
  fireEvent.keyDown(on, {
    key: last === "Space" ? " " : last.length === 1 && !has("Shift") ? last.toLowerCase() : last,
    code: /^[A-Z]$/.test(last) ? `Key${last}` : last,
    metaKey: mac && has("Mod"),
    ctrlKey: !mac && has("Mod"),
    altKey: has("Alt"),
    // A keyboard types % with Shift.
    shiftKey: has("Shift") || last === "%",
  });
}
