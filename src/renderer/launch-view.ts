import type { OpenAt } from "../settings.js";
import { NEEDS_YOU } from "./window/Window.js";

/** The window's home, picked on purpose: shown even while sessions are open, until the user picks something else. */
export const HOME = "home";

/** Where the window keeps the folder of the session it showed last, for Open at launch's Last session. */
export const LAST_SHOWN = "kladler.lastShown";

/**
 * What the window opens on (Settings › General's Open at launch): home, Needs you, or the session shown last before
 * quitting, found by its folder among the sessions brought back, else the first. Null while Last session has no
 * session to show yet.
 */
export function launchPick(
  openAt: OpenAt,
  sessions: readonly { id: string; cwd: string }[],
  lastCwd: string | null,
): string | null {
  if (openAt === "home") return HOME;
  if (openAt === "needs-you") return NEEDS_YOU;
  return (sessions.find((s) => s.cwd === lastCwd) ?? sessions[0])?.id ?? null;
}
