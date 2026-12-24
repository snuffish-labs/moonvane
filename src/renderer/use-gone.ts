import { type RefObject, useEffect, useRef } from "react";

/** Whether the component is gone, for what comes back after it: what it would say then has to be said elsewhere. */
export function useGone(): RefObject<boolean> {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return gone;
}
