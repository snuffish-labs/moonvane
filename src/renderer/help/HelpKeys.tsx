import { useEffect, useRef } from "react";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { endHelp, forHelp, stepMarks, toggleHelp, useHelp, whenHidden } from "./helping.js";

/** A view's keys footer, with the key that turns help on; while it is on, the footer has help's own keys (board HL-on). */
export function HelpKeys({ hints, className }: { hints: readonly KeyHint[]; className?: string }) {
  const help = useHelp();
  const on = help !== null;
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !isKey(e, "window.help") || layerOpen()) return;
      if (!at.current || isAside(at.current)) return;
      e.preventDefault();
      toggleHelp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Its marks go with the view, or stay in one that steps aside.
  useEffect(() => endHelp, []);
  useEffect(() => (on && at.current ? whenHidden(at.current, endHelp) : undefined), [on]);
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
  const own: readonly KeyHint[] = [
    [["⇥"], "next part"],
    // What the open box answers to: it can be gone while you write.
    ...(help?.at
      ? ([
          [["↵"], help.more ? "read less" : "read more"],
          [["G"], "open the guide ↗"],
        ] satisfies KeyHint[])
      : []),
    [["Esc"], "done"],
  ];
  return (
    <div ref={at} className={className}>
      <KeysFooter hints={on ? own : hints} help={{ on, onToggle: toggleHelp }} />
    </div>
  );
}
