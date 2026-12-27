// Since they parted (decision 2105): what a session's side changed since it parted from the work it would conflict with,
// for one Would conflict line of its row at a time.

import { useCallback, useEffect, useRef, useState } from "react";
import type { AskedScope, ReviewScope } from "../../main/sessions/review.js";
import type { Clash } from "../../ui/components/SessionRow.js";

const NONE: readonly Clash[] = [];

export function useParted(clashes: readonly Clash[] = NONE, scope: ReviewScope) {
  // By its id, since each line has a commit of its own where the two parted.
  const [line, setLine] = useState<string | null>(null);
  const now = clashes.find((c) => c.id === line);
  // Kept once the line has gone, for a read while a box under the code holds Review here.
  const last = useRef<Clash | undefined>(undefined);
  if (now || last.current?.id !== line) last.current = now;
  /**
   * The scope as main is asked for it, from where the forecast says they parted by now, which moves when either side
   * takes the other's work in. Null when the line had gone before it was picked, so another scope is about to be read.
   */
  const asked = useCallback((): AskedScope | null => {
    if (scope !== "parted") return scope;
    return last.current?.id === line ? { parted: last.current.parted } : null;
  }, [scope, line]);
  return {
    asked,
    /** Whether it is one of the scopes: while the row has a line, and while it still shows. */
    isOffered: clashes.length > 0 || scope === "parted",
    /** It shows for a line that went: the work merged, or the other session was archived. */
    isGone: scope === "parted" && !now,
    /** What the diff goes by: another line is another diff. */
    key: scope === "parted" ? `parted ${line}` : scope,
    pick: setLine,
    /** The scope's button: the line picked last, else the row's first. Pressed already, it stays on its own. */
    press: () => {
      if (!now && scope !== "parted") setLine(clashes[0]?.id ?? null);
    },
  };
}

/** Calls `leave` once the line it shows for has gone and nothing is open under the code, which the next scope may lack. */
export function useLeaveParted(isGone: boolean, isOpen: boolean, leave: () => void): void {
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    if (isGone && !isOpen) latest.current();
  }, [isGone, isOpen]);
}
