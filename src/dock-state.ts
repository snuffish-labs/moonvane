// The Dock icon's state (DESIGN.md, App icon and Dock): the kind of thing that needs you goes in the icon, the count
// in the badge. With several sessions the icon shows the most urgent.

export type DockState = "idle" | "waiting" | "working" | "done";

/** Waiting beats a session that finished unseen, which beats one at work. */
export function dockState(waiting: number, doneUnseen: boolean, working: number): DockState {
  if (waiting > 0) return "waiting";
  if (doneUnseen) return "done";
  return working > 0 ? "working" : "idle";
}
