// What moves an item from a list or from the panel beside it (boards sprint-board-move, item-send): M's menu for it, and
// the sheet a move is shown on before it is sent.

import { UNREACHABLE, type WorkItemKey } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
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
    | "linkables"
  >;
  /** An item may have moved, or be new. */
  onSent: () => void;
  onLate: (why: string) => void;
};

const isOffline = (err: unknown) => errorText(err) === UNREACHABLE;

/** M on the picked item, which is read only then. */
function MoveButton(
  props: Pick<ComponentProps<typeof MoveMenu>, "items" | "disabled" | "load" | "onPick" | "onClosed">,
) {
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

/**
 * `ask` opens the sheet for a move that is picked already, `move` is the button for an item, `moveNow` opens the picker from a row's context menu, and `sheet` asks before
 * anything is sent; `onClosed` takes the focus back.
 */
export function useMoves(
  sending: Sending,
  onClosed: () => void,
): {
  ask: ReturnType<typeof useChangeSheet>["ask"];
  move: (key: WorkItemKey, disabled?: boolean) => ReactNode;
  moveNow: (key: WorkItemKey, anchor?: Element | null) => void;
  sheet: ReactNode;
} {
  const { items, onSent, onLate } = sending;
  const [moving, setMoving] = useState<{ key: WorkItemKey; anchor: Element | null } | null>(null);
  const pickedFromMenu = useRef(false);
  const { ask, sheet } = useChangeSheet({
    items,
    onChanged: (item) => {
      onSent();
      // Main moves only an item it has read with this sign-in, so Try again needs it read.
      items.read(item).catch((err: unknown) => {
        // Without network the move waits, which the Work area shows.
        if (!isOffline(err)) onLate(`Couldn't read #${item.id} again: ${errorText(err)}`);
      });
    },
    onLate,
    onClosed,
  });
  const load = (key: WorkItemKey) => () =>
    items.read(key).catch(async (err: unknown) => {
      // Without network it moves from what was last read of it, and Azure DevOps refuses it if that is old.
      const known = isOffline(err) ? await items.known(key) : null;
      if (known) return known.item;
      throw err;
    });
  const move = (key: WorkItemKey, disabled?: boolean) => (
    <MoveButton
      items={items}
      {...(disabled !== undefined ? { disabled } : {})}
      load={load(key)}
      onPick={ask}
      onClosed={onClosed}
    />
  );
  const moveNow = (key: WorkItemKey, anchor: Element | null = null) => {
    pickedFromMenu.current = false;
    setMoving({ key, anchor });
  };
  const closeMenu = () => {
    const picked = pickedFromMenu.current;
    pickedFromMenu.current = false;
    setMoving(null);
    if (!picked) onClosed();
  };
  const picker = moving && (
    <MoveMenu
      key={`${moving.key.organization}/${moving.key.id}`}
      items={items}
      controlled={{ anchor: moving.anchor, onClose: closeMenu }}
      load={load(moving.key)}
      onPick={(asking) => {
        pickedFromMenu.current = true;
        ask(asking);
      }}
      onClosed={onClosed}
    />
  );
  return {
    ask,
    move,
    moveNow,
    sheet: (
      <>
        {picker}
        {sheet}
      </>
    ),
  };
}
