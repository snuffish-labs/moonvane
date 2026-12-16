// The palette's screens and decision records (plan M2 H2): what past sessions made, each reopening its session.

import { useEffect, useState } from "react";
import type { HistoryBridge, PastDecision, PastScreen, PastSession } from "../../ipc.js";

/** A screen or decision record of a past session, as the palette lists it. */
export interface PastRecord {
  /** Unique across the records. */
  id: string;
  label: string;
  /** The session it came from. */
  detail: string;
  sessionId: string;
}

/**
 * The screens and decision records of the past sessions Claude Code still lists, screens first, each newest first. A
 * record's label says when it no longer holds.
 */
export function pastRecords(
  sessions: readonly PastSession[],
  screens: readonly PastScreen[],
  decisions: readonly PastDecision[],
): PastRecord[] {
  const titles = new Map(sessions.map((s) => [s.sessionId, s.title]));
  const record = (sessionId: string, id: string, label: string): PastRecord[] => {
    const title = titles.get(sessionId);
    return title === undefined ? [] : [{ id, label, detail: title, sessionId }];
  };
  return [
    ...screens.flatMap((s) => record(s.sessionId, `screen-${s.sessionId}-${s.file}`, s.file.replace(/\.html$/i, ""))),
    ...decisions.flatMap((d) =>
      record(
        d.sessionId,
        `decision-${d.sessionId}-${d.id}-${d.topic}`,
        `${d.id} ${d.topic}${d.status === "active" ? "" : ` (${d.status})`}`,
      ),
    ),
  ];
}

/** The past sessions' screens and records, read once while the palette is open; none until they load. */
export function usePastRecords(history: HistoryBridge, onError: (message: string) => void): PastRecord[] {
  const [records, setRecords] = useState<PastRecord[]>([]);
  useEffect(() => {
    let current = true;
    Promise.all([history.list(), history.screens(), history.decisions()]).then(
      ([sessions, screens, decisions]) => current && setRecords(pastRecords(sessions, screens, decisions)),
      (err: unknown) =>
        current && onError(`Couldn't read past screens and decisions: ${err instanceof Error ? err.message : err}`),
    );
    return () => {
      current = false;
    };
  }, [history, onError]);
  return records;
}
