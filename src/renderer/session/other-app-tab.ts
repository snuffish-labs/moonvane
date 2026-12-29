// The tab of another app on the computer that Claude uses in the session (plan CU2): whether it stands before the
// running app and the surfaces. What it shows is OtherAppPane's.

import { type RefObject, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { OtherAppShown } from "../../shared/other-app.js";
import type { SurfaceCommand } from "../surface/surface-commands.js";
import { type useAppTab, whenBack } from "./app-tab.js";

/** What main says of the app that Claude used last in the session; null while there is none. */
export function useOtherApp(
  /** Undefined where nothing runs. */
  onShown: ((fn: (shown: OtherAppShown | null) => void) => () => void) | undefined,
): OtherAppShown | null {
  const [shown, setShown] = useState<OtherAppShown | null>(null);
  useEffect(() => onShown?.(setShown), [onShown]);
  return shown;
}

/** `surfaces`: the stage has some to show. `waiting` names those that wait for the user. `setHidden` hides the stage, or brings it back. */
export function useOtherAppTab(
  place: RefObject<HTMLElement | null>,
  shown: OtherAppShown | null,
  running: ReturnType<typeof useAppTab>,
  surfaces: boolean,
  waiting: readonly string[],
  setHidden: (hidden: boolean) => void,
) {
  const [picked, setPicked] = useState(false);
  const front = shown !== null && !running.front && (picked || !surfaces);
  const show = () => {
    running.behind();
    setPicked(true);
  };
  const behind = useCallback(() => setPicked(false), []);
  const onUse = useEffectEvent(() => {
    // Before what is there, but not before a surface that waits for you.
    if (waiting.length === 0) show();
    setHidden(false);
  });
  // In front with no surface left, it stays there for one that comes later.
  const nothingShows = shown !== null && !surfaces && !running.front && !picked;
  useEffect(() => {
    if (nothingShows) setPicked(true);
  }, [nothingShows]);
  // Once for each app in each turn: you may have gone to another tab since.
  const used = shown?.using ? shown.app.id : null;
  useEffect(() => {
    if (used !== null) onUse();
  }, [used]);
  // The running app came forward, by its key or by Claude.
  useEffect(() => {
    if (running.front) behind();
  }, [running.front, behind]);
  // As with the running app: a surface that starts to wait comes before it.
  const waited = useRef(waiting);
  const ids = waiting.join("\n");
  useEffect(() => {
    const now = ids.split("\n").filter(Boolean);
    const fresh = now.some((id) => !waited.current.includes(id));
    if (front && fresh) return whenBack(place.current, behind);
    waited.current = now;
    return undefined;
  }, [front, ids, place, behind]);
  /** Puts it behind for a command about a surface. True when that was all: the next surface is the one shown before it. */
  const onCommand = useCallback(
    ({ kind }: SurfaceCommand, stageShown: boolean): boolean => {
      if (kind !== "next-surface" && kind !== "show-surface" && kind !== "pin" && kind !== "unpin") return false;
      behind();
      return kind === "next-surface" && front && stageShown && surfaces;
    },
    [behind, front, surfaces],
  );
  return { front, show, behind, onCommand };
}
