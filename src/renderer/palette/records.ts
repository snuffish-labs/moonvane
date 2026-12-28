// The palette's screens and decisions (plan M2 H2, DL3): what past sessions made. A screen reopens its session; a
// decision opens in History.

import { useEffect, useState } from "react";
import type { HistoryBridge, PastDecision, PastScreen, PastSession } from "../../shared/ipc.js";
import type { Place } from "../../shared/place.js";
import { errorText } from "../error-text.js";
import { decisionText } from "../history/decision-text.js";
import { folderName } from "../window/sessions.js";

/** A screen or decision record of a past session, as the palette lists it. */
export interface PastRecord {
  /** Unique across the records. */
  id: string;
  label: string;
  /** The session it came from. */
  detail: string;
  sessionId: string;
  /** Set on a decision: what History opens on, and the place its session was in, null when nobody knows. */
  decision?: PastDecision & { place: Place | null };
  /** A decision's repository, what was decided and why, searched as written. */
  text?: string;
}

/**
 * The screens and decisions of the past sessions Claude Code still lists: the decisions of the repository `folder` is
 * in, then the screens, then the other decisions, each newest first. A decision's label says when it no longer holds.
 * Those of an archived session are left out, as History leaves them out.
 */
export function pastRecords(
  sessions: readonly PastSession[],
  screens: readonly PastScreen[],
  decisions: readonly PastDecision[],
  archived: readonly string[],
  folder: string | null,
): PastRecord[] {
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  const repository = sessions.find((s) => s.cwd === folder)?.repository ?? folder;
  const screenRecords = screens.flatMap((s): PastRecord[] => {
    const session = byId.get(s.sessionId);
    if (!session) return [];
    const label = s.file.replace(/\.html$/i, "");
    return [{ id: `screen-${s.sessionId}-${s.file}`, label, detail: session.title, sessionId: s.sessionId }];
  });
  const here: PastRecord[] = [];
  const elsewhere: PastRecord[] = [];
  for (const d of decisions) {
    const session = byId.get(d.sessionId);
    if (!session || archived.includes(d.sessionId)) continue;
    (session.repository === repository ? here : elsewhere).push({
      id: `decision-${d.sessionId}-${d.id}-${d.topic}`,
      label: `${d.id} ${d.topic}${d.status === "active" ? "" : ` (${d.status})`}`,
      detail: session.title,
      sessionId: d.sessionId,
      decision: { ...d, place: session.place },
      // Not in the label's words: a repository's name finds its sessions first.
      text: `${folderName(session.repository).toLowerCase()}\n${decisionText(d)}`,
    });
  }
  return [...here, ...screenRecords, ...elsewhere];
}

/**
 * The past sessions' screens and decisions, read once while the palette is open; none until they load. `folder` is the
 * last shown session's, whose repository's decisions come first.
 */
export function usePastRecords(
  history: HistoryBridge,
  folder: string | null,
  onError: (message: string) => void,
): PastRecord[] {
  const [records, setRecords] = useState<PastRecord[]>([]);
  useEffect(() => {
    let current = true;
    Promise.all([history.list(), history.screens(), history.decisions(), history.archived()]).then(
      ([sessions, screens, decisions, archived]) =>
        current && setRecords(pastRecords(sessions, screens, decisions, archived, folder)),
      (err: unknown) => current && onError(`Couldn't read past surfaces and decisions: ${errorText(err)}`),
    );
    return () => {
      current = false;
    };
  }, [history, folder, onError]);
  return records;
}
