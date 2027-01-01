import { type RefObject, useEffect } from "react";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { endHelp, forHelp, isShown, stepMarks, toggleHelp, useHelp, whenHidden } from "./helping.js";

/** Answers ⇧F1 while `at`, which names the key, shows, and help's own keys while it is on. */
export function useHelpKeys(at: RefObject<HTMLElement | null>): void {
  const help = useHelp();
  const on = help !== null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !isKey(e, "window.help") || layerOpen()) return;
      if (!at.current || !isShown(at.current)) return;
      e.preventDefault();
      toggleHelp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at]);
  // Its marks go with the view, or stay in one that steps aside. One already hidden has no say in another view's help.
  useEffect(() => endHelp, []);
  useEffect(() => (on && at.current && isShown(at.current) ? whenHidden(at.current, endHelp) : undefined), [on, at]);
  useEffect(() => {
    if (!on) return;
    // Before the view's own keys, which ⇥ and Esc are too.
    const onKey = (e: KeyboardEvent) => {
      if (!forHelp(e)) return;
      if (e.key === "Tab") stepMarks(e.shiftKey ? -1 : 1);
      else if (e.key === "Escape") endHelp();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on]);
}

/** Help's own keys while it is on, or null. */
export function useHelpHints(): readonly KeyHint[] | null {
  const help = useHelp();
  if (!help) return null;
  return [
    [["⇥"], "next part"],
    // What the open box answers to: it can be gone while you write.
    ...(help.at
      ? ([
          [["↵"], help.more ? "read less" : "read more"],
          [["G"], "open the guide ↗"],
        ] satisfies KeyHint[])
      : []),
    [["Esc"], "done"],
  ];
}
