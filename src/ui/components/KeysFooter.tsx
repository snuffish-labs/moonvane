import type { Ref } from "react";
import { useKeys } from "../../renderer/bound-keys.js";
import { Kbd } from "./Kbd.js";

/** One shortcut hint in a `<KeysFooter>`: one or more key chips followed by what they do. */
export type KeyHint = readonly [keys: readonly string[], label: string];

/** The hints in one row. Those that don't fit clip whole. */
export function KeyHints({ hints }: { hints: readonly KeyHint[] }) {
  return (
    <div className="kd-keys-bar-hints">
      {hints.map(([keys, label]) => (
        <span key={label}>
          {keys.map((k) => (
            <Kbd key={k} keys={k} />
          ))}
          {label}
        </span>
      ))}
    </div>
  );
}

/** The way to help, where a view names its keys. */
export function HelpButton(props: { ref?: Ref<HTMLButtonElement>; on: boolean; onToggle: () => void }) {
  const chips = useKeys();
  return (
    <button ref={props.ref} type="button" className="kd-keys-bar-help" aria-pressed={props.on} onClick={props.onToggle}>
      <Kbd keys={chips("window.help")} />
      help
    </button>
  );
}

/**
 * Shared shortcut bar at the foot of keyboard-driven views (DESIGN.md, "Keys footer"): context-aware hints that clip
 * whole when out of room, with `[?] all keys` right-aligned, and before it the way to help in a view that has it.
 */
export function KeysFooter({
  hints,
  className,
  help,
}: {
  hints: readonly KeyHint[];
  className?: string;
  help?: { on: boolean; onToggle: () => void };
}) {
  const chips = useKeys();
  return (
    <footer className={className ? `kd-keys-bar ${className}` : "kd-keys-bar"}>
      <KeyHints hints={hints} />
      {help && <HelpButton {...help} />}
      <span className="kd-keys-bar-all">
        <Kbd keys={chips("window.shortcuts")} />
        all keys
      </span>
    </footer>
  );
}
