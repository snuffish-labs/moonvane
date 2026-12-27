import { useEffect, useRef, useState } from "react";
import type { OpenAt } from "../shared/settings.js";
import { errorText } from "./error-text.js";
import { behindOf, type Go, isCover, type Route, type To } from "./window/route.js";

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
): To | null {
  if (openAt !== "last") return { view: openAt };
  const { id } = sessions.find((s) => s.cwd === lastCwd) ?? sessions[0] ?? {};
  return id === undefined ? null : { view: "session", id };
}

/** Whether you haven't gone anywhere yet, but maybe to Settings or the Tour, which any view can be behind. */
const isStart = (route: Route) => {
  const { view, session } = behindOf(route);
  return view === "session" && session.id === null;
};

/**
 * Opens the window on what Open at launch says, once, unless the user has picked something first; Last session waits
 * for the sessions main brings back. Keeps the folder of the session shown, for the next launch.
 */
export function useLaunchView(p: {
  sessions: readonly { id: string; cwd: string }[];
  route: Route;
  go: Go;
  /** The folder of the session shown now, or null. */
  shownCwd: string | null;
  readOpenAt: () => Promise<OpenAt>;
  onError: (message: string) => void;
}): void {
  const { sessions, route, go, shownCwd, readOpenAt, onError } = p;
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
    if (!isStart(route)) {
      done.current = true;
      return;
    }
    const to = launchPick(openAt, sessions, lastCwd);
    if (to === null) return;
    done.current = true;
    // A notification's click can go elsewhere after the draw `route` is from, before this runs.
    go((from) => (isStart(from) ? to : null));
    const { view } = route;
    if (isCover(view)) go({ view });
  }, [openAt, sessions, route, go, lastCwd]);
}
