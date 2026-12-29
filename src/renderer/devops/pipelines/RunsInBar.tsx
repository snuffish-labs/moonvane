// Where the pipelines' button stands in the title bar. The button loads after the window has drawn, and its key is
// answered from here, so a press before then isn't lost.

import { type ComponentProps, Suspense, useEffect } from "react";
import { layerOpen } from "../../../ui/sheet-open.js";
import { isKey } from "../../bound-keys.js";
import { typing } from "../../keys.js";
import { lazyView } from "../../lazy-view.js";
import { inPlace } from "../host.js";
import type { RunsButton } from "./RunsButton.js";

const Button = lazyView(async () => (await import("./RunsButton.js")).RunsButton);

/** Nothing while no pipeline has run where you look, or before the first read. */
export function RunsInBar(props: ComponentProps<typeof RunsButton>) {
  const { runs, place, mac, open, onOpen } = props;
  const on = runs.state === "synced" && inPlace(runs.items, place).length > 0;
  useEffect(() => {
    if (!on) return;
    const onPress = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || !isKey(e, "window.pipelines", mac)) return;
      if (typing(e.target) || layerOpen()) return;
      e.preventDefault();
      onOpen(true);
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, [on, mac, onOpen]);
  // Else the list would open by itself once there are runs again.
  useEffect(() => {
    if (open && !on) onOpen(false);
  }, [open, on, onOpen]);
  if (!on) return null;
  return (
    <Suspense fallback={null}>
      <Button {...props} />
    </Suspense>
  );
}
