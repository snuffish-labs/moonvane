import { useEffect, useRef } from "react";

/**
 * Does what the way into the session asked for (`land` in window/route.ts), once the chat is `ready` for it. `arrive`
 * is called after the draw that made it so, and returns what calls it off. What you press before then comes first: you
 * stay where that puts you.
 */
export function useArrival(asked: boolean, ready: boolean, arrive: () => () => void, onLanded: () => void): void {
  const latest = useRef({ arrive, onLanded });
  latest.current = { arrive, onLanded };
  useEffect(() => {
    if (!asked) return;
    if (ready) return latest.current.arrive();
    const drop = () => latest.current.onLanded();
    window.addEventListener("keydown", drop);
    window.addEventListener("pointerdown", drop);
    return () => {
      window.removeEventListener("keydown", drop);
      window.removeEventListener("pointerdown", drop);
    };
  }, [asked, ready]);
}
