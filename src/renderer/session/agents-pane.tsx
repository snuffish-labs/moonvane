// The subagents' place beside the chat, where the stage stands otherwise. The chat draws them (chat/Subagents.tsx).

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { SurfaceCommand } from "../surface/surface-commands.js";
import { useUncovered } from "../window/maximize.js";
import type { SubagentSlot } from "./types.js";

/** Up to this width a pane beside the chat has no room, so the subagents take the chat's place (surface-stage.css). */
const NARROW = 780;

/** Closes the pane at once, or once the user leaves it when they are writing there: their next letters would be keys. */
export function closeUnlessWriting(place: HTMLElement | null, close: () => void): (() => void) | undefined {
  if (!place?.contains(document.activeElement) || !document.activeElement?.matches("textarea, input")) {
    close();
    return;
  }
  const left = (e: FocusEvent) => {
    // The user in another window comes back to the same field.
    const away = place.contains(document.activeElement) || !document.hasFocus();
    if (!away && !place.contains(e.relatedTarget as Node | null)) close();
  };
  place.addEventListener("focusout", left);
  return () => place.removeEventListener("focusout", left);
}

/** What the pane shows, and its place in a session `width` wide. `waiting` names the surfaces that wait for the user. */
export function useAgentsPane(visible: boolean, width: number, waiting: readonly string[]) {
  const [shown, show] = useState<SubagentSlot["shown"]>(null);
  const [place, setPlace] = useState<HTMLDivElement | null>(null);
  const open = shown !== null;
  const close = useCallback(() => show(null), []);
  const covers = open && visible && width > 0 && width <= NARROW;
  useUncovered(covers, () => flushSync(() => show(null)));
  // One that starts to wait for an answer gets the stage back; those that waited when the pane was opened don't.
  const waited = useRef(waiting);
  // Every change to a surface makes a new list, often of the same ones.
  const ids = waiting.join("\n");
  useEffect(() => {
    const waiting = ids.split("\n").filter(Boolean);
    const fresh = waiting.some((id) => !waited.current.includes(id));
    if (open && fresh) return closeUnlessWriting(place, close);
    waited.current = waiting;
    return undefined;
  }, [open, ids, place, close]);
  // The user goes on where they were, such as in the message box.
  const from = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (open) {
      // Back from Settings this runs again, with the pane open all along.
      from.current ??= document.activeElement;
      return;
    }
    // Focus the user has moved out of the pane meanwhile stays where they put it.
    if (visible && from.current instanceof HTMLElement && document.activeElement === document.body)
      from.current.focus();
    from.current = null;
  }, [open, visible]);
  // The stage's keys and the palette ask for the stage. While the pane is in its place it isn't seen, so its key shows it.
  const giveBack = useCallback(
    (cmd: SurfaceCommand): SurfaceCommand => {
      close();
      return open && cmd.kind === "toggle-stage" ? { kind: "show-stage" } : cmd;
    },
    [open, close],
  );
  return {
    open,
    giveBack,
    /** What the divider beside the chat sizes. */
    what: open ? "subagents" : "surface stage",
    close,
    slot: { shown, show, pane: (children: ReactNode) => place && createPortal(children, place) },
    place: open && <div ref={setPlace} className="kd-session-agents" />,
  };
}
