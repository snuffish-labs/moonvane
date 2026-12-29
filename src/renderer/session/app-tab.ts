// The running app's tab on a session's stage (plan LD3, decision 2384): whether it is there, and whether it stands before
// the surfaces. What it shows is AppPane's.

import { type RefObject, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { AppPage } from "../../shared/app-pane.js";
import type { SurfaceCommand } from "../surface/surface-commands.js";
import { closeUnlessWriting } from "./agents-pane.js";

/** Calls `leave` at once, or once the user comes back to the window from the app's page, where they may be typing. */
export function whenBack(place: HTMLElement | null, leave: () => void): (() => void) | undefined {
  if (document.hasFocus()) return closeUnlessWriting(place, leave);
  let off: (() => void) | undefined;
  const back = () => {
    off = closeUnlessWriting(place, leave);
  };
  window.addEventListener("focus", back, { once: true });
  return () => {
    window.removeEventListener("focus", back);
    off?.();
  };
}

/**
 * What stands before the surfaces goes behind one that starts to wait for an answer; those that waited when it came to
 * the front don't take its place. `waiting` names them.
 */
export function useGivesWay(
  front: boolean,
  waiting: readonly string[],
  place: RefObject<HTMLElement | null>,
  behind: () => void,
): void {
  const waited = useRef(waiting);
  const leave = useEffectEvent(behind);
  // Every change to a surface makes a new list, often of the same ones.
  const ids = waiting.join("\n");
  useEffect(() => {
    const now = ids.split("\n").filter(Boolean);
    const fresh = now.some((id) => !waited.current.includes(id));
    if (front && fresh) return whenBack(place.current, () => leave());
    waited.current = now;
    return undefined;
  }, [front, ids, place]);
}

/**
 * `offered`: not in a pull request's review or a coordinator, which have no app of their own. `surfaces`: the stage has
 * some to show. `waiting` names those that wait for the user. `setHidden` hides the stage, or brings it back.
 */
export function useAppTab(
  place: RefObject<HTMLElement | null>,
  offered: boolean,
  surfaces: boolean,
  waiting: readonly string[],
  /** Hears of the session's page, now and after each change; undefined where nothing runs. */
  onPage: ((fn: (page: AppPage | null) => void) => () => void) | undefined,
  setHidden: (hidden: boolean) => void,
) {
  const [state, setState] = useState<"closed" | "behind" | "front">("closed");
  const open = state !== "closed";
  const front = open && (state === "front" || !surfaces);
  const onClaudes = useEffectEvent(() => {
    // Before the surfaces, but not before one that waits for you.
    setState(waiting.length > 0 ? "behind" : "front");
    setHidden(false);
  });
  useEffect(() => {
    if (!offered || !onPage) return;
    let had = false;
    return onPage((page) => {
      if (page?.by === "claude" && !had) onClaudes();
      had = page !== null;
    });
  }, [onPage, offered]);
  const show = useCallback(() => setState("front"), []);
  const close = useCallback(() => setState("closed"), []);
  const behind = useCallback(() => setState((now) => (now === "front" ? "behind" : now)), []);
  useGivesWay(front, waiting, place, behind);
  // Alone again it is in front, so a surface that comes later finds it there.
  useEffect(() => {
    if (!surfaces) setState((now) => (now === "behind" ? "front" : now));
  }, [surfaces]);
  /** Does what a command asks of the app's tab. False when it is for the rest of the stage, also or only. */
  const onCommand = useCallback(
    (cmd: SurfaceCommand, stageShown: boolean, setHidden: (hidden: boolean) => void): boolean => {
      const shown = front && stageShown;
      const toggles = cmd.kind === "toggle-app";
      if (toggles || cmd.kind === "show-app") {
        if (!offered) return true;
        if (shown && toggles) close();
        else {
          show();
          setHidden(false);
        }
        return true;
      }
      const next = cmd.kind === "next-surface";
      if (next || cmd.kind === "show-surface" || cmd.kind === "pin" || cmd.kind === "unpin") behind();
      // From the app, the next surface is the one that was shown before it.
      return next && shown && surfaces;
    },
    [offered, front, surfaces, show, close, behind],
  );
  return { onCommand, open, front, show, close, behind };
}
