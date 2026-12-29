// The place of a session's terminals, under its conversation (plan LD6). What it holds is TerminalPane's, whose code is
// read with the first one opened.

import { Suspense, useCallback, useRef, useState } from "react";
import { Divider } from "../../ui/components/Divider.js";
import { lazyView } from "../lazy-view.js";
import { usePanelSize } from "../panel-size.js";
import type { SurfaceCommand } from "../surface/surface-commands.js";

const TerminalPane = lazyView(async () => (await import("../terminal/TerminalPane.js")).TerminalPane);

/** The least the conversation over it keeps, and the least of its own: its head and three lines. */
const CHAT_PX = 240;
const LEAST_PX = 130;

/** What a terminal printed, as a block of a message: its fence is longer than any in it. */
export function asBlock(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}\n`;
}

/** `block` in a draft. It goes before a command, which would run the block with it. */
export function withBlock(draft: string, block: string): string {
  if (draft.trimStart().startsWith("!")) return `${block}${draft}`;
  return draft === "" || draft.endsWith("\n") ? `${draft}${block}` : `${draft}\n${block}`;
}

/**
 * `offered`: not in a pull request's review or a coordinator, which have none. `height`: the session's, 0 until it is
 * drawn. `onGive` puts a block in the message to Claude, and `onMessage` the keyboard
 * in it.
 */
export function useTerminalPane(its: {
  session: string;
  offered: boolean;
  height: number;
  inert: boolean;
  onGive: (block: string) => void;
  onMessage: () => void;
}) {
  const { session, offered, height, onGive, onMessage } = its;
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  const place = useRef<HTMLElement>(null);
  /** Where you were when you opened it, which you go back to. */
  const from = useRef<Element | null>(null);
  const max = height === 0 ? 1_000 : Math.max(LEAST_PX, height - CHAT_PX);
  const size = usePanelSize("terminal", { usual: 270, min: LEAST_PX, max });
  const holdsKeys = () => place.current?.contains(document.activeElement) ?? false;
  const fold = useCallback(() => {
    if (place.current?.contains(document.activeElement)) {
      // Opened from the palette, it was the palette's field, which has gone.
      if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus();
      else onMessage();
    }
    setOpen(false);
  }, [onMessage]);
  const give = useCallback((text: string) => onGive(asBlock(text)), [onGive]);
  /** Does what a command asks of the terminals; false when it is for something else. */
  const onCommand = (cmd: SurfaceCommand): boolean => {
    if (cmd.kind !== "toggle-terminal" && cmd.kind !== "show-terminal") return false;
    if (!offered) return true;
    if (cmd.kind === "toggle-terminal" && open && holdsKeys()) {
      fold();
      return true;
    }
    if (!holdsKeys()) from.current = document.activeElement;
    setOpen(true);
    setAsked((n) => n + 1);
    return true;
  };
  return {
    onCommand,
    place: open && (
      <>
        <Divider {...size} className="kd-terminals-divider" what="terminal" dir="col" side="after" step={20} />
        <section
          ref={place}
          className="kd-terminals"
          aria-label="Terminal"
          style={{ height: size.value }}
          inert={its.inert}
        >
          <Suspense>
            <TerminalPane session={session} asked={asked} inert={its.inert} onGive={give} onFold={fold} />
          </Suspense>
        </section>
      </>
    ),
  };
}
