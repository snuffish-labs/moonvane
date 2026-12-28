// The switch in the title bar that narrows every list to one place (board PW-switch).

import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { isKey, useKeys } from "../bound-keys.js";
import { typing } from "../keys.js";
import { narrowTo, useNarrowed } from "./narrowed.js";
import type { Choice } from "./places.js";

const EVERYWHERE = "everywhere";

/**
 * Nothing while there is one place, unless the lists are narrowed to another, which then has its way back here, or for a
 * view that shows no such list, which has no `places`.
 */
export function PlaceSwitch({ places: given, mac }: { places: readonly Choice[] | null | undefined; mac: boolean }) {
  const chips = useKeys(mac);
  const { place = null, repository = null } = useNarrowed() ?? {};
  const places = given ?? [];
  const [open, setOpen] = useState(false);
  const choices =
    !place || places.some((p) => p.id === place.id) ? places : [...places, { ...place, repositories: [] }];
  const on = given != null && choices.length > (place ? 0 : 1);
  useEffect(() => {
    if (!on) return;
    const onPress = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !isKey(e, "window.place", mac) || typing(e.target) || layerOpen()) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, [on, mac]);
  if (!on) return null;
  const name = place ? choices.find((p) => p.id === place.id)?.name : "Everywhere";
  // With one of its repositories picked in Pull requests the place doesn't show whole, so pressing it brings that back.
  const picked = repository ? null : (place?.id ?? EVERYWHERE);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        className="kd-button kd-place-switch"
        data-variant="secondary"
        data-narrowed={place ? true : undefined}
        aria-label={`Show: ${name}`}
      >
        <span>{name}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
        <Kbd keys={chips("window.place")} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label="Show"
        align="start"
        sideOffset={4}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        <p className="kd-ctx-title" aria-hidden="true">
          Show
        </p>
        <MenuRadioGroup value={picked} onValueChange={(id) => narrowTo(choices.find((p) => p.id === id) ?? null)}>
          {[{ id: EVERYWHERE, name: "Everywhere", repositories: [] }, ...choices].map((p) => (
            <MenuRadioItem key={p.id} className="kd-ctx-item" value={p.id} label={p.name} closeOnSelect>
              <span>{p.name}</span>
              {p.repositories.length > 0 && (
                <span className="kd-place-holds" title={p.repositories.join(", ")}>
                  {p.repositories.join(", ")}
                </span>
              )}
              {p.id === picked && <span aria-hidden="true">✓</span>}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
