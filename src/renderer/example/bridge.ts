import type {
  Builds,
  CriteriaCheck,
  Definitions,
  DevOpsState,
  Discussions,
  Dropped,
  FoundWork,
  Inbox,
  ItemHistory,
  KnownSprint,
  Linkable,
  Made,
  Moved,
  NewComment,
  PullIteration,
  PullThread,
  PushRead,
  ReplyDraft,
  RichText,
  SprintChoice,
  SprintFound,
  SprintSize,
  StandUp,
  StateChoice,
  TaskSuggestion,
  Teammate,
  ThreadSuggestion,
  Unsent,
  Work,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { PlanDraft } from "@moonvane/core/plan";
import type { PlanChange } from "@moonvane/core/plan-draft";
import type { AskAround, Noted, SessionPreview, SlashCommandInfo } from "@moonvane/core/protocol";
import type { FoundIssues, GitHubState, Repositories } from "@moonvane/github/protocol";
import type { BuildCause, RunDetails, RunLog } from "@moonvane/pulls/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { AppError } from "../../main/app/error-banner.js";
import type { HomeAsk } from "../../main/cloud/cloud-home.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { CloudWork } from "../../main/cloud/cloud-watch.js";
import type { WrittenHandoff } from "../../main/plans/handoffs.js";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { OpenPlan, PastPlan, PlanView } from "../../main/plans/plans.js";
import type { ItemFollow } from "../../main/pulls/follows.js";
import type { SessionPull } from "../../main/pulls/session-pull.js";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { FolderFiles } from "../../main/sessions/folder-files.js";
import type { SessionFolder, WorksIn } from "../../main/sessions/session-folder.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import type { SetupTools } from "../../main/setup/tools.js";
import type { AppPage, AppPlace, AppServer } from "../../shared/app-pane.js";
import type { Entry, PastAsk, Sending, Waiting } from "../../shared/cards.js";
import type { PullText } from "../../shared/cloud-pull-text.js";
import type { AtWork, DecidedBy } from "../../shared/decided.js";
import type { EarlyStart } from "../../shared/early-start.js";
import type { OwnReview, ReviewReports } from "../../shared/findings.js";
import type {
  AppBridge,
  BothRuns,
  MoonVaneBridge,
  NamedImage,
  PastSession,
  ProviderStatus,
  SessionDiff,
  SettingsSnapshot,
  TemplateDraftsBridge,
  TemplatesBridge,
  TerminalBridge,
  UnsentMessage,
} from "../../shared/ipc.js";
import type { Landing } from "../../shared/landing.js";
import type { Limits } from "../../shared/limits.js";
import type { NewerBuild } from "../../shared/newer-build.js";
import type { FolderNotes } from "../../shared/notes.js";
import type { OtherAppShown } from "../../shared/other-app.js";
import type { Timeline, UsedBy } from "../../shared/performance.js";
import type { ReviewSkills } from "../../shared/review-skills.js";
import type { FilesSince } from "../../shared/rewind-files.js";
import type { Rules } from "../../shared/rules.js";
import type { Schedule, Schedules, TrustAsk } from "../../shared/schedule.js";
import type { Settings } from "../../shared/settings.js";
import type {
  DraftDrawn,
  ProjectShelf,
  ShelfRef,
  Shelves,
  Template,
  TemplateDraft,
  TemplateRef,
} from "../../shared/templates.js";
import type { Terminal } from "../../shared/terminal.js";
import type { TourMarks } from "../../shared/tour-marks.js";
import type { Group, Workspace } from "../../shared/workspaces.js";
import type { ExampleApp } from "./app-data.js";
import type { ExampleShell } from "./shell-data.js";

/** A draft as main's file has it: `was` is what the template it changes held, left out for a new one. */
type KeptDraft = Omit<TemplateDraft, "macros"> & DraftDrawn & { was?: string };

/**
 * What the stub bridge shows: past sessions for History, running sessions, the cards that wait, the PR inbox, and
 * every session's changes in the Review tab.
 */
export type BridgeData = {
  /** Another app on the computer that Claude uses in the first session; without, it uses none. */
  otherApp?: OtherAppShown;
  /** The running app beside every session; without, no folder names a server. */
  app?: ExampleApp;
  /** The terminals under every session; without, none can be opened. */
  shell?: ExampleShell;
  past: PastSession[];
  /** History's decisions (PastDecision[]) as JSON, since a surface's tree is too deep for Playwright's argument type. */
  decisions?: string;
  sessions: SessionInfo[];
  /** The window's error banners; none when left out. */
  errors?: AppError[];
  /** What the Tour marks features by; off without it, as in the example. */
  tourMarks?: TourMarks;
  newerBuild?: NewerBuild;
  /** The sessions that start on a schedule; none when left out. */
  schedules?: Schedule[];
  /** What Schedule asks first about the folder's settings; it takes no schedule when left out. */
  trustAsk?: TrustAsk;
  /** When the usage limit that holds those back opens; it isn't full when left out. */
  limitOpens?: number;
  /** What the last run of each does that isn't over, by the schedule's id; none when left out. */
  goes?: Schedules["goes"];
  /** The limits coordinators' sessions are held to; as at the first launch when left out. */
  limits?: Limits;
  /** All that waits on you, as main sends it; `withEntries` puts the rest of the data that waits in it. */
  waiting: Entry[];
  inbox: Inbox;
  /** The templates on the two shelves, and each one's source by its file's name; none are kept without. */
  templates?: { shelves: Shelves; sources: Record<string, string> };
  /** Your template drafts, each with what it has drawn. */
  templateDrafts?: KeptDraft[];
  /** How far Claude Code gets with its start once you write on New session; it starts none when left out. */
  early?: "starting" | "ready";
  /** The commands that that Claude Code offers. */
  offers?: SlashCommandInfo[];
  /** The pushed branch that every session here could open a pull request from; none when left out. */
  sessionPull?: SessionPull;
  /** A new computer, which opens on the guided start: its tools, what each sign-in says, and what is yours on GitHub. */
  setup?: { repositories?: Repositories; tools: SetupTools; claude: ClaudeAccountState; devOps: DevOpsState };
  /** Provider availability for Settings › Accounts, Guided start and New session. */
  providers?: ProviderStatus[];
  /** What was read of GitHub; it is off without. */
  gitHub?: GitHubState;
  /** Your open work items; signed out when left out. */
  work?: Work;
  /** The failed builds on your branches; signed out without them. */
  builds?: Builds;
  /** The discussions that concern you; signed out without them. */
  discussions?: Discussions;
  /** What Claude writes for the stand-up; refused without it. */
  standUp?: StandUp;
  /** The followed team's sprint; no team without it. */
  sprint?: SprintFound;
  /** Why the followed team's sprint can't be read; null while its first read is on its way. */
  sprintFails?: string | null;
  /** What the pipelines ran, the jobs of the runs by their ids, the log of any part, and why it failed. */
  pipelines?: { runs: BothRuns; jobs: Record<number, RunDetails>; log?: RunLog; why?: BuildCause };
  /** The sprint read before, when that was, and that there is no network now. */
  sprintOffline?: KnownSprint;
  /** That the sign-in has no access to the followed team. */
  sprintNoAccess?: string;
  /** What Azure DevOps says to a task dropped in another column of the board. */
  dropped?: Dropped;
  /** What the team's other sprints hold, by their ids. */
  sprintSizes?: Record<string, SprintSize>;
  sprintLooks?: Settings["sprintLooks"];
  /** Work items as their pages show them, by number. */
  items?: Record<number, WorkItemDetails>;
  /** Why no item can be read now, so what was read last shows. */
  itemsFail?: string;
  /** Who changed what in some of them. */
  histories?: Record<number, ItemHistory>;
  /** Claude's draft reply to each, by number. */
  drafts?: Record<number, ReplyDraft>;
  /** What Claude says of the start of a long discussion, by number. */
  summaries?: Record<number, string>;
  /** What waits to go out, which also means that no item can be read. */
  unsent?: readonly Unsent[];
  /** What Claude found of the criteria of some of them, an hour or so ago. */
  checks?: Record<number, CriteriaCheck>;
  /** Every branch a session's work can land on, by its id; refused without it. */
  targets?: Record<string, string[]>;
  /** Where a work item can go; refused without it. */
  states?: StateChoice[];
  sprints?: SprintChoice[];
  /** The description someone else wrote while you edited it; without it an edit is refused. */
  edited?: RichText;
  /** What Azure DevOps says to a move; refused without it. */
  itemMoved?: Moved;
  /** The tasks Claude suggests, and what Azure DevOps says to them; refused without it. */
  split?: TaskSuggestion;
  tasksMade?: Made;
  /** What All items shows of the followed team's project; no team without it. */
  found?: FoundWork;
  /** The same of the repositories on GitHub; without, none is asked. */
  foundIssues?: FoundIssues;
  /** Who can get them. */
  teammates?: Teammate[];
  linkables?: Linkable[];
  /** Reviewers' new comments on your own pull requests; none without it. */
  comments?: NewComment[];
  /** What review skills found in the pull requests; none without it. */
  findings?: ReviewReports;
  /** The review skills you can start on a pull request. */
  reviewSkills?: ReviewSkills;
  diffs: SessionDiff[];
  /** What Performance and the line at the sidebar's foot show, and what is used right now; neither shows without it. */
  performance?: { day: Timeline; hour: Timeline };
  usedNow?: UsedBy;
  /** History's preview of every past session; a question about Safari without it. */
  preview?: SessionPreview;
  /** What was said around any earlier ask in Needs you; nothing without. */
  around?: AskAround;
  /** What a session's host says as the window connects to it (its hello, usage and the rest), by session id. */
  said?: Record<string, unknown[]>;
  /** The images on the computer that Claude names, by the path it gives; any other isn't there. */
  named?: Record<string, NamedImage>;
  /** Where a coordinator works; without, outside git. */
  worksIn?: Pick<WorksIn, "branch" | "remote">[];
  /** What coordinators decided without you, by their links; none without it. */
  decided?: DecidedBy;
  /** What the session does with a decision you take back, so Take back asks first; refused without it. */
  atWork?: AtWork;
  /** What each coordinator may decide without you, by its session's id; nothing without it. */
  rules?: Record<string, Rules>;
  /** The order each coordinator's sessions land in, by its session's id; an empty one without it. */
  landing?: Record<string, Landing[]>;
  /** The notes each coordinator sees, by its session's id; none without it. */
  notes?: Record<string, FolderNotes[]>;
  /** What an empty session shows of its folder; without, no git and no earlier session. */
  folder?: SessionFolder;
  /** The files `@` finds; none without it. */
  files?: FolderFiles[];
  /** The server your own sessions can run on; none when left out. */
  ownServer?: ServerState;
  /** The cloud sessions' rows, newest first. */
  cloud?: CloudRow[];
  /** What each cloud session's branch holds, by the session's id. */
  cloudWork?: Record<string, CloudWork>;
  /** What Bring home asks first; refused without it. */
  cloudHome?: HomeAsk;
  /** What Claude drafts for a cloud session's pull request; refused without it. */
  cloudPull?: PullText;
  /** The handoff main writes for any session; without one, Hand off is refused. */
  handoff?: WrittenHandoff;
  /** What an earlier phase answers Ask phase N with; without one, the question is refused. */
  answer?: string;
  /** The plan each session runs a phase of, by session id. */
  plans?: Record<string, PlanView>;
  /** The phase each session ended, with MoonVane's checks, by session id. */
  phasesDone?: Record<string, PhaseDone>;
  /** What sessions offer to do for their pull requests. */
  follows?: ItemFollow[];
  /** Plans in any folder with a phase left to do; none without. */
  openPlans?: OpenPlan[];
  /** The plan Claude drafts, or why it couldn't; null while it is still at it, and refused without one. */
  planDraft?: PlanDraft | string | null;
  /** What Claude makes of a change to it; it is still at it without one. */
  planChange?: PlanChange;
  /** History's plans run as phases; none without. */
  pastPlans?: PastPlan[];
  /** A teammate's pull request's changes, for any one opened; without them, opening one is refused. */
  pullDiffs?: FileDiff[];
  /** Pictures in the diffs, in base64 by blob id. */
  images?: Record<string, string>;
  /** The lines of files a session left as they were, by path, for Claude's answers on them. */
  unchanged?: Record<string, string[]>;
  /** Every file's lines in a teammate's pull request, for the gaps between hunks; empty without. */
  pullLines?: string[];
  /** What main finds for a name, for the peek in a pull request's review. */
  definitions?: Record<string, Definitions>;
  /** The review session main starts for a pull request, listed from then on; without one, Claude may not read it. */
  review?: SessionInfo | undefined;
  /** The session main starts for your own pull request; without one, Claude may not read it. */
  own?: SessionInfo | undefined;
  /** The folder a session from Azure DevOps starts in, and the session; no folder is known without it. */
  starts?: SessionInfo;
  /** Teammates' threads on any pull request opened; none without. */
  threads?: PullThread[];
  /** Claude's next steps on your own pull request; none without. */
  suggestions?: ThreadSuggestion[];
  /** The pushes to any pull request opened; none without. */
  iterations?: PullIteration[];
  /** Claude's read of any push asked about; without one, the read is refused. */
  pushRead?: PushRead;
  /** What sessions hadn't been sent when MoonVane last closed, by their ids; nothing without. */
  waited?: Record<string, UnsentMessage[]>;
  /** How many files have changed since the shown session's review read them; none without. */
  newer?: number;
  /** Why a past session's worktree is still there, by the session's id. */
  keptWorktrees?: Record<string, string>;
  /** What changed since a message, which Rewind to here asks about. */
  sinceMessage?: FilesSince;
  /** Needs you's Earlier list; empty without. */
  earlier?: PastAsk[];
  /** The sidebar's workspaces; without, each session has a row of its own. */
  workspaces?: Workspace[];
  groups?: readonly Group[];
  /** The workspaces main sends after a move; without, they stay as they are. */
  moved?: Workspace[];
  /** Settings, as main tells them to the page; it never says without them. */
  settings?: SettingsSnapshot;
  /** A screenshot data URL for FeedbackView; when set, `feedback.ask()` opens the feedback dialog with it. */
  feedbackShot?: string;
};

/**
 * Gives a page that has no bridge the example one, which only answers from `data`. Playwright runs it in the page as
 * source, so it names nothing outside itself; the type keeps it in step with the real bridge.
 */
export function installBridge(data: BridgeData): void {
  if (Reflect.has(window, "moonvane"))
    throw new Error("This page already has a bridge, so it can't get the example one");
  const { past, inbox, diffs } = data;
  /** A file as it is now, as far as its hunks have it: the lines between them are blank. */
  function linesOf(files: readonly FileDiff[] = [], blob: string): string[] {
    const lines: string[] = [];
    for (const l of files.find((f) => f.blob === blob)?.hunks.flatMap((h) => h.lines) ?? [])
      if (l.new !== undefined) lines[l.new - 1] = l.text;
    return Array.from(lines, (text) => text ?? "");
  }
  /** The terminals under every session, whose shell knows a few lines. */
  function terminalBridge(shell: ExampleShell | undefined): TerminalBridge {
    let open = (shell?.open ?? []).map((t, i) => ({ ...t, id: `shell-${i}`, ended: t.ended ?? null, line: "" }));
    let made = open.length;
    let tell: (list: Terminal[]) => void = () => undefined;
    const drawn = new Map<string, (text: string, owed: number) => void>();
    const say = () => tell(open.map(({ id, doing, ended }) => ({ id, doing, ended })));
    const print = (its: (typeof open)[number], text: string) => {
      its.text += text;
      drawn.get(its.id)?.(text, 0);
    };
    const enter = (its: (typeof open)[number]) => {
      const { line } = its;
      const said = shell?.answers[line] ?? { says: line ? `${line}: not in this example\r\n` : "" };
      its.line = "";
      its.doing = said.asks ? line : null;
      print(its, `\r\n${said.says}${said.asks ? "" : shell?.prompt}`);
      say();
    };
    const type = (its: (typeof open)[number], letter: string) => {
      if (letter === "\r") return enter(its);
      if (letter !== "\x7f") {
        its.line += letter;
        return print(its, letter);
      }
      if (its.line) print(its, "\b \b");
      its.line = its.line.slice(0, -1);
    };
    return {
      list: (_session, fn) => {
        tell = fn;
        say();
        return () => {
          tell = () => undefined;
        };
      },
      start: async () => {
        if (!shell) throw new Error("This example has no shell.");
        const id = `shell-${made}`;
        made += 1;
        open = [...open, { id, doing: null, text: shell.prompt, ended: null, line: "" }];
        say();
        return id;
      },
      show: (id, fn) => {
        drawn.set(id, fn);
        fn(open.find((t) => t.id === id)?.text ?? "", 0);
        return () => void drawn.delete(id);
      },
      write: async (id, text) => {
        const its = open.find((t) => t.id === id);
        if (its) for (const letter of text) type(its, letter);
      },
      end: async (id) => {
        open = open.filter((t) => t.id !== id);
        say();
      },
      ...{ read: async () => undefined, resize: async () => undefined },
    };
  }
  /** The app beside every session: its page is a drawing over the place the window gives it, as the real one's view is. */
  function appBridge(app: ExampleApp | undefined): AppBridge {
    let servers = app?.servers ?? [];
    let page = app?.page ?? null;
    let shown: HTMLElement | null = null;
    const changed = new Set<(session: string) => void>();
    const paged = new Set<(page: AppPage | null) => void>();
    const put = (session: string, name: string, state: AppServer["state"]) => {
      servers = servers.map((s) => (s.name === name ? { ...s, state, why: null } : s));
      for (const fn of changed) fn(session);
    };
    const turnTo = (to: AppPage | null) => {
      page = to;
      for (const fn of paged) fn(page);
    };
    const go = async (address: string) => {
      if (!app) return;
      const url = new URL(/^https?:/.test(address) ? address : `http://${address}`).href;
      turnTo({ ...app.fresh, screen: page?.screen ?? null, url });
    };
    const place = async (at: AppPlace | null) => {
      shown?.remove();
      shown = null;
      if (!at || !page || !app) return;
      const el = document.createElement("div");
      const { width, height } = page.screen ?? at;
      Object.assign(el.style, {
        // The window looks for what can be clicked over the page.
        ...{ position: "fixed", overflow: "hidden", pointerEvents: "none", transformOrigin: "0 0" },
        ...{ left: `${at.x}px`, top: `${at.y}px`, width: `${width}px`, height: `${height}px` },
        scale: `${at.width / width}`,
      });
      const look = new CSSStyleSheet();
      look.replaceSync(app.css);
      const root = el.attachShadow({ mode: "open" });
      root.adoptedStyleSheets = [look];
      root.innerHTML = app.html;
      document.body.append(el);
      shown = el;
    };
    return {
      servers: async () => ({ list: servers, wrong: null }),
      onServers: (fn) => {
        changed.add(fn);
        return () => changed.delete(fn);
      },
      start: async (session, name) => {
        put(session, name, "running");
        if (!page) await go(servers.find((s) => s.name === name)?.address ?? "");
      },
      stop: async (session, name) => put(session, name, "off"),
      output: async () => app?.output ?? "",
      page: (_session, fn) => {
        paged.add(fn);
        fn(page);
        return () => paged.delete(fn);
      },
      go: (_session, address) => go(address),
      screen: async (_session, size) => {
        if (page && app) turnTo({ ...page, screen: app.screens[size] });
      },
      place: (_session, at) => place(at),
      ...{ step: async () => undefined, focus: async () => undefined, picture: async () => null },
      close: async () => {
        await place(null);
        turnTo(null);
      },
    };
  }
  // What waits, and the answers in the outbox with what sends each.
  let waiting = data.waiting;
  let sending: { item: Waiting; answer: Sending; at: number; leaves: ReturnType<typeof setTimeout> }[] = [];
  // Main gives every session a link.
  const linked = (s: SessionInfo): SessionInfo => ({ link: `link-${s.id}`, ...s });
  const sessions = data.sessions.map(linked);
  const off = () => () => undefined;
  const refused = () => Promise.reject(new Error("this is an example, so nothing happens"));
  // Each session's end of its port stays open, so the page sees its sessions connected, as a running app's are.
  const held: [id: string | undefined, port: MessagePort][] = [];
  // For `windowReady`. The window adds all its key listeners at once, after its first draw.
  const listen = window.addEventListener.bind(window);
  window.addEventListener = (type: string, fn: EventListenerOrEventListenerObject, options?: object | boolean) => {
    listen(type, fn, options);
    if (type === "keydown") (window as unknown as { hearsKeys: boolean }).hearsKeys = true;
  };
  (window as unknown as { moves: unknown[] }).moves = [];
  (window as unknown as { looked: (string | null)[] }).looked = [];
  // What the window said to each session, by its id.
  (window as unknown as { heard: unknown[] }).heard = [];
  (window as unknown as { archived: string[] }).archived = [];
  // What the connected sessions' host says next, for a check that moves one (`id`) or all on (`say({ type: "auth", ... })`).
  (window as unknown as { say: (msg: unknown, id?: string) => void }).say = (msg, id) => {
    for (const [of, port] of held) if (id === undefined || of === id) port.postMessage(JSON.stringify(msg));
  };
  // Where main's next workspaces go, for a move with `moved` to send.
  let pushWorkspaces: (rows: Workspace[]) => void = () => undefined;
  let madeGroups = 0;
  let groups = [...(data.groups ?? [])];
  let pushGroups: (groups: Group[]) => void = () => undefined;
  const nowGroups = (next: Group[]) => {
    groups = next;
    pushGroups(next);
  };
  /** Has the rows that `are` get the group, or none. */
  const putIn = (are: (row: Workspace) => boolean, group: string | null) => {
    const its = (data.workspaces ?? ownRows()).map((row) => {
      if (!are(row)) return row;
      const { group: _, ...rest } = row;
      return group === null ? rest : { ...rest, group };
    });
    data.workspaces = its;
    pushWorkspaces(its);
  };
  const holding = (session: string) => (row: Workspace) => JSON.stringify(row.root).includes(`"${session}"`);
  let pushSessions: (list: SessionInfo[]) => void = () => undefined;
  let pushEarly: (now: EarlyStart | null) => void = () => undefined;
  let pushLooks: (looks: Settings["sprintLooks"]) => void = () => undefined;
  let pushDiscussions: (discussions: Discussions) => void = () => undefined;
  const onQueue = new Set<(waiting: Entry[], sending: Sending[]) => void>();
  const pushQueue = (now: Entry[]) => {
    waiting = now;
    const held = sending.map((s) => s.answer);
    for (const fn of onQueue) fn(waiting, held);
  };
  // What waits from now on, for an example in which a session asks something meanwhile.
  (window as unknown as { queue: (now: Entry[]) => void }).queue = pushQueue;
  // The sessions and the sidebar's workspaces from now on, for an example in which one starts or moves meanwhile.
  (window as unknown as { list: (now: SessionInfo[]) => void }).list = (now) => {
    sessions.splice(0, sessions.length, ...now.map(linked));
    pushSessions([...sessions]);
    if (!data.workspaces) pushWorkspaces(ownRows());
  };
  (window as unknown as { arrange: (now: Workspace[]) => void }).arrange = (now) => {
    data.workspaces = now;
    pushWorkspaces(now);
  };
  const ownRows = (): Workspace[] =>
    sessions.map((s) => ({
      id: `w${s.id}`,
      root: { kind: "pane", id: `p${s.id}`, tabs: [s.id], active: s.id },
      focus: s.id,
    }));
  const folderOf = (id: string) => sessions.find((s) => s.id === id)?.cwd ?? "";
  // Asked again, main shows the session there is.
  const pullSession = (info: SessionInfo | undefined): string | null => {
    if (!info) return null;
    if (!sessions.some((s) => s.id === info.id)) sessions.push(linked(info));
    pushSessions([...sessions]);
    pushWorkspaces(data.workspaces ?? ownRows());
    return info.id;
  };
  /** What a skill found in a session's changes, as main keeps it. */
  const changeReview = (session: string, by: string, change: (review: OwnReview) => OwnReview) => {
    const at = sessions.findIndex((s) => s.id === session);
    const its = sessions[at];
    if (!its) return;
    sessions[at] = { ...its, reviews: (its.reviews ?? []).map((r) => (r.by === by ? change(r) : r)) };
    pushSessions([...sessions]);
  };
  /** The Library's shelves, kept here as main keeps them in files: a change answers, and the window lists again. */
  /** What a template's file says of itself in a line it begins with. */
  const saidIn = (source: string, what: "template" | "when"): string | null =>
    new RegExp(`^# ${what}: (.+)$`, "m").exec(source)?.[1] ?? null;
  /** With `save`, for a draft that is saved in a template's place. */
  function templatesBridge(given: BridgeData["templates"]): TemplatesBridge & {
    save: (at: TemplateRef, source: string) => Promise<void>;
    macros: (at: ShelfRef) => string | null;
  } {
    let shelves: Shelves = given?.shelves ?? { own: [], ownProblem: null, projects: [] };
    const heard = new Set<() => void>();
    // By its shelf too from here on: a copy moved to the other shelf may meet a file of its name there.
    const keyOf = (at: ShelfRef, file: string) => `${at.shelf === "own" ? "own" : at.folder} ${file}`;
    const sources: Record<string, string> = {};
    const keep = (at: ShelfRef, list: readonly Template[]) => {
      for (const { file } of list) sources[keyOf(at, file)] = given?.sources[file] ?? "";
    };
    keep({ shelf: "own" }, shelves.own);
    const kits = () => [...shelves.projects, ...(shelves.worktree ? [shelves.worktree] : [])];
    for (const p of kits()) keep({ shelf: "project", folder: p.folder }, p.templates);
    const listOf = (at: ShelfRef): Template[] => {
      const list = at.shelf === "own" ? shelves.own : kits().find((p) => p.folder === at.folder)?.templates;
      if (!list) throw new Error("MoonVane didn't hand out that folder");
      return list;
    };
    const put = (at: ShelfRef, list: Template[]) => {
      const changed = <K extends ProjectShelf>(p: K): K =>
        at.shelf === "project" && p.folder === at.folder ? { ...p, templates: list } : p;
      const { worktree } = shelves;
      shelves =
        at.shelf === "own"
          ? { ...shelves, own: list }
          : { ...shelves, projects: shelves.projects.map(changed), ...(worktree && { worktree: changed(worktree) }) };
    };
    const find = (at: TemplateRef): Template => {
      const found = listOf(at).find((t) => t.file === at.file);
      if (!found) throw new Error(`There is no template \`${at.file}\``);
      return found;
    };
    /** A file name after `name` that the shelf doesn't have, as main numbers a taken one. */
    const free = (at: ShelfRef, name: string): string => {
      const stem =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "surface";
      for (let n = 1; ; n += 1) {
        const file = `${stem}${n > 1 ? `-${n}` : ""}.kdl`;
        if (!listOf(at).some((t) => t.file === file)) return file;
      }
    };
    const without = (at: TemplateRef) =>
      put(
        at,
        listOf(at).filter((t) => t.file !== at.file),
      );
    const add = (to: ShelfRef, one: Template, source: string) => {
      put(to, [...listOf(to), one]);
      sources[keyOf(to, one.file)] = source;
    };
    /** Changes the shelves, then tells the window, as main does after a file changed. */
    const change =
      <A extends unknown[], R>(make: (...args: A) => R) =>
      async (...args: A): Promise<R> => {
        const made = make(...args);
        for (const fn of heard) fn();
        return made;
      };
    const alter = (at: TemplateRef, to: Partial<Template>) =>
      put(
        at,
        listOf(at).map((t) => (t === find(at) ? { ...t, ...to } : t)),
      );
    return {
      save: change((at, source) => {
        alter(at, {
          name: saidIn(source, "template") ?? find(at).name,
          when: saidIn(source, "when"),
          changed: Date.now(),
        });
        sources[keyOf(at, at.file)] = source;
      }),
      macros: (at) => (at.shelf === "own" ? null : (kits().find((p) => p.folder === at.folder)?.macrosSource ?? null)),
      list: async (cwd) => {
        const { worktree, ...rest } = shelves;
        return worktree && worktree.folder === cwd ? shelves : rest;
      },
      read: async (at) => sources[keyOf(at, find(at).file)] ?? "",
      rename: change((at, name) => {
        const was = find(at);
        const source = sources[keyOf(at, at.file)] ?? "";
        without(at);
        const file = free(at, name);
        add(at, { ...was, file, name }, source);
        return file;
      }),
      describe: change((at, when) => alter(at, { when })),
      duplicate: change((at, name) => {
        const file = free(at, name);
        add(at, { ...find(at), file, name, used: null }, sources[keyOf(at, at.file)] ?? "");
        return file;
      }),
      move: change((at, to) => {
        const was = find(at);
        const file = free(to, was.file.slice(0, -".kdl".length));
        add(to, { ...was, file }, sources[keyOf(at, at.file)] ?? "");
        without(at);
        return file;
      }),
      remove: change((at) => {
        find(at);
        without(at);
      }),
      tell: change((at, told) => alter(at, { told })),
      used: change((at) => alter(at, { used: Date.now() })),
      onChange: (fn) => {
        heard.add(fn);
        return () => void heard.delete(fn);
      },
    };
  }
  /** Your template drafts, kept here as main keeps them in files. */
  function templateDraftsBridge(given: KeptDraft[], shelves: ReturnType<typeof templatesBridge>): TemplateDraftsBridge {
    let drafts = given;
    const heard = new Set<() => void>();
    // A change to a project's template is drawn with the macros of its kit, which may have changed.
    shelves.onChange(() => {
      for (const fn of heard) fn();
    });
    const find = (id: string) => {
      const draft = drafts.find((d) => d.id === id);
      if (!draft) throw new Error("There is no such draft");
      return draft;
    };
    const put = (next: typeof drafts) => {
      drafts = next;
      for (const fn of heard) fn();
    };
    const without = (id: string) => put(drafts.filter((d) => d !== find(id)));
    /** A change to one draft, which is then the one changed last. */
    const alter = (id: string, to: Partial<KeptDraft>) =>
      put([{ ...find(id), ...to, changed: Date.now() }, ...drafts.filter((d) => d.id !== id)]);
    const drawn = ({ was }: Pick<KeptDraft, "was">, dsl: string) => ({
      ...{ dsl, drawn: dsl.trim() !== "", untouched: dsl === was },
      title:
        (was === undefined ? null : saidIn(dsl, "template")) ?? /^surface .*?title="([^"]*)"/m.exec(dsl)?.[1] ?? null,
    });
    const fresh = (asked: string): KeptDraft => ({
      ...{ id: crypto.randomUUID(), asked, of: null, untouched: false, folder: null, title: null, drawn: false },
      ...{ changed: Date.now(), problem: null, unkept: null, dsl: "", shown: null, others: [], mine: false },
    });
    // What Claude draws in a draft, as main hears it from the draft's session.
    (window as unknown as { draws: (id: string, dsl: string) => void }).draws = (id, dsl) =>
      alter(id, { ...drawn(find(id), dsl), mine: false, unkept: null });
    return {
      list: async () =>
        drafts.map(({ dsl: _, shown: _s, others: _o, mine: _m, was: _w, ...draft }) => ({
          ...draft,
          macros: draft.of && shelves.macros(draft.of),
        })),
      start: async (asked) => {
        const draft = fresh(asked);
        put([draft, ...drafts]);
        return draft.id;
      },
      edit: async (at) => {
        const source = await shelves.read(at);
        const there = drafts.find(
          (d) => d.of && JSON.stringify(Object.entries(d.of).sort()) === JSON.stringify(Object.entries(at).sort()),
        );
        if (there) return there.id;
        const draft = { ...fresh(""), was: source, ...drawn({ was: source }, source), of: at };
        put([draft, ...drafts]);
        return draft.id;
      },
      saveOver: async (id, over) => {
        const { of, was, dsl } = find(id);
        if (!of) throw new Error("This draft changes no template, so it is saved with a name and a shelf");
        const now = await shelves.read(of);
        if (now !== (over ?? was)) return now;
        await shelves.save(of, dsl);
        without(id);
        return null;
      },
      read: async (id) => {
        const { dsl, shown, others, mine } = find(id);
        return { dsl, shown, others, mine };
      },
      write: async (id, dsl) => alter(id, { ...drawn(find(id), dsl), mine: true }),
      remove: async (id) => without(id),
      save: async (id, _cwd, as) => {
        without(id);
        const file = `${as.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.kdl`;
        return as.shelf === "own" ? `/profile/library/${file}` : `.moonvane/surfaces/${file}`;
      },
      talk: async (id, cwd, asks) => {
        const draft = find(id);
        const open = sessions.find((s) => s.makes === id);
        if (open) return open.id;
        const made = { id: `making-${id}`, cwd: draft.folder ?? cwd, startedAt: Date.now(), state: "running" } as const;
        if (draft.of && !(asks ?? draft.asked)) throw new Error("Say first what Claude should change");
        pullSession({ ...made, link: "", title: draft.of ? "Edit template" : "New template", makes: id });
        alter(id, { folder: made.cwd, asked: asks ?? draft.asked });
        return made.id;
      },
      onChange: (fn) => {
        heard.add(fn);
        return () => void heard.delete(fn);
      },
    };
  }
  const shelves = templatesBridge(data.templates);
  let openFeedback: ((shot: string, folder: string, repo: string) => void) | null = null;
  const bridge: MoonVaneBridge = {
    drawn: () => undefined,
    connect: (id) => {
      const { port1, port2 } = new MessageChannel();
      held.push([id, port1]);
      port1.onmessage = (e) => (window as unknown as { heard: unknown[] }).heard.push([id, JSON.parse(e.data)]);
      for (const msg of data.said?.[id ?? ""] ?? []) port1.postMessage(JSON.stringify(msg));
      window.postMessage({ type: "moonvane:session-port", port: port2 }, location.origin, [port2]);
    },
    sessions: (fn) => {
      pushSessions = fn;
      fn(sessions);
      return () => undefined;
    },
    earlyStart: {
      set: async (ask) => {
        if (!data.early) return;
        const now = ask && { cwd: ask.cwd, since: Date.now(), ready: data.early === "ready", commands: null };
        pushEarly(now);
        const { offers } = data;
        // Claude Code lists them a while after it began.
        if (now && offers) setTimeout(() => pushEarly({ ...now, commands: offers }), 300);
      },
      onChange: (fn) => {
        pushEarly = fn;
        return () => undefined;
      },
    },
    start: async () => pullSession(data.starts) ?? refused(),
    providers: {
      status: async () =>
        data.providers ?? [
          {
            id: "claude",
            name: "Claude",
            installed: data.setup ? data.setup.tools.claude !== null : true,
            signedIn: data.setup ? data.setup.claude.state === "signed-in" : true,
          },
          {
            id: "antigravity",
            name: "Antigravity",
            installed: true,
            signedIn: data.setup === undefined,
            version: "0.4.2",
          },
        ],
    },
    saveTemplate: refused,
    templates: shelves,
    templateDrafts: templateDraftsBridge(data.templateDrafts ?? [], shelves),
    app: appBridge(data.app),
    otherApp: {
      shown: (session, fn) => {
        fn(session === data.sessions[0]?.id ? (data.otherApp ?? null) : null);
        return off();
      },
      stop: refused,
      close: refused,
      share: refused,
    },
    terminal: terminalBridge(data.shell),
    toggleTheme: refused,
    controlWindow: refused,
    onSideButton: () => () => undefined,
    pathOf: () => "",
    filePath: () => "",
    stop: refused,
    restart: refused,
    conversationOf: async (id) => {
      const said = (data.said?.[id] ?? []) as { messages?: UIMessage[]; checklist?: Noted[] }[];
      return {
        messages: said.flatMap((msg) => msg.messages ?? []),
        checklist: said.flatMap((msg) => msg.checklist ?? []),
        problem: null,
      };
    },
    outputOf: async () => null,
    imageOf: async (_id, path) => {
      const image = data.named?.[path];
      if (!image) throw new Error(`${path.slice(path.lastIndexOf("/") + 1)} isn't there`);
      return image;
    },
    unsentOf: async (id) => data.waited?.[id] ?? [],
    keepUnsent: async () => undefined,
    makeFolder: refused,
    rename: refused,
    archive: async (id) => {
      (window as unknown as { archived: string[] }).archived.push(id);
      return null;
    },
    markDone: refused,
    landOn: refused,
    targetsOf: async (id) => data.targets?.[id] ?? refused(),
    look: async (id) => void (window as unknown as { looked: (string | null)[] }).looked.push(id),
    setup: {
      welcome: async () => data.setup !== undefined,
      done: async () => undefined,
      tools: async () => data.setup?.tools ?? refused(),
      signIn: refused,
    },
    tour: {
      marks: (fn) => {
        fn(data.tourMarks ?? null);
        return () => undefined;
      },
      ...{ tried: refused, closed: async () => undefined, forget: refused },
    },
    newerBuild: {
      on: (fn) => {
        fn(data.newerBuild ?? null);
        return () => undefined;
      },
      notThis: refused,
    },
    schedules: {
      on: (fn) => {
        const { schedules: list = [], limitOpens, goes } = data;
        fn({ list, ...(limitOpens !== undefined && { limitOpens }), ...(goes && { goes }) });
        return () => undefined;
      },
      add: async () => data.trustAsk ?? refused(),
      remove: refused,
      run: refused,
    },
    limits: (fn) => {
      fn(data.limits ?? { sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null });
      return () => undefined;
    },
    raiseForToday: async () => {
      (window as unknown as { raised: boolean }).raised = true;
    },
    decided: (fn) => {
      fn(data.decided ?? {});
      return () => undefined;
    },
    takeBack: async () => data.atWork ?? refused(),
    rules: {
      on: (id, fn) => {
        fn(data.rules?.[id] ?? { words: [], standing: [] });
        return () => undefined;
      },
      add: refused,
      remove: refused,
    },
    landing: {
      on: (id, fn) => {
        fn(data.landing?.[id] ?? []);
        return () => undefined;
      },
      move: refused,
      leaveOut: refused,
      push: refused,
      commit: refused,
    },
    notes: {
      on: (id, fn) => {
        fn(data.notes?.[id] ?? [{ folder: folderOf(id), subjects: [], unread: [] }]);
        return () => undefined;
      },
      add: refused,
      edit: refused,
      remove: refused,
    },
    worksIn: async (id) => {
      const session = sessions.find((s) => s.id === id);
      return (session ? [session.cwd, ...(session.folders ?? [])] : []).map((folder, i) => ({
        ...{ folder, branch: null, remote: null },
        ...data.worksIn?.[i],
      }));
    },
    addFolder: refused,
    setFolders: refused,
    folderOf: async () => data.folder ?? { branch: null, uncommitted: 0, files: [], earlier: 0, last: null },
    folderAt: async () => data.folder ?? { branch: null, uncommitted: 0, files: [], earlier: 0, last: null },
    filesOf: async () => data.files ?? [],
    filesAt: async () => data.files ?? [],
    cloud: {
      on: (fn) => {
        fn(data.cloud ?? []);
        return () => undefined;
      },
      start: refused,
      show: refused,
      remove: refused,
      check: refused,
      findFolder: refused,
      get: refused,
      leave: refused,
      home: async () => (data.cloudHome ? { asks: data.cloudHome } : refused()),
      work: async (id) => data.cloudWork?.[id] ?? null,
      pull: refused,
      draftPull: async () => data.cloudPull ?? refused(),
      openPull: refused,
      diff: async () => diffs,
      lines: refused,
      image: refused,
    },
    workspaces: {
      on: (fn) => {
        // Without workspaces of its own, each session has a row, as a launch from an older file gives.
        fn(data.workspaces ?? ownRows());
        pushWorkspaces = fn;
        return () => undefined;
      },
      // Each move the window asks for, for a check to read; the rows stay as they are, or become `moved`.
      move: async (session, to) => {
        (window as unknown as { moves: unknown[] }).moves.push([session, to]);
        if (data.moved) pushWorkspaces(data.moved);
      },
      activate: async () => undefined,
      pin: refused,
      order: async (rows) => {
        (window as unknown as { moves: unknown[] }).moves.push(rows);
        if (data.moved) pushWorkspaces(data.moved);
      },
      resize: refused,
      even: refused,
    },
    // What main does with your groups, which the rows follow.
    groups: {
      on: (fn) => {
        pushGroups = fn;
        fn(groups);
        return () => undefined;
      },
      make: async (name, session) => {
        const id = `made-${++madeGroups}`;
        nowGroups([...groups, { id, name }]);
        putIn(holding(session), id);
        return id;
      },
      rename: async (id, name) => {
        nowGroups(groups.map((g) => (g.id === id ? { id, name } : g)));
      },
      remove: async (id) => {
        nowGroups(groups.filter((g) => g.id !== id));
        putIn((row) => row.group === id, null);
      },
      order: async (ids) => nowGroups(ids.flatMap((id) => groups.find((g) => g.id === id) ?? [])),
      put: async (session, id) => {
        (window as unknown as { moves: unknown[] }).moves.push(["group", session, id]);
        putIn(holding(session), id);
      },
    },
    pickFolder: async () => null,
    recentFolders: async () =>
      past.map((s) => ({ path: s.cwd, name: s.cwd.split("/").at(-1) ?? s.cwd, lastUsed: s.lastModified, sessions: 1 })),
    onSetupChecks: (fn) => {
      fn([
        { ok: true, label: "Claude Code found, signed in", detail: null },
        { ok: true, label: "Session host ready", detail: null },
        { ok: false, label: "Alerts: Dock badge (unsigned build)", detail: "macOS shows no notifications." },
      ]);
      return () => undefined;
    },
    openAt: async () => "last",
    claudeDefaultMode: async () => null,
    claudeDefaultModel: async () => "Opus 5.5 · high",
    needsYou: {
      onQueue: (fn) => {
        onQueue.add(fn);
        pushQueue(waiting);
        return () => onQueue.delete(fn);
      },
      answer: async () => false,
      // As main's outbox holds an answer for the undo window it starts with.
      hold: async (sessionId, msg) => {
        const at = waiting.findIndex((e) => "sessionId" in e && e.sessionId === sessionId && e.card.id === msg.id);
        const item = waiting[at];
        if (!item || !("sessionId" in item)) return null;
        const leaves = setTimeout(() => {
          sending = sending.filter((s) => s.item !== item);
          pushQueue(waiting);
        }, 8000);
        const said = "answer" in msg && "answers" in msg.answer ? Object.values(msg.answer.answers).join(" · ") : null;
        const denied = "answer" in msg && "decision" in msg.answer && msg.answer.decision === "deny";
        const outcome = denied ? "denied" : said === null ? "approved" : "answered";
        const answer: Sending = { ...item, said, outcome, until: Date.now() + 8000 };
        sending = [...sending, { item, answer, at, leaves }];
        pushQueue(waiting.filter((e) => e !== item));
        return 8000;
      },
      undo: async (cardId) => {
        const held = sending.find((s) => s.item.card.id === cardId);
        if (!held) return false;
        clearTimeout(held.leaves);
        sending = sending.filter((s) => s !== held);
        pushQueue(waiting.toSpliced(held.at, 0, held.item));
        return true;
      },
      send: async (sessionId, cardId) => {
        const held = sending.find((s) => s.item.sessionId === sessionId && s.item.card.id === cardId);
        if (!held) return;
        clearTimeout(held.leaves);
        sending = sending.filter((s) => s !== held);
        pushQueue(waiting);
      },
      onJump: (fn) => {
        (window as unknown as { jump: typeof fn }).jump = fn;
        return off;
      },
      onChime: off,
      open: async () => undefined,
      onEarlier: (fn) => {
        fn(data.earlier ?? []);
        return () => undefined;
      },
    },
    performance: {
      timeline: async () => data.performance?.day ?? refused(),
      now: async () => data.usedNow ?? { parts: {}, sessions: {}, processes: [] },
      improve: async () => refused(),
      hour: (fn) => {
        if (data.performance) fn(data.performance.hour);
        return () => undefined;
      },
      warnings: (fn) => {
        fn([]);
        return () => undefined;
      },
      stopProcess: async () => undefined,
      onOpen: () => () => undefined,
    },
    history: {
      list: async () => past,
      screens: async () => [],
      decisions: async () => JSON.parse(data.decisions ?? "[]"),
      search: async () => [],
      archived: async () => [],
      archive: async () => [],
      preview: async () =>
        data.preview ?? { first: "The export button does nothing on Safari. Can you look?", recent: [] },
      around: async () => data.around ?? { before: [], after: [] },
      reopen: refused,
      continueFrom: refused,
      bringBack: async () => undefined,
      checkoutBranch: async () => ({ folder: "/Users/ada/work/moonvane", branch: "main" }),
      kept: async () => data.keptWorktrees ?? {},
      plans: async () => data.pastPlans ?? [],
    },
    review: {
      diff: async () => diffs,
      changed: async () => [],
      newer: async () => data.newer ?? 0,
      reviewed: async () => undefined,
      settle: async () => undefined,
      skills: async () => data.reviewSkills?.skills ?? [],
      startSkill: refused,
      tick: async (session, by, n, ticked, text) =>
        changeReview(session, by, (r) => ({
          ...r,
          findings: r.findings.map((f, i) => (i === n ? { ...f, ticked, text: text ?? f.text } : f)),
        })),
      over: async (session, by) => changeReview(session, by, (r) => ({ ...r, findings: [], over: true })),
      blobs: async (_session, paths) => paths.map((path) => (data.unchanged?.[path] ? path : null)),
      lines: async (_session, blob) => data.unchanged?.[blob] ?? linesOf(diffs, blob),
      image: async (_session, blob) => data.images?.[blob] ?? refused(),
      revert: refused,
      edit: refused,
      sinceMessage: async () => data.sinceMessage ?? null,
      putBack: refused,
      open: refused,
      openChange: refused,
      draftsKept: async () => undefined,
    },
    handoff: {
      write: async () => data.handoff ?? refused(),
      save: refused,
      start: refused,
      read: refused,
      ask: async () => data.answer ?? refused(),
    },
    plan: {
      open: async () => data.openPlans ?? [],
      run: refused,
      runIn: refused,
      save: refused,
      ending: async () => ({ phaseEnd: "auto", git: true }),
      draft: async () => {
        if (data.planDraft === undefined) return refused();
        if (data.planDraft === null) return new Promise<never>(() => undefined);
        if (typeof data.planDraft === "string") throw new Error(data.planDraft);
        return data.planDraft;
      },
      change: async () => data.planChange ?? new Promise<never>(() => undefined),
      cancelDraft: async () => undefined,
      stop: refused,
      continuePaused: refused,
      leavePaused: refused,
      unqueued: refused,
      watch: (id, fn) => {
        fn(data.plans?.[id] ?? null);
        return () => undefined;
      },
      onPhaseDone: (id, fn) => {
        fn(data.phasesDone?.[id] ?? null);
        return () => undefined;
      },
      onPhaseNext: off,
    },
    spendByDay: async () => [],
    onDrawingEnded: () => () => undefined,
    onOpenTour: () => () => undefined,
    onHandoffAt: (fn) => {
      fn(60);
      return () => undefined;
    },
    onUsageWarning: (fn) => {
      fn(80);
      return () => undefined;
    },
    onWorkingSpinner: (fn) => {
      fn("orbit");
      return () => undefined;
    },
    onCodeLook: (fn) => {
      fn({ diffLayout: "unified", codeSize: 13, wrapLines: true, tabWidth: 8 });
      return () => undefined;
    },
    onVimKeys: (fn) => {
      // Written out: the page gets this function as source, without the imports of this file.
      fn({
        vimKeys: true,
        modeChip: true,
        leaveField: "esc",
        leaderPause: 400,
        hintLetters: "home-row",
        listWrap: false,
        hlPanes: "after-space",
        keys: window.moonvaneKeys,
      });
      return () => undefined;
    },
    quit: {
      onChange: (fn) => {
        (window as unknown as { quits: typeof fn }).quits = fn;
        return () => undefined;
      },
      answer: refused,
    },
    errors: {
      onChange: (fn) => {
        fn(data.errors ?? []);
        return () => undefined;
      },
      dismiss: async () => undefined,
    },
    viewFailed: async () => "a1b2c3",
    settings: {
      onChange: (fn) => {
        if (data.settings) fn(data.settings);
        return () => undefined;
      },
      onOpen: off,
      set: refused,
      follow: refused,
      about: refused,
      zoom: refused,
      removeRule: refused,
      removeAlways: refused,
      putAlways: refused,
      forgetFolder: refused,
      effort: refused,
      repos: async () => [],
      neverRead: refused,
      readAgain: refused,
      pickRepoCheckout: refused,
      clearRepoCheckout: refused,
      revealLogs: refused,
      copyDiagnostics: refused,
      openKeyMap: refused,
      openLibraryFolder: refused,
      bindKey: refused,
      listenForKey: refused,
      resetKeyMap: refused,
      projects: async () => [],
      setProject: refused,
      servers: { list: refused, add: refused, remove: refused },
      antigravityServers: { list: refused, add: refused, remove: refused },
      plugins: { list: refused, find: refused, add: refused, turn: refused, remove: refused, addMarketplace: refused },
      claude: {
        account: async () => data.setup?.claude ?? refused(),
        ...{ setToken: refused, clearToken: refused, checkLogin: refused, connectors: refused },
      },
      ownServer: {
        onChange: (fn) => {
          fn(data.ownServer ?? null);
          return () => undefined;
        },
        ...{ tryNow: refused, ask: refused, view: async () => "shell-0", start: refused, home: refused },
      },
      phone: {
        onChange: off,
        look: refused,
        offer: refused,
        withdraw: refused,
        remove: refused,
        openTailscale: refused,
      },
      gitHub: {
        onChange: (fn) => {
          fn(data.gitHub ?? { state: "off" });
          return () => undefined;
        },
        ...{
          use: refused,
          stop: refused,
          repositories: async () => data.setup?.repositories ?? refused(),
          track: refused,
          stopTracking: refused,
        },
      },
      devOps: {
        account: async () => data.setup?.devOps ?? refused(),
        signIn: refused,
        signOut: refused,
        teams: refused,
      },
    },
    pipelines: {
      runs: async () => data.pipelines?.runs ?? { azure: { state: "signed-out" }, gitHub: { state: "signed-out" } },
      jobs: async (run) => data.pipelines?.jobs[run.id] ?? { jobs: [], claudeReads: false },
      log: async () => data.pipelines?.log ?? refused(),
      explain: async () => data.pipelines?.why ?? refused(),
      rerun: refused,
      cancel: refused,
      definitions: async () => [],
      run: refused,
    },
    sprint: {
      onTeam: (fn) => {
        fn(data.sprint?.team ?? null);
        return () => undefined;
      },
      known: async () => data.sprintOffline ?? null,
      sizes: async () => data.sprintSizes ?? {},
      drop: async () => {
        // Azure DevOps takes a moment, in which the card stands in its new column.
        await new Promise((done) => setTimeout(done, 100));
        return data.dropped ?? refused();
      },
      read: async () => {
        if (data.sprintFails === null) return new Promise(() => undefined);
        if (data.sprintOffline) return { offline: "MoonVane can't reach Azure DevOps" };
        if (data.sprintNoAccess) return { noAccess: data.sprintNoAccess };
        if (data.sprintFails) throw new Error(data.sprintFails);
        return data.sprint ?? { team: null, sprints: [], sprint: null };
      },
      teams: refused,
      follow: refused,
      onLooks: (fn) => {
        fn(data.sprintLooks ?? {});
        pushLooks = fn;
        return () => undefined;
      },
      look: async (team, look) => pushLooks({ [team]: look }),
    },
    work: {
      onChange: (fn) => {
        fn(data.work ?? { state: "signed-out" });
        return () => undefined;
      },
      readNow: refused,
      standUp: async () => data.standUp ?? refused(),
      onKept: (fn) => {
        fn({});
        return () => undefined;
      },
      keep: refused,
    },
    builds: {
      onChange: (fn) => {
        fn(data.builds ?? { state: "signed-out" });
        return () => undefined;
      },
    },
    outbox: {
      onChange: (fn) => {
        fn(data.unsent ?? []);
        return () => undefined;
      },
      drop: async () => undefined,
      send: async () => undefined,
    },
    discussions: {
      onChange: (fn) => {
        fn(data.discussions ?? { state: "signed-out" });
        pushDiscussions = fn;
        return () => undefined;
      },
      readNow: refused,
      setAside: async ({ id, aside }) => {
        const all = data.discussions;
        if (all?.state !== "synced") return refused();
        const mention = aside ? "aside" : "new";
        pushDiscussions({ ...all, items: all.items.map((d) => (d.id === id ? { ...d, mention } : d)) });
        pushQueue(waiting.filter((e) => !(aside && "mention" in e && e.mention.id === id)));
      },
    },
    items: {
      known: async ({ id }) => {
        const [item, check] = [data.items?.[id], data.checks?.[id]];
        return item && check ? { at: check.at, item, check } : null;
      },
      read: async ({ id }) => {
        if (data.itemsFail) throw new Error(data.itemsFail);
        return data.unsent ? refused() : (data.items?.[id] ?? refused());
      },
      check: refused,
      history: async ({ id }) => data.histories?.[id] ?? refused(),
      split: async () => data.split ?? refused(),
      teammates: async () => data.teammates ?? refused(),
      people: async () => data.teammates ?? [],
      linkables: async (_, { sign, query }) =>
        (data.linkables ?? []).filter((one) => {
          if (one.sign !== sign) return false;
          return /^\d+$/.test(query) ? one.id === Number(query) : one.title.toLowerCase().includes(query.toLowerCase());
        }),
      createTasks: async () => data.tasksMade ?? refused(),
      draft: async ({ id }) => data.drafts?.[id] ?? refused(),
      sumUp: async ({ id }, upTo) => {
        const text = data.summaries?.[id];
        return text ? { upTo, text } : null;
      },
      organizations: async () => ["shop"],
      picture: refused,
      start: async () => ({ folder: data.starts?.cwd ?? null, discussions: true }),
      comment: refused,
      states: async () => data.states ?? refused(),
      sprints: async () => data.sprints ?? [],
      move: async () => data.itemMoved ?? refused(),
      // Someone else wrote in it meanwhile.
      edit: async ({ id }) => {
        const theirs = data.edited;
        const had = data.items?.[id];
        if (!theirs || !had || !data.items) return refused();
        data.items[id] = { ...had, rev: had.rev + 1, description: theirs };
        return { state: "changed", now: theirs.text };
      },
      link: refused,
    },
    follows: {
      onChange: (fn) => {
        fn(data.follows ?? []);
        return () => undefined;
      },
      answer: refused,
    },
    search: {
      // By words in the title, as Azure DevOps would, and everything open without any.
      find: async ({ words }) => {
        const { found } = data;
        if (!found || words === "") return found ?? null;
        const items = found.items.filter((i) => i.title.toLowerCase().includes(words.toLowerCase()));
        return { ...found, items, total: items.length, old: null, rest: [] };
      },
      issues: async (_asked, _after, within) => {
        const all = data.foundIssues;
        if (!all || within === null) return all ?? null;
        const items = all.items.filter((i) => i.organization.toLowerCase() === within);
        return { ...all, items };
      },
      more: refused,
    },
    pulls: {
      onChange: (fn) => {
        fn(inbox);
        return () => undefined;
      },
      syncNow: async () => undefined,
      diff: async () => data.pullDiffs ?? refused(),
      lines: async (blob) => data.pullLines ?? linesOf(data.pullDiffs, blob),
      image: async (blob) => data.images?.[blob] ?? refused(),
      threads: async () => data.threads ?? [],
      avatar: refused,
      iterations: async () => data.iterations ?? [],
      definitions: async (_pull, name) => data.definitions?.[name] ?? refused(),
      pushRead: async () => data.pushRead ?? refused(),
      post: refused,
      postLeft: refused,
      leftThreads: async () => data.threads ?? [],
      viewed: async () => [],
      markViewed: async () => undefined,
      own: async () => pullSession(data.own),
      review: async () => pullSession(data.review),
      reply: refused,
      fixState: async () => null,
      posted: async () => [],
      postedPutAway: async () => undefined,
      push: refused,
      target: refused,
      bringIn: refused,
      merge: refused,
      setWaiting: refused,
      markReady: refused,
      suggest: async () => data.suggestions ?? [],
      onComments: (fn) => {
        fn(data.comments ?? []);
        return () => undefined;
      },
      skills: async () => data.reviewSkills ?? { folder: null, skills: [] },
      startSkill: refused,
      onFindings: (fn) => {
        fn(data.findings ?? {});
        return () => undefined;
      },
      seen: async () => undefined,
      read: async () => undefined,
      readAgain: async () => undefined,
      readNext: async () => undefined,
      openFile: refused,
      onRepoCheckouts: (fn) => {
        fn({});
        return () => undefined;
      },
      sessionPull: async () => data.sessionPull ?? null,
      openSessionPull: refused,
    },
    feedback: {
      onOpen: (fn) => {
        openFeedback = fn;
        return () => {
          openFeedback = null;
        };
      },
      send: refused,
      ask: () => {
        if (data.feedbackShot)
          openFeedback?.(data.feedbackShot, "~/.config/moonvane/feedback", "snuffish-labs/moonvane");
      },
    },
  };
  Object.assign(globalThis, { moonvane: bridge });
}
