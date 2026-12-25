// What moves an item from a list or from the panel beside it (boards sprint-board-move, item-send): M's menu for it, and
// the sheet a move is shown on before it is sent.

import { UNREACHABLE, type WorkItemKey } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { errorText } from "../error-text.js";
import { MoveMenu, useChangeSheet } from "./item/Move.js";

export type Sending = {
  items: Pick<
    ItemsBridge,
    | "read"
    | "known"
    | "check"
    | "states"
    | "sprints"
    | "move"
    | "edit"
    | "split"
    | "teammates"
    | "createTasks"
    | "people"
  >;
  /** An item may have moved, or be new. */
  onSent: () => void;
  onLate: (why: string) => void;
};

const isOffline = (err: unknown) => errorText(err) === UNREACHABLE;

/** Whether the window is this wide, by a media query such as `(min-width: 1280px)`. */
export function useWindow(width: string): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(width).matches);
  useEffect(() => {
    const query = window.matchMedia(width);
    const changed = () => setWide(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [width]);
  return wide;
}

/** M on the picked item, which is read only then. */
function MoveButton(props: Pick<ComponentProps<typeof MoveMenu>, "items" | "load" | "onPick" | "onClosed">) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: only keeps a click in the menu from opening the item.
    <span className="kd-board-move" onClick={(e) => e.stopPropagation()}>
      <MoveMenu button={button} {...props}>
        Move
      </MoveMenu>
    </span>
  );
}

/** `move` is the button for an item, and `sheet` what it asks before anything is sent; `onClosed` takes the focus back. */
export function useMoves(
  sending: Sending,
  onClosed: () => void,
): { move: (key: WorkItemKey) => ReactNode; sheet: ReactNode } {
  const { items, onSent, onLate } = sending;
  const { ask, sheet } = useChangeSheet({
    items,
    onChanged: (item) => {
      onSent();
      // Main moves only an item it has read with this sign-in, so Try again needs it read.
      items.read(item).catch((err: unknown) => {
        // Without network the move waits, which the DevOps area shows.
        if (!isOffline(err)) onLate(`Couldn't read #${item.id} again: ${errorText(err)}`);
      });
    },
    onLate,
    onClosed,
  });
  const move = (key: WorkItemKey) => (
    <MoveButton
      items={items}
      load={() =>
        items.read(key).catch(async (err: unknown) => {
          // Without network it moves from what was last read of it, and Azure DevOps refuses it if that is old.
          const known = isOffline(err) ? await items.known(key) : null;
          if (known) return known.item;
          throw err;
        })
      }
      onPick={ask}
      onClosed={onClosed}
    />
  );
  return { move, sheet };
}
