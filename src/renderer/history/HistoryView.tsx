import {
  type PreviewLine,
  SEARCH_MIN,
  type SessionMatch,
  type SessionPreview,
  type StoredSession,
} from "@moonvane/core/protocol";
import type { DslNode, JsonObject } from "@moonvane/dsl";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type CSSProperties, Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HandoffBridge, HistoryBridge, PastDecision, PastScreen, PastSession } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { copyText, type Report, ReportButton } from "../../ui/components/ReportButton.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { writerName } from "../chat/said.js";
import { cliCommand } from "../cli-command.js";
import { fuzzyMatches } from "../fuzzy.js";
import { usePointerMoved } from "../in-view.js";
import { modKey } from "../keys.js";
import { usePanelSize, useWidth } from "../panel-size.js";
import { CopyDslButton } from "../surface/CopyDslButton.js";
import { OpenSurfaceButton } from "../surface/OpenSurfaceButton.js";
import { SaveTemplateButton } from "../surface/SaveTemplateButton.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";
import "./history.css";
import type { PastPlan } from "../../main/plans/plans.js";
import { decisionRecord } from "./decision-record.js";
import { decisionText } from "./decision-text.js";
import { plainText } from "./plain-text.js";
import { type HandoffActions, HandoffPreview, PlanPreview, type PlanRow, PlanRowText, planRows } from "./plans.js";

/** Typing pauses this long before the transcript search runs: it reads every transcript file. */
const SEARCH_DELAY_MS = 250;

/** A row of History: a past session, with the transcript's words around a match when the search found one there. */
export interface HistoryRow {
  session: PastSession;
  snippet: string | null;
  /** Under Screens: the screen this row is, shown in `session`. */
  screen?: PastScreen;
  /** Under Decisions: the decision this row is, made in `session`. */
  decision?: PastDecision;
  /** Under Plans: the plan's header, or one of its phases, run in `session`. */
  plan?: PlanRow;
}

/**
 * The sessions History shows for `query`: all of them with no query, else those whose title or folder holds it, and
 * those whose transcript does (`matches`, from the transcript search). Newest first, as Claude Code lists them.
 */
export function historyRows(
  sessions: readonly PastSession[],
  query: string,
  matches: readonly SessionMatch[],
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const snippets = new Map(matches.map((m) => [m.sessionId, m.snippet]));
  return sessions.flatMap((session) => {
    const snippet = snippets.get(session.sessionId) ?? null;
    const named = fuzzyMatches(q, `${session.title} ${session.review ? session.review.where : session.cwd}`);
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

/** Copies the command that resumes the session in a terminal, once its folder is there, and says whether it worked. */
const copyCliCommand = (history: HistoryBridge, session: StoredSession): Promise<Report> =>
  history.bringBack(session.sessionId).then(
    () => copyText(cliCommand(session), "Copied. Paste it in a terminal to go on there.", "the command"),
    (err: unknown) => ({ text: `Couldn't copy the command: ${errorText(err)}`, failed: true }),
  );

/** Copies a past decision as a Markdown decision record, and says whether it worked. */
const copyRecord = (decision: PastDecision, session: StoredSession): Promise<Report> =>
  copyText(
    decisionRecord(decision, session.title),
    "Copied. Paste it where your repository keeps its decisions.",
    "the decision record",
  );

/** The folder a past session ran in; a review's is a clone's worktree, so its pull request's branch instead. */
const placeOf = ({ review, cwd }: PastSession) => (review ? review.where : shortPath(cwd));

/** What the preview's buttons do to its session; `busy` while one is reopening or continuing. */
interface PreviewActions {
  mac: boolean;
  busy: boolean;
  archived: boolean;
  open: (how: "reopen" | "continueFrom") => void;
  archive: () => void;
}

/** A decision's answer: what was picked, by name, what the user wrote with it, and the whole as a record to copy. */
function DecisionAnswer({ decision, session }: { decision: PastDecision; session: PastSession }) {
  const parts = [
    { head: "Picked", lines: decision.picked },
    { head: "Your note", lines: decision.note ? [decision.note] : [] },
    { head: "Your comments", lines: decision.comments },
  ];
  return (
    <>
      {parts
        .filter((p) => p.lines.length > 0)
        .map((p) => (
          <Fragment key={p.head}>
            <h3 className="kd-history-preview-head">{p.head}</h3>
            <p className="kd-history-preview-text">{p.lines.join("\n")}</p>
          </Fragment>
        ))}
      <div className="kd-history-actions">
        <ReportButton label="Copy as decision record" variant="secondary" run={() => copyRecord(decision, session)} />
      </div>
    </>
  );
}

/** The sessions a past surface can be shown in again: a new one, and the one the window showed last, while it runs. */
interface SurfaceSessions {
  last: LastSession | undefined;
  openInNew: (cwd: string, message: string) => Promise<void>;
}

/** The session the window showed last; `open` shows it and sends it a message. */
export interface LastSession {
  name: string;
  open: (message: string) => Promise<void>;
}

/** What a past surface can be used for again. */
function SurfaceActions(props: { cwd: string; surface: DslNode; data: JsonObject; sessions: SurfaceSessions }) {
  const { cwd, surface, data, sessions } = props;
  const { last } = sessions;
  return (
    <div className="kd-history-actions">
      <OpenSurfaceButton
        label="Open in a new session"
        variant="secondary"
        surface={surface}
        data={data}
        open={(message) => sessions.openInNew(cwd, message)}
      />
      {last && (
        <OpenSurfaceButton
          label={`Open in “${last.name}”`}
          variant="secondary"
          surface={surface}
          data={data}
          open={last.open}
        />
      )}
      <CopyDslButton surface={surface} data={data} />
      <SaveTemplateButton cwd={cwd} surface={surface} data={data} />
    </div>
  );
}

function SurfaceHistoryReplay({ row, sessions }: { row: HistoryRow; sessions: SurfaceSessions }) {
  const source = row.decision ?? row.screen;
  if (!source || (!source.surface && !source.dsl && !source.replyDsl)) return null;
  return (
    <div className="kd-history-surface-replay">
      {row.decision && <DecisionAnswer key={rowKey(row)} decision={row.decision} session={row.session} />}
      {row.screen?.picks && row.screen.picks.length > 0 && (
        <>
          <h3 className="kd-history-preview-head">Picked</h3>
          <p className="kd-history-preview-text">{row.screen.picks.join(", ")}</p>
        </>
      )}
      {source.replyDsl && (
        <>
          <h3 className="kd-history-preview-head">Recorded reply</h3>
          <pre className="kd-history-reply-dsl">{source.replyDsl}</pre>
        </>
      )}
      {(source.surface || source.dsl) && (
        <>
          <h3 className="kd-history-preview-head">Surface snapshot</h3>
          <SurfaceRenderer
            {...(source.surface ? { surface: source.surface } : {})}
            {...(!source.surface && source.dsl ? { dsl: source.dsl } : {})}
            data={source.data ?? {}}
            readOnly
          />
          {source.surface && (
            <SurfaceActions
              key={rowKey(row)}
              sessions={sessions}
              cwd={row.session.cwd}
              surface={source.surface}
              data={source.data ?? {}}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * The picked session's preview: its actions, how it started, where the search matched, and its last messages.
 * The actions act on this session, so the list's rows stay one target each.
 */
function PreviewPane(props: {
  row: HistoryRow;
  preview: Preview | null;
  now: number;
  surfaces: SurfaceSessions;
  act: PreviewActions & { toCli: () => Promise<Report> };
}) {
  const { row, preview, now, act } = props;
  const { session, snippet } = row;
  return (
    <aside className="kd-history-preview" aria-label="Preview">
      <h2 className="kd-history-preview-title">{session.title}</h2>
      <p className="kd-history-preview-meta">
        {placeOf(session)}
        {!session.review && session.gitBranch && ` · ${session.gitBranch}`} ·{" "}
        {ageOf(Math.max(0, now - session.lastModified))}
      </p>
      <div className="kd-history-actions">
        <Button variant="primary" kbd="↵" disabled={act.busy} onClick={() => act.open("reopen")}>
          Reopen
        </Button>
        {!session.review && (
          <>
            <Button
              variant="secondary"
              kbd={modKey(act.mac, "↵")}
              disabled={act.busy}
              onClick={() => act.open("continueFrom")}
            >
              Continue in a new session
            </Button>
            <ReportButton key={session.sessionId} label="Back to CLI" variant="quiet" run={act.toCli} />
          </>
        )}
        <span className="kd-history-actions-gap" />
        <Button variant="quiet" onClick={act.archive}>
          {act.archived ? "Restore" : "Archive"}
        </Button>
      </div>
      <SurfaceHistoryReplay row={row} sessions={props.surfaces} />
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
              <p className="kd-history-preview-text">{plainText(preview.preview.first)}</p>
            </>
          )}
          {preview.preview.recent.length > 0 && <h3 className="kd-history-preview-head">Last messages</h3>}
          <ol className="kd-history-preview-lines">
            {preview.preview.recent.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id, and a past conversation never reorders
              <li key={i} className="kd-history-preview-line">
                <span className="kd-history-preview-who">{lineWriter(line)}</span>
                <p className="kd-history-preview-text">{plainText(line.text)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}

/** Who wrote a line of the preview. */
function lineWriter({ role, by }: PreviewLine): string {
  if (by) return writerName(by);
  return role === "user" ? "You" : "Claude";
}

/**
 * What History lists: past sessions with their screens and decision records (All), only the sessions, only the screens,
 * only the decisions, what the last shown session's repository has of all three, or the archived sessions.
 */
type Scope = "all" | "sessions" | "plans" | "screens" | "decisions" | "project" | "archived";

/** The filters History offers, in order; `title` explains one that isn't obvious. */
const SCOPES: { value: Scope; label: string; title?: string }[] = [
  { value: "all", label: "All" },
  { value: "sessions", label: "Sessions" },
  { value: "plans", label: "Plans", title: "Plans run as phases" },
  { value: "screens", label: "Screens", title: "Sessions that showed screens" },
  { value: "decisions", label: "Decisions", title: "Sessions that recorded decisions" },
  { value: "project", label: "This project" },
  { value: "archived", label: "Archived" },
];

/** The filters with something to show under them, All always; nothing with All alone. */
function ScopePicker(props: {
  scope: Scope;
  offered: ReadonlySet<Scope>;
  project: string | null;
  onScope: (s: Scope) => void;
}) {
  const { scope, offered, project, onScope } = props;
  const options = SCOPES.filter((o) => offered.has(o.value));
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
        <label
          key={o.value}
          className="kd-segment"
          title={o.value === "project" && project !== null ? shortPath(project) : o.title}
        >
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

/** " · 3 screens", for a past session's line; nothing when there are none. */
const countText = (n: number, one: string, many: string) => (n === 0 ? "" : ` · ${n} ${n === 1 ? one : many}`);

/** Whether a past session belongs under a filter that narrows the unarchived ones; `project` is a repository. */
const IN_SCOPE: Partial<Record<Scope, (s: PastSession, project: string | null) => boolean>> = {
  screens: (s) => s.screens > 0,
  decisions: (s) => s.decisions > 0,
  project: (s, project) => s.repository === project,
};

/**
 * Screens' rows: each screen of a past session in `sessions`, newest first, those whose name or session's title holds
 * `query` when there is one.
 */
export function screenRows(
  sessions: readonly PastSession[],
  screens: readonly PastScreen[],
  query: string,
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  return screens.flatMap((screen) => {
    const session = byId.get(screen.sessionId);
    if (!session || (q && !fuzzyMatches(q, `${screen.file} ${session.title}`))) return [];
    return [{ session, snippet: null, screen }];
  });
}

/**
 * Whether a decision holds every word of `query`: fuzzily in its names (topic, id, repository, session), as History's
 * other rows match, or as written in what was decided and why, where fuzzy letters would match almost anything.
 */
function decisionMatches(session: PastSession, decision: PastDecision, query: string): boolean {
  const names = `${decision.topic} ${decision.id} ${folderName(session.repository)} ${session.title}`;
  const said = decisionText(decision);
  return query.split(/\s+/).every((word) => said.includes(word) || fuzzyMatches(word, names));
}

/** Decisions' rows: each decision of a past session in `sessions`, newest first, those that match `query`. */
export function decisionRows(
  sessions: readonly PastSession[],
  decisions: readonly PastDecision[],
  query: string,
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  return decisions.flatMap((decision) => {
    const session = byId.get(decision.sessionId);
    if (!session || !decisionMatches(session, decision, q)) return [];
    return [{ session, snippet: null, decision }];
  });
}

/** The screens, decision records and plans of past sessions, read once while History is open; none until they load. */
function useRecords(
  history: HistoryBridge,
  onError: (message: string) => void,
): { screens: PastScreen[]; decisions: PastDecision[]; plans: PastPlan[] } {
  const [screens, setScreens] = useState<PastScreen[]>([]);
  const [decisions, setDecisions] = useState<PastDecision[]>([]);
  const [plans, setPlans] = useState<PastPlan[]>([]);
  useEffect(() => {
    history.plans().then(setPlans, (err: unknown) => onError(`Couldn't read the plans: ${errorText(err)}`));
    history.screens().then(setScreens, (err: unknown) => onError(`Couldn't read the screens: ${errorText(err)}`));
    history
      .decisions()
      .then(setDecisions, (err: unknown) => onError(`Couldn't read the decision records: ${errorText(err)}`));
  }, [history, onError]);
  return { screens, decisions, plans };
}

/** What a scope's rows are, for "No … matches". */
const NOUN: Record<Scope, string> = {
  all: "session",
  sessions: "session",
  plans: "plan",
  screens: "screen",
  decisions: "decision",
  project: "session",
  archived: "session",
};

/** A row's key: its session, and the screen or decision record it is. */
const rowKey = ({
  session,
  screen,
  decision,
  plan,
}: Pick<HistoryRow, "screen" | "decision" | "plan"> & { session: Pick<PastSession, "sessionId"> }) =>
  `${session.sessionId} ${screen?.file ?? ""} ${decision ? `${decision.id} ${decision.topic}` : ""} ${plan ? `${plan.plan.path} ${plan.phase?.number ?? "plan"}${plan.handoff ? " handoff" : ""}` : ""}`;

/** A screen's name as History shows it: its file name without `.html`. */
const screenName = (file: string) => file.replace(/\.html$/i, "");

/** The filters with something under them, All always. */
function offeredScopes(
  live: readonly PastSession[],
  archived: ReadonlySet<string> | null,
  project: string | null,
  plans: boolean,
): ReadonlySet<Scope> {
  const offered = new Set<Scope>(["all"]);
  if (plans) offered.add("plans");
  for (const [scope, keeps] of Object.entries(IN_SCOPE) as [Scope, (s: PastSession, p: string | null) => boolean][]) {
    if (live.some((s) => keeps(s, project)) || (scope === "project" && project !== null)) offered.add(scope);
  }
  if (archived?.size) offered.add("archived");
  // Sessions alone differs from All only once screens or records mix in.
  if (offered.has("screens") || offered.has("decisions")) offered.add("sessions");
  return offered;
}

/**
 * The filters with something under them, the scope History shows (all when the chosen one has nothing left), and the
 * rows it lists there.
 */
function listed(
  sessions: readonly PastSession[] | null,
  archived: ReadonlySet<string> | null,
  by: {
    chosen: Scope;
    project: string | null;
    query: string;
    matches: readonly SessionMatch[];
    screens: readonly PastScreen[];
    decisions: readonly PastDecision[];
    plans: readonly PastPlan[];
  },
): { offered: ReadonlySet<Scope>; scope: Scope; rows: HistoryRow[] } {
  const live = (sessions ?? []).filter((s) => !archived?.has(s.sessionId));
  const offered = offeredScopes(live, archived, by.project, planRows(by.plans, live, "").length > 0);
  const scope = offered.has(by.chosen) ? by.chosen : "all";
  // This project is All, narrowed to the repository.
  const mixed = scope === "all" || scope === "project";
  const pool =
    scope === "archived"
      ? (sessions ?? []).filter((s) => archived?.has(s.sessionId))
      : live.filter((s) => IN_SCOPE[scope]?.(s, by.project) ?? true);
  if (scope === "plans") {
    const rows = planRows(by.plans, live, by.query).map(({ session, plan }) => ({ session, snippet: null, plan }));
    return { offered, scope, rows };
  }
  const screens = mixed || scope === "screens" ? screenRows(pool, by.screens, by.query) : [];
  const decisions = mixed || scope === "decisions" ? decisionRows(pool, by.decisions, by.query) : [];
  if (scope === "screens" || scope === "decisions") return { offered, scope, rows: [...screens, ...decisions] };
  const rows = historyRows(pool, by.query, by.matches);
  return { offered, scope, rows: mixed ? newestFirst([...rows, ...screens, ...decisions]) : rows };
}

/** When a row's session ran, its screen was shown or its decision was made, in ms. */
const rowTime = ({ session, screen, decision }: HistoryRow) => (screen ?? decision)?.at ?? session.lastModified;

/** The file of a handoff row that can start again: one History could read. */
function handoffFile({ plan }: HistoryRow): string | null {
  const h = plan?.handoff ? plan.phase?.handoff : null;
  return h && "outline" in h ? h.file : null;
}

/** All's rows: sessions, screens and records together, newest first. */
const newestFirst = (rows: HistoryRow[]) => rows.sort((a, b) => rowTime(b) - rowTime(a));

/**
 * The groups of board B1 for a row's session: what the preview's buttons do, here to the row's own session. A review
 * has one session per pull request, and in a terminal it could write, so it only reopens.
 */
function rowMenu(act: PreviewActions & { review: boolean; copy: () => void }): MenuAction[][] {
  const reopen: MenuAction = { label: "Reopen", keys: "↵", disabled: act.busy, onSelect: () => act.open("reopen") };
  const end: MenuAction = {
    label: act.archived ? "Restore" : "Archive",
    destructive: !act.archived,
    onSelect: act.archive,
  };
  if (act.review) return [[reopen], [end]];
  return [
    [
      reopen,
      {
        label: "Continue in a new session",
        keys: modKey(act.mac, "↵"),
        disabled: act.busy,
        onSelect: () => act.open("continueFrom"),
      },
      { label: "Back to CLI", onSelect: act.copy },
    ],
    [end],
  ];
}

/** A record's own line: the screen's name, or the decision's topic (and that it no longer holds). */
function RecordName({ row }: { row: HistoryRow }) {
  const { screen, decision } = row;
  if (screen) return <span className="kd-history-name">{screenName(screen.file)}</span>;
  if (!decision) return null;
  return (
    <span className="kd-history-name">
      {decision.topic}
      {decision.status !== "active" && ` (${decision.status})`}
    </span>
  );
}

/**
 * A row's text: a past session's title and where and when it ran, or under Screens and Decisions the record and the
 * session it came from.
 */
function RowText({ row, now }: { row: HistoryRow; now: number }) {
  const { session, snippet, screen, decision, plan } = row;
  if (plan) return <PlanRowText row={plan} session={session} now={now} />;
  const age = (at: number) => ageOf(Math.max(0, now - at));
  if (screen || decision) {
    return (
      <>
        <RecordName row={row} />
        {decision && decision.picked.length > 0 && (
          <span className="kd-history-meta">Picked {decision.picked.join(", ")}</span>
        )}
        <span className="kd-history-meta">
          {session.title} · {folderName(screen ? session.cwd : session.repository)} ·{" "}
          {screen ? age(screen.at) : decision?.date}
        </span>
      </>
    );
  }
  return (
    <>
      <span className="kd-history-line">
        <span className="kd-history-name">
          {session.review && <PullIcon />}
          {session.title}
        </span>
        <span className="kd-history-meta">
          {session.review ? "Review" : folderName(session.cwd)}
          {!session.review && session.gitBranch && ` · ${session.gitBranch}`}
        </span>
        <span className="kd-history-meta kd-history-when">
          {age(session.lastModified)}
          {countText(session.screens, "screen", "screens")}
          {countText(session.decisions, "decision", "decisions")}
        </span>
      </span>
      <span className="kd-history-path">{placeOf(session)}</span>
      {snippet && <span className="kd-history-snippet">{snippet}</span>}
    </>
  );
}

/** The filter and the picked row's key History opens with: the decision's, or All with none picked. */
const openedOn = (decision: PastDecision | null | undefined): { scope: Scope; key: string | null } =>
  decision ? { scope: "decisions", key: rowKey({ session: decision, decision }) } : { scope: "all", key: null };

/**
 * Focuses the row of the decision History opened on (`picked` at first) once it is read, so it is in sight and J and K
 * go on from it, unless the user has gone to the search or a filter meanwhile. Returns the list's ref.
 */
function useOpenedRow(picked: string | null, shown: HistoryRow | undefined, onOpened: (() => void) | undefined) {
  const list = useRef<HTMLUListElement>(null);
  const [opened, setOpened] = useState(picked);
  useEffect(() => onOpened?.(), [onOpened]);
  const drawn = opened !== null && shown !== undefined && rowKey(shown) === opened;
  useLayoutEffect(() => {
    if (!drawn) return;
    if (!list.current?.closest(".kd-history")?.contains(document.activeElement))
      list.current?.querySelector<HTMLElement>("[data-picked] .kd-history-row")?.focus();
    setOpened(null);
  }, [drawn]);
  return list;
}

/** Says that the search finds nothing. Opened on a decision, the list is empty until the decisions are read. */
function NoMatches({ scope, query }: { scope: Scope; query: string }) {
  if (scope === "decisions" && !query) return null;
  return (
    <p className="kd-history-note">
      No {NOUN[scope]} matches “{query}”.
    </p>
  );
}

/** The least the list and the preview each keep, in pixels. */
const SIDE_MIN = 400;

/** The list's width: a third of the view and at least a dialog (`--dialog`), until you move its divider. */
function useListWidth() {
  const view = useRef<HTMLElement>(null);
  const width = useWidth(view);
  const max = Math.max(SIDE_MIN, width - SIDE_MIN);
  return { view, list: usePanelSize("history", { usual: Math.max(560, width / 3), min: SIDE_MIN, max }) };
}

/**
 * History (⌘Y, plan M2): Claude Code's past sessions in every project, searched by title, folder and transcript.
 * Reopen (↵) goes on with one in its folder; Continue in a new session (⌘↵) starts one from a copy of its conversation;
 * a plan's handoff starts again from itself (⌘↵). The window then shows that session.
 */
export function HistoryView({
  history,
  handoff,
  mac,
  now,
  project,
  synced,
  last,
  start,
  onReopened,
  decision,
  onOpened,
}: {
  history: HistoryBridge;
  /** Ask phase N and Start again from a plan's handoff. */
  handoff: Pick<HandoffBridge, "ask" | "start">;
  /** Whether Azure DevOps has synced the pull requests that past reviews are of. */
  synced: boolean;
  mac: boolean;
  now: number;
  /** The folder of the session the window showed last, for the This project filter; null with none. */
  project: string | null;
  /** The session the window showed last, while it runs: a past surface can be opened in it. */
  last?: LastSession | undefined;
  /** Starts a session in a past session's folder; resolves with its id. */
  start: (cwd: string) => Promise<string>;
  /** The window's session that goes on with the chosen one, and a first message to send it once it runs. */
  onReopened: (id: string, message?: string) => void;
  /** The decision to open on, picked in the palette: under Decisions, with its row picked and focused. */
  decision?: PastDecision | null;
  /** History has taken `decision`, so the next time it opens it starts on All again. */
  onOpened?: () => void;
}) {
  const [sessions, setSessions] = useState<PastSession[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  // What a row menu's Back to CLI says: the preview's button says it beside itself, but the row may not be the shown one.
  const [copied, setCopied] = useState<Report | null>(null);
  useEffect(() => {
    if (!copied || copied.failed) return;
    const timer = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  // The row the preview shows: the one last pointed at or focused, else the first.
  const [picked, setPicked] = useState(() => openedOn(decision).key);
  const moved = usePointerMoved();
  useEffect(() => {
    // Read again once the inbox has synced: it names the reviews.
    void synced;
    history.list().then(setSessions, (err: unknown) => setError(`Couldn't read the history: ${errorText(err)}`));
  }, [history, synced]);
  const matches = useMatches(history, sessions, query, setError);
  const [archived, archive] = useArchived(history, setError);
  const [chosen, setScope] = useState(() => openedOn(decision).scope);
  const { screens, decisions, plans } = useRecords(history, setError);
  // The shown session is itself in Claude Code's history once it has had a turn; until then only its own folder is known.
  const repository = sessions?.find((s) => s.cwd === project)?.repository ?? project;
  const { offered, scope, rows } = listed(sessions, archived, {
    chosen,
    project: repository,
    query,
    matches,
    screens,
    decisions,
    plans,
  });
  const shown = rows.find((r) => rowKey(r) === picked) ?? rows[0];
  const list = useOpenedRow(picked, shown, onOpened);
  const preview = usePreview(history, shown?.session.sessionId ?? null);
  const { view, list: listWidth } = useListWidth();

  // Reopen goes on with the session itself; Continue starts a new one from a copy of its conversation.
  const open = async (id: string, how: "reopen" | "continueFrom", message?: string) => {
    setReopening(id);
    setError(null);
    try {
      const reopened = await history[how](id);
      if (message === undefined) onReopened(reopened);
      else onReopened(reopened, message);
    } catch (err) {
      setError(`Couldn't ${how === "reopen" ? "reopen the session" : "continue in a new session"}: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };
  const startAgain = async (file: string) => {
    setReopening(file);
    setError(null);
    try {
      const { id, message } = await handoff.start(file);
      onReopened(id, message);
    } catch (err) {
      setError(`Couldn't start again from the handoff: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };
  const handoffActions: HandoffActions = {
    mac,
    busy: reopening !== null,
    reopenable: (id) => sessions?.some((s) => s.sessionId === id) ?? false,
    reopen: (id, message) => void open(id, "reopen", message),
    ask: handoff.ask,
    startAgain: (file) => void startAgain(file),
  };

  return (
    <section
      ref={view}
      className="kd-history"
      aria-label="History"
      style={{ "--history-list": `${listWidth.value}px` } as CSSProperties}
    >
      <div className="kd-history-main">
        <h1 className="kd-history-title">History</h1>
        <input
          className="kd-history-find"
          type="search"
          aria-label="Search titles, transcripts and handoffs"
          placeholder="Search titles, transcripts and handoffs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ScopePicker scope={scope} offered={offered} project={repository} onScope={setScope} />
        {error && (
          <p className="kd-history-error" role="alert">
            {error}
          </p>
        )}
        {copied && (
          <p
            className={copied.failed ? "kd-history-error" : "kd-history-note"}
            role={copied.failed ? "alert" : "status"}
          >
            {copied.text}
          </p>
        )}
        {sessions === null && !error && <p className="kd-history-note">Reading Claude Code's history…</p>}
        {sessions?.length === 0 && <p className="kd-history-note">No past sessions yet.</p>}
        {sessions && sessions.length > 0 && rows.length === 0 && <NoMatches scope={scope} query={query.trim()} />}
        <ul ref={list} className="kd-history-list" data-nav-list=".kd-history-row">
          {rows.map((row) => {
            const button = (
              <button
                type="button"
                className="kd-history-row"
                data-view-focus={row === shown || undefined}
                disabled={reopening !== null}
                onClick={() => void open(row.session.sessionId, "reopen")}
                onFocus={() => setPicked(rowKey(row))}
                // Rows drawn under a still pointer, as when a click in the palette opens a decision, don't take the pick.
                onMouseMove={(e) => moved(e) && setPicked(rowKey(row))}
              >
                <RowText row={row} now={now} />
                {reopening === row.session.sessionId && <span className="kd-history-meta">Opening…</span>}
              </button>
            );
            return (
              <li
                key={rowKey(row)}
                className="kd-history-item"
                data-picked={row === shown || undefined}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || reopening !== null) return;
                  e.preventDefault();
                  const file = handoffFile(row);
                  if (file) void startAgain(file);
                  // A handoff that can't be read has nothing to start again from, and its row's session is another phase's.
                  else if (!row.plan?.handoff && !row.session.review) void open(row.session.sessionId, "continueFrom");
                }}
              >
                {row.plan ? (
                  button
                ) : (
                  <ContextMenu
                    className="kd-history-menu"
                    top={{ kind: "header", ring: "idle", name: row.session.title, folder: placeOf(row.session) }}
                    groups={rowMenu({
                      mac,
                      busy: reopening !== null,
                      archived: scope === "archived",
                      review: row.session.review !== undefined,
                      open: (how) => void open(row.session.sessionId, how),
                      archive: () => archive(row.session.sessionId, scope !== "archived"),
                      copy: () => void copyCliCommand(history, row.session).then(setCopied),
                    })}
                  >
                    {button}
                  </ContextMenu>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <Divider {...listWidth} className="kd-history-divider" what="history list" dir="row" step={16} />
      {shown?.plan && !shown.plan.phase && (
        <PlanPreview
          plan={shown.plan.plan}
          session={shown.session.sessionId}
          busy={reopening !== null}
          onOpen={() => void open(shown.session.sessionId, "reopen")}
        />
      )}
      {shown?.plan?.handoff && shown.plan.phase && (
        <HandoffPreview key={rowKey(shown)} plan={shown.plan.plan} phase={shown.plan.phase} act={handoffActions} />
      )}
      {shown && !(shown.plan && (!shown.plan.phase || shown.plan.handoff)) && (
        <PreviewPane
          row={shown}
          preview={preview}
          now={now}
          surfaces={{ last, openInNew: async (cwd, message) => onReopened(await start(cwd), message) }}
          act={{
            mac,
            busy: reopening !== null,
            archived: scope === "archived",
            open: (how) => void open(shown.session.sessionId, how),
            toCli: () => copyCliCommand(history, shown.session),
            archive: () => archive(shown.session.sessionId, scope !== "archived"),
          }}
        />
      )}
    </section>
  );
}
