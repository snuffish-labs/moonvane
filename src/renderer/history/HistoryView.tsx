import { SEARCH_MIN, type SessionMatch, type SessionPreview, type StoredSession } from "@kladler/core/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useEffect, useRef, useState } from "react";
import type { HistoryBridge, PastSession } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";
import { modKey } from "../keys.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";
import "./history.css";

/** Typing pauses this long before the transcript search runs: it reads every transcript file. */
const SEARCH_DELAY_MS = 250;

/** A row of History: a past session, with the transcript's words around a match when the search found one there. */
export interface HistoryRow {
  session: PastSession;
  snippet: string | null;
}

/**
 * The sessions History shows for `query`: all of them with no query, else those whose title or folder holds it, and
 * those whose transcript does (`matches`, from the transcript search); only `folder`'s with one. Newest first, as
 * Claude Code lists them.
 */
export function historyRows(
  sessions: readonly PastSession[],
  query: string,
  matches: readonly SessionMatch[],
  folder: string | null,
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const snippets = new Map(matches.map((m) => [m.sessionId, m.snippet]));
  return sessions.flatMap((session) => {
    if (folder !== null && session.cwd !== folder) return [];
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

type Preview = { preview: SessionPreview } | { error: string };

/** The preview of the past session `id`, read once per session while History is open; null while it reads. */
function usePreview(history: HistoryBridge, id: string | null): Preview | null {
  const read = useRef(new Map<string, Preview>());
  const [, setRead] = useState(0);
  useEffect(() => {
    if (id === null || read.current.has(id)) return;
    let current = true;
    const keep = (p: Preview) => {
      read.current.set(id, p);
      if (current) setRead((n) => n + 1);
    };
    history.preview(id).then(
      (preview) => keep({ preview }),
      (err: unknown) => keep({ error: `Couldn't read this conversation: ${errorText(err)}` }),
    );
    return () => {
      current = false;
    };
  }, [history, id]);
  return id === null ? null : (read.current.get(id) ?? null);
}

/** A word for a POSIX shell: in single quotes, with any single quote closed, escaped and reopened. */
const shellWord = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/** The terminal command that goes on with a past session in Claude Code's CLI, in its own folder. */
export const cliCommand = (session: StoredSession) =>
  `cd ${shellWord(session.cwd)} && claude --resume ${session.sessionId}`;

/** Back to CLI: copies the command that resumes the session in a terminal, and says whether it worked. */
function BackToCli({ session }: { session: StoredSession }) {
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(cliCommand(session)).then(
      () => setSaid({ text: "Copied. Paste it in a terminal to go on there.", failed: false }),
      (err: unknown) => setSaid({ text: `Couldn't copy the command: ${errorText(err)}`, failed: true }),
    );
  return (
    <div className="kd-history-cli">
      <Button variant="quiet" onClick={() => void copy()}>
        Back to CLI
      </Button>
      {said && (
        <span className={said.failed ? "kd-history-error" : "kd-history-note"} role={said.failed ? "alert" : "status"}>
          {said.text}
        </span>
      )}
    </div>
  );
}

/** The picked session's preview: how it started, where the search matched, and its last messages. */
function PreviewPane({ row, preview, now }: { row: HistoryRow; preview: Preview | null; now: number }) {
  const { session, snippet } = row;
  return (
    <aside className="kd-history-preview" aria-label="Preview">
      <h2 className="kd-history-preview-title">{session.title}</h2>
      <p className="kd-history-meta">
        {shortPath(session.cwd)}
        {session.gitBranch && ` · ${session.gitBranch}`} · {ageOf(Math.max(0, now - session.lastModified))}
      </p>
      <BackToCli key={session.sessionId} session={session} />
      {snippet && (
        <>
          <h3 className="kd-history-preview-head">Matches the search</h3>
          <p className="kd-history-snippet">{snippet}</p>
        </>
      )}
      {preview === null && <p className="kd-history-note">Reading the conversation…</p>}
      {preview && "error" in preview && (
        <p className="kd-history-error" role="alert">
          {preview.error}
        </p>
      )}
      {preview && "preview" in preview && (
        <>
          {preview.preview.first && (
            <>
              <h3 className="kd-history-preview-head">Started with</h3>
              <p className="kd-history-preview-text">{preview.preview.first}</p>
            </>
          )}
          {preview.preview.recent.length > 0 && <h3 className="kd-history-preview-head">Last messages</h3>}
          <ol className="kd-history-preview-lines">
            {preview.preview.recent.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id, and a past conversation never reorders
              <li key={i} className="kd-history-preview-line">
                <span className="kd-history-preview-who">{line.role === "user" ? "You" : "Claude"}</span>
                <p className="kd-history-preview-text">{line.text}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}

/**
 * Which past sessions History lists: every one, those that showed screens, the last shown session's folder's, or the
 * archived ones.
 */
type Scope = "all" | "screens" | "project" | "archived";

/** All, and Screens, This project and Archived when there is something to show under them; nothing with All alone. */
function ScopePicker(props: {
  scope: Scope;
  project: string | null;
  anyScreens: boolean;
  anyArchived: boolean;
  onScope: (s: Scope) => void;
}) {
  const { scope, project, anyScreens, anyArchived, onScope } = props;
  const options: { value: Scope; label: string; title?: string }[] = [
    { value: "all", label: "All" },
    ...(anyScreens ? [{ value: "screens" as const, label: "Screens", title: "Sessions that showed screens" }] : []),
    ...(project === null ? [] : [{ value: "project" as const, label: "This project", title: shortPath(project) }]),
    ...(anyArchived ? [{ value: "archived" as const, label: "Archived" }] : []),
  ];
  if (options.length === 1) return null;
  return (
    <RadioGroup
      className="kd-segmented kd-history-scope"
      aria-label="Show"
      value={scope}
      onValueChange={(v) => onScope(options.find((o) => o.value === v)?.value ?? "all")}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={o.value} className="kd-segment" title={o.title}>
          <Radio value={o.value} className="kd-sr-only" />
          {o.label}
        </label>
      ))}
    </RadioGroup>
  );
}

/** The archived past sessions' ids (null while they load), and archiving or restoring one. */
function useArchived(
  history: HistoryBridge,
  onError: (message: string) => void,
): [ReadonlySet<string> | null, (id: string, archived: boolean) => void] {
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    history.archived().then(
      (list) => setIds(new Set(list)),
      (err: unknown) => onError(`Couldn't read the archived sessions: ${errorText(err)}`),
    );
  }, [history, onError]);
  const change = (id: string, archived: boolean) => {
    history.archive(id, archived).then(
      (list) => setIds(new Set(list)),
      (err: unknown) => onError(`Couldn't ${archived ? "archive" : "restore"} the session: ${errorText(err)}`),
    );
  };
  return [ids, change];
}

const showedScreens = (s: PastSession) => s.screens > 0;

/** "3 screens", for a past session's line; nothing when it showed none. */
const screensText = (n: number) => (n === 0 ? "" : ` · ${n} ${n === 1 ? "screen" : "screens"}`);

/** The scope History shows, with nothing left under it showing all, and the rows it lists there. */
function listed(
  sessions: readonly PastSession[] | null,
  archived: ReadonlySet<string> | null,
  by: { chosen: Scope; project: string | null; query: string; matches: readonly SessionMatch[] },
): { scope: Scope; rows: HistoryRow[] } {
  const live = (sessions ?? []).filter((s) => !archived?.has(s.sessionId));
  const empty =
    (by.chosen === "project" && by.project === null) ||
    (by.chosen === "archived" && !archived?.size) ||
    (by.chosen === "screens" && !live.some(showedScreens));
  const scope = empty ? "all" : by.chosen;
  if (!sessions) return { scope, rows: [] };
  const pool =
    scope === "archived"
      ? sessions.filter((s) => archived?.has(s.sessionId))
      : live.filter((s) => scope !== "screens" || showedScreens(s));
  return { scope, rows: historyRows(pool, by.query, by.matches, scope === "project" ? by.project : null) };
}

/**
 * History (⌘Y, plan M2): Claude Code's past sessions in every project, searched by title, folder and transcript.
 * Reopen (↵) goes on with one in its folder; Continue in a new session (⌘↵) starts one from a copy of its conversation.
 * The window then shows that session.
 */
export function HistoryView({
  history,
  mac,
  now,
  project,
  onReopened,
}: {
  history: HistoryBridge;
  mac: boolean;
  now: number;
  /** The folder of the session the window showed last, for the This project filter; null with none. */
  project: string | null;
  /** The window's session that goes on with the chosen one, reopened or continued in a new session. */
  onReopened: (id: string) => void;
}) {
  const [sessions, setSessions] = useState<PastSession[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  // The row the preview shows: the one last pointed at or focused, else the first.
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    history.list().then(setSessions, (err: unknown) => setError(`Couldn't read the history: ${errorText(err)}`));
  }, [history]);
  const matches = useMatches(history, sessions, query, setError);
  const [archived, archive] = useArchived(history, setError);
  const [chosen, setScope] = useState<Scope>("all");
  const { scope, rows } = listed(sessions, archived, { chosen, project, query, matches });
  const shown = rows.find((r) => r.session.sessionId === picked) ?? rows[0];
  const preview = usePreview(history, shown?.session.sessionId ?? null);

  // Reopen goes on with the session itself; Continue starts a new one from a copy of its conversation.
  const open = async (id: string, how: "reopen" | "continueFrom") => {
    setReopening(id);
    setError(null);
    try {
      onReopened(await history[how](id));
    } catch (err) {
      setError(`Couldn't ${how === "reopen" ? "reopen the session" : "continue in a new session"}: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };

  return (
    <section className="kd-history" aria-label="History">
      <div className="kd-history-main">
        <h1 className="kd-history-title">History</h1>
        <input
          className="kd-history-find"
          type="search"
          aria-label="Search titles and transcripts"
          placeholder="Search titles and transcripts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ScopePicker
          scope={scope}
          project={project}
          anyScreens={sessions?.some((s) => showedScreens(s) && !archived?.has(s.sessionId)) ?? false}
          anyArchived={(archived?.size ?? 0) > 0}
          onScope={setScope}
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
            <li
              key={session.sessionId}
              className="kd-history-item"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || reopening !== null) return;
                e.preventDefault();
                void open(session.sessionId, "continueFrom");
              }}
            >
              <button
                type="button"
                className="kd-history-row"
                disabled={reopening !== null}
                onClick={() => void open(session.sessionId, "reopen")}
                onFocus={() => setPicked(session.sessionId)}
                onMouseEnter={() => setPicked(session.sessionId)}
              >
                <span className="kd-history-name">{session.title}</span>
                <span className="kd-history-meta">
                  {folderName(session.cwd)}
                  {session.gitBranch && ` · ${session.gitBranch}`} · {ageOf(Math.max(0, now - session.lastModified))}
                  {screensText(session.screens)}
                  {reopening === session.sessionId && " · Opening…"}
                </span>
                <span className="kd-history-path">{shortPath(session.cwd)}</span>
                {snippet && <span className="kd-history-snippet">{snippet}</span>}
              </button>
              <Button
                variant="quiet"
                kbd={modKey(mac, "↵")}
                disabled={reopening !== null}
                onClick={() => void open(session.sessionId, "continueFrom")}
              >
                Continue in a new session
              </Button>
              <Button variant="quiet" onClick={() => archive(session.sessionId, scope !== "archived")}>
                {scope === "archived" ? "Restore" : "Archive"}
              </Button>
            </li>
          ))}
        </ul>
      </div>
      {shown && <PreviewPane row={shown} preview={preview} now={now} />}
    </section>
  );
}
