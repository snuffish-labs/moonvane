// The mode or the model in home's message box, and its menu, laid out as the one of where a session runs (boards
// New-session-mode and New-session-model).

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";

export function PickMenu<T extends string>(props: {
  name: "Mode" | "Model" | "Branch base";
  /** Null stands for the one in the user's Claude Code settings. `title` is what the row says on hover. */
  choices: { value: T | null; label: string; note: string; title?: string }[];
  picked: T | null;
  onPick: (value: T | null) => void;
}) {
  const { name, choices, picked } = props;
  const [open, setOpen] = useState(false);
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to the button.
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu ends at Send's edge, as the one of where a session runs does.
  const [row, setRow] = useState<Element | null>(null);
  const label = choices.find((c) => c.value === picked)?.label ?? picked;
  const onOpenChange = (next: boolean) => {
    if (next) {
      setWent(false);
      setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    }
    setOpen(next);
  };
  const pick = (to: T | null) => {
    setWent(true);
    setOpen(false);
    props.onPick(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = choices[Number(e.key) - 1];
    if (!at) return;
    e.preventDefault();
    pick(at.value);
  };
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        aria-label={`${name}: ${label}`}
        // The button has the focus until the open menu takes it.
        onKeyDown={open ? onKeyDown : undefined}
      >
        <span>{label}</span>
        <span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label={name}
        anchor={row}
        align="end"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {choices.map((c, i) => (
          <MenuItem
            key={c.value}
            className="kd-ctx-item"
            value={c.value ?? "none"}
            label={c.label}
            title={c.title}
            aria-current={c.value === picked || undefined}
            onSelect={() => pick(c.value)}
          >
            <span className="kd-home-folder-name">{c.label}</span>
            <span className="kd-home-folder-path">{c.note}</span>
            <span className="kd-home-gap" />
            <Kbd keys={String(i + 1)} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
