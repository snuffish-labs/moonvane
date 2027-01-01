// Where a session of your own server runs, in the title bar: a menu with that server and this computer, which it then
// comes home to (plan SV9, board SV-bring).

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";

type Row = { key: string; name: string; says: string; here: boolean; onSelect: (() => void) | null };

export function PlaceMenu(props: {
  /** Its server, and where it is there. */
  server: string;
  place: string;
  /** What comes along with it. */
  brings: string;
  mac: boolean;
  onHome: () => void;
}) {
  const { server, place, brings, mac, onHome } = props;
  const [open, setOpen] = useState(false);
  const computer = mac ? "Mac" : "computer";
  const rows: Row[] = [
    { key: "1", name: `On ${server}`, says: `it goes on with this ${computer} closed`, here: true, onSelect: null },
    { key: "2", name: `On this ${computer}`, says: `brings ${brings}`, here: false, onSelect: onHome },
  ];
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    const row = rows.find(({ key }) => key === e.key);
    if (!row) return;
    e.preventDefault();
    setOpen(false);
    row.onSelect?.();
  };
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger className="kd-crumb-place kd-crumb-where" aria-label={`Where it runs: ${place}`}>
        <span>{place}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-where-menu"
        aria-label="Where it runs"
        align="start"
        sideOffset={4}
        onKeyDown={onKeyDown}
      >
        {rows.map(({ key, name, says, here, onSelect }) => (
          <MenuItem
            key={key}
            className="kd-ctx-item"
            value={key}
            label={name}
            aria-current={here || undefined}
            onSelect={() => onSelect?.()}
          >
            <span className="kd-where-name">
              {name}
              {here && <span aria-hidden="true"> ✓</span>}
            </span>
            <span className="kd-where-says">{says}</span>
            <Kbd keys={key} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
