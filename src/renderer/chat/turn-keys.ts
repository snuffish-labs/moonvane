// What the log knows a turn by. Removing a turn, and putting it back, goes on in a copy of the conversation, whose
// messages have other ids: by those the turns you opened would fold, and the newest would read as one that just came.

import { useCallback, useMemo, useRef } from "react";
import { idOf, type Turn } from "./turn.js";

/** By the turn's id. */
type Keys = ReadonlyMap<string, { key: string; startedAt: number | undefined }>;

/** Each turn's key: the one it had, also under another id where it began at the same moment, else its id. */
export function turnKeys(turns: readonly Turn[], had: Keys): Keys {
  const ids = new Set(turns.map(idOf));
  const gone = [...had].flatMap(([id, turn]) => (ids.has(id) ? [] : [turn]));
  return new Map(
    turns.map((t) => {
      const id = idOf(t);
      const startedAt = t.info?.startedAt;
      const same = startedAt === undefined ? [] : gone.filter((g) => g.startedAt === startedAt);
      return [id, { key: (had.get(id) ?? (same.length === 1 ? same[0] : undefined))?.key ?? id, startedAt }];
    }),
  );
}

export function useTurnKeys(turns: readonly Turn[]): (turn: Turn) => string {
  const last = useRef<Keys>(new Map());
  const keys = useMemo(() => turnKeys(turns, last.current), [turns]);
  last.current = keys;
  return useCallback((turn) => keys.get(idOf(turn))?.key ?? idOf(turn), [keys]);
}
