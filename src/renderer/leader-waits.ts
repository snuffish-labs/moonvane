// Whether the Space leader (`window/leader.ts`) waits for its key, which the window's other listeners leave to it.

let waits = false;
export const leaderWaits = (): boolean => waits;
export function setLeaderWaits(now: boolean): void {
  waits = now;
}
