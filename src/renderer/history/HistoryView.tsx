import { SEARCH_MIN, type SessionMatch, type StoredSession } from "@kladler/core/protocol";
import { useEffect, useState } from "react";
import type { HistoryBridge } from "../../ipc.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";
import "./history.css";

/** Typing pauses this long before the transcript search runs: it reads every transcript file. */
const SEARCH_DELAY_MS = 250;

/** A row of History: a past session, with the transcript's words around a match when the search found one there. */
export interface HistoryRow {
  session: StoredSession;
  snippet: string | null;
}

/**
 * The sessions History shows for `query`: all of them with no query, else those whose title or folder holds it, and
 * those whose transcript does (`matches`, from the transcript search). Newest first, as Claude Code lists them.
 */
export function historyRows(
  sessions: readonly StoredSession[],
  query: string,
  matches: readonly SessionMatch[],
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const snippets = new Map(matches.map((m) => [m.sessionId, m.snippet]));
  return sessions.flatMap((session) => {
    const snippet = snippets.get(session.sessionId) ?? null;
    const named = `${session.title} ${session.cwd}`.toLowerCase().includes(q);
    return !q || named || snippet !== null ? [{ session, snippet }] : [];
  });
}

/** The transcript search's matches for `query`, once typing pauses; none below SEARCH_MIN characters. */
function useMatches(
  history: HistoryBridge,
  sessions: readonly StoredSession[] | null,
  query: string,
  onError: (message: string) => void,
): SessionMatch[] {
  const [matches, setMatches] = useState<SessionMatch[]>([]);
  useEffect(() => {
    setMatches((m) => (m.length === 0 ? m : []));
    if (query.trim().length < SEARCH_MIN || !sessions?.length) return;
    let current = true;
    const t = setTimeout(() => {
      history
        .search(
          query,
          sessions.map((s) => s.sessionId),
        )
        .then(
          (found) => current && setMatches(found),
          (err: unknown) => current && onError(`Couldn't search the transcripts: ${errorText(err)}`),
        );
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [history, sessions, query, onError]);
  return matches;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * History (⌘Y, plan M2): Claude Code's past sessions in every project, searched by title, folder and transcript.
 * Reopen goes on with one in its folder; the window then shows that session.
 */
export function HistoryView({
  history,
  now,
  onReopened,
}: {
  history: HistoryBridge;
  now: number;
  onReopened: (id: string) => void;
}) {
  const [sessions, setSessions] = useState<StoredSession[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  useEffect(() => {
    history.list().then(setSessions, (err: unknown) => setError(`Couldn't read the history: ${errorText(err)}`));
  }, [history]);
  const matches = useMatches(history, sessions, query, setError);
  const rows = sessions ? historyRows(sessions, query, matches) : [];

  const reopen = async (id: string) => {
    setReopening(id);
    setError(null);
    try {
      onReopened(await history.reopen(id));
    } catch (err) {
      setError(`Couldn't reopen the session: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };

  return (
    <section className="kd-history" aria-label="History">
      <h1 className="kd-history-title">History</h1>
      <input
        className="kd-history-find"
        type="search"
        aria-label="Search titles and transcripts"
        placeholder="Search titles and transcripts"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && (
        <p className="kd-history-error" role="alert">
          {error}
        </p>
      )}
      {sessions === null && !error && <p className="kd-history-note">Reading Claude Code's history…</p>}
      {sessions?.length === 0 && <p className="kd-history-note">No past sessions yet.</p>}
      {sessions && sessions.length > 0 && rows.length === 0 && (
        <p className="kd-history-note">No session matches “{query.trim()}”.</p>
      )}
      <ul className="kd-history-list">
        {rows.map(({ session, snippet }) => (
          <li key={session.sessionId}>
            <button
              type="button"
              className="kd-history-row"
              disabled={reopening !== null}
              onClick={() => void reopen(session.sessionId)}
            >
              <span className="kd-history-name">{session.title}</span>
              <span className="kd-history-meta">
                {folderName(session.cwd)}
                {session.gitBranch && ` · ${session.gitBranch}`} · {ageOf(Math.max(0, now - session.lastModified))}
                {reopening === session.sessionId && " · Reopening…"}
              </span>
              <span className="kd-history-path">{shortPath(session.cwd)}</span>
              {snippet && <span className="kd-history-snippet">{snippet}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
