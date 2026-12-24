import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import type { OpenAt } from "../shared/settings.js";
import { errorText } from "./error-text.js";
import { HOME, NEEDS_YOU } from "./window/Window.js";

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

/**
 * Opens the window on what Open at launch says, once, unless the user has picked something first; Last session waits
 * for the sessions main brings back. Keeps the folder of the session shown, for the next launch.
 */
export function useLaunchView(p: {
  sessions: readonly { id: string; cwd: string }[];
  unpicked: boolean;
  pick: Dispatch<SetStateAction<string | null>>;
  /** The folder of the session shown now, or null. */
  shownCwd: string | null;
  readOpenAt: () => Promise<OpenAt>;
  onError: (message: string) => void;
}): void {
  const { sessions, unpicked, pick, shownCwd, readOpenAt, onError } = p;
  // Read before the first session shows, which writes over it.
  const [lastCwd] = useState(() => localStorage.getItem(LAST_SHOWN));
  const [openAt, setOpenAt] = useState<OpenAt | null>(null);
  const done = useRef(false);
  useEffect(() => {
    readOpenAt().then(setOpenAt, (err: unknown) => {
      done.current = true;
      onError(`Couldn't read Open at launch: ${errorText(err)}`);
    });
  }, [readOpenAt, onError]);
  useEffect(() => {
    if (shownCwd) localStorage.setItem(LAST_SHOWN, shownCwd);
  }, [shownCwd]);
  useEffect(() => {
    if (done.current || openAt === null) return;
    if (!unpicked) {
      done.current = true;
      return;
    }
    const id = launchPick(openAt, sessions, lastCwd);
    if (id === null) return;
    done.current = true;
    // A notification's click can pick one after the draw `unpicked` is from, before this runs.
    pick((now) => now ?? id);
  }, [openAt, sessions, unpicked, pick, lastCwd]);
}
