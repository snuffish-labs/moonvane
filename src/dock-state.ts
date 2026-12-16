// The Dock icon's state (DESIGN.md, App icon and Dock): the kind of thing that needs you goes in the icon, the count
// in the badge. With several sessions the icon shows the most urgent.

import type { DockIcon } from "./settings.js";

export type DockState = "idle" | "waiting" | "working" | "done";

/** Waiting beats a session that finished unseen, which beats one at work. */
export function dockState(waiting: number, doneUnseen: boolean, working: number): DockState {
  if (waiting > 0) return "waiting";
  if (doneUnseen) return "done";
  return working > 0 ? "working" : "idle";
}

/** The file in assets/icons for a state, in the look Settings picks; Auto follows whether the app shows dark now. */
export function dockIconFile(state: DockState, look: DockIcon, dark: boolean): string {
  const latte = look === "latte" || (look === "auto" && !dark);
  return `dock-${state}${latte ? "-latte" : ""}.png`;
}
