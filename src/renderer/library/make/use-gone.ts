import { useEffect, useRef } from "react";

/** Whether you left the view: what it began goes on, and has no place there to say how it ended. */
export function useGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return gone;
}
