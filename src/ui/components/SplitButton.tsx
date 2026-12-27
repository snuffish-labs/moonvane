// One action that can be done in a few ways (DESIGN.md *Split button*): the button says the way it does it, and the arrow
// beside it opens the others. Picking one there only changes the button: nothing is done before it is pressed.

import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "./Button.js";

export type Ways<T extends string> = {
  /** What the menu of the others is called. */
  name: string;
  all: readonly { value: T; label: string }[];
  way: T;
  onWay: (way: T) => void;
};

/**
 * `busy`: the words while it is done, when nothing can be pressed; null before. `waits`: it can't be done yet, but its
 * way can be picked. With one way it is a plain button.
 */
export function SplitButton<T extends string>(props: {
  ways: Ways<T>;
  kbd: string;
  busy: string | null;
  waits?: boolean;
  onPress: () => void;
}) {
  const { kbd, busy, onPress } = props;
  const { name, all, way, onWay } = props.ways;
  const press = (
    <Button variant="primary" kbd={kbd} disabled={busy !== null || props.waits} onClick={onPress}>
      {busy ?? all.find((w) => w.value === way)?.label}
    </Button>
  );
  if (all.length < 2) return press;
  return (
    <span className="kd-split-button">
      {press}
      <Menu>
        <MenuTrigger className="kd-button" data-variant="primary" aria-label={name} disabled={busy !== null}>
          <ChevronDown size={14} aria-hidden="true" />
        </MenuTrigger>
        {/* Its keys are its own: what is around it would take ↵ and Esc for the action. */}
        <MenuContent
          className="kd-ctx kd-split-ways"
          aria-label={name}
          align="end"
          sideOffset={4}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <MenuRadioGroup value={way} onValueChange={onWay}>
            {all.map((w) => (
              <MenuRadioItem key={w.value} className="kd-ctx-item" value={w.value} closeOnSelect>
                <span className="kd-split-tick">
                  <MenuItemIndicator>
                    <Check size={14} aria-hidden="true" />
                  </MenuItemIndicator>
                </span>
                <span className="kd-ctx-label">{w.label}</span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
    </span>
  );
}
