// SessionHub: MoonVane's native session hub combining CardBroker, SurfaceController, Transcript,
// AgentStatus, Tabs, SettingsController, and SubagentController over AG-UI StreamChunks.

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { EventType, type StreamChunk, type UIMessage } from "@tanstack/ai";
import type { CompactEvent, UsageUpdate } from "../agent/agent.js";
import { STOPPED_CODE, TOKEN_REJECTED } from "../agent/agui.js";
import type { BackgroundTask } from "../agent/background-tasks.js";
import { CardBroker } from "../cards/cards.js";
import { attributed, writerOf } from "../conversation/said.js";
import { Transcript } from "../conversation/transcript.js";
import {
  ANSWER_COMMENTS_TOOL,
  answerMsgOf,
  type Card,
  type CardOutcome,
  CHECKLIST_TOOL,
  CHOICE_TOOL,
  type ChatQuestion,
  capabilitiesFor,
  type Doing,
  type EffortLevel,
  FIND_OTHER_APP_TOOL,
  HAND_IN_FINDINGS_TOOL,
  type HostMsg,
  type ImageInput,
  LOOK_AT_APP_TOOL,
  LOOK_AT_OTHER_APP_TOOL,
  type McpServerInfo,
  type Noted,
  PERMISSION_MODES,
  type ProposedMsg,
  type ProviderCapabilities,
  type ProviderId,
  READ_NOTES_TOOL,
  READ_ONLY_REASON,
  REPORT_TOOL,
  type RunningTask,
  type SaidBy,
  type SayMsg,
  type SlashCommandInfo,
  STOP_APP_TOOL,
  STOPPED_WAITING,
  type StartsWithMsg,
  type SubagentInfo,
  type TurnEnd,
  type UnsayMsg,
  type UsageInfo,
  WORK_DONE_TOOL,
  WROTE_INSTEAD,
  type WriteMsg,
} from "../protocol.js";
import { type Clock, realClock } from "../runtime/lifecycle.js";
import { Tabs } from "../runtime/tabs.js";
import { SurfaceController } from "../surfaces/controller.js";
import { SURFACE_MCP_TOOLS } from "../surfaces/feature.js";
import { MainFeeds, readFeed } from "../surfaces/feeds.js";
import type { StageSurface, SurfaceHistoryRecord } from "../surfaces/history-store.js";
import { AgentStatus, type AuthState } from "./agent-status.js";
import { AppCalls } from "./app-tools.js";
import { type AsideReplyMsg, Asides, asideMsgOf } from "./aside-controller.js";
import { bashContext, runShell, type ShellFn } from "./bash.js";
import { capResult, checkImages, checkMessage, SESSION_CAPS } from "./caps.js";
import { Checklist } from "./checklist.js";
import { CoordinatorCalls } from "./coordinator.js";
import { AGENT_STOPPED, type HubCore, replyError, type SessionAgent, type SessionClient } from "./hub-core.js";
import { handleMcp, mcpMsgOf } from "./mcp-controller.js";
import type { ModelWindows } from "./model-windows.js";
import { type PendingAsker, settle } from "./pending-work.js";
import {
  type SessionSettings,
  SettingsController,
  type SettingsInitial,
  type SettingsMsg,
} from "./settings-controller.js";
import { SubagentController } from "./subagent-controller.js";

export type { AuthState } from "./agent-status.js";
export type { SessionAgent as SessionAgentLike } from "./hub-core.js";
export type { SessionSettings } from "./settings-controller.js";

export type SessionContext = {
  cwd: string;
  sessionId: string | null;
  forkOf: string | null;
  resumed?: boolean;
};

export type SessionServerMsg =
  | {
      type: "hello";
      provider: ProviderId;
      capabilities: ProviderCapabilities;
      context: SessionContext;
      auth: AuthState;
      authError?: string;
      projectSettings: boolean | null;
      usage: UsageInfo;
      commands: SlashCommandInfo[];
      mcpServers: McpServerInfo[] | null;
      subagents: SubagentInfo[];
      threadId: string;
      messages: UIMessage[];
      cards: Card[];
      busy: boolean;
      stopped: boolean;
      resumable: boolean;
      settings: SessionSettings;
      /** Not there while Claude has said nothing of its work. */
      checklist?: readonly Noted[];
    }
  /** What Claude says of its work, all of it, whenever that changed. */
  | { type: "checklist"; checklist: readonly Noted[] }
  | { type: "context"; context: SessionContext }
  | { type: "auth"; auth: AuthState; error?: string }
  | { type: "project-settings"; loaded: boolean }
  | { type: "usage"; usage: UsageInfo }
  | { type: "commands"; commands: SlashCommandInfo[] }
  | { type: "mcp-servers"; servers: McpServerInfo[] }
  | { type: "mcp-sign-in-page"; name: string; url: string }
  | { type: "mcp-refused"; name: string; message: string }
  | AsideReplyMsg
  | { type: "subagent"; subagent: SubagentInfo }
  | { type: "subagent-note-sent"; id: string }
  | { type: "busy"; busy: boolean }
  | { type: "stopped"; resumable: boolean }
  | { type: "session-settings"; settings: SessionSettings }
  | { type: "card"; card: Card }
  | { type: "card-closed"; id: string; outcome?: CardOutcome }
  | { type: "agui"; chunk: StreamChunk }
  | { type: "chunk"; chunk: StreamChunk }
  /** `command` is the `! <cmd>` that was refused, for the message box to give back. */
  | { type: "error"; message: string; command?: string };

export type SessionHubOptions = {
  context: SessionContext;
  /** Which provider runs this session; defaults to `"claude"`. */
  provider?: ProviderId;
  /** Capability flags advertised on `hello`; defaults to `capabilitiesFor(provider)`. */
  capabilities?: ProviderCapabilities;
  clock?: Clock;
  /** What main's time to answer is taken with; `clock` when left out. */
  mainClock?: Clock | undefined;
  threadId?: string;
  graceMs?: number;
  settings?: SettingsInitial;
  shell?: ShellFn;
  onHostMsg?: (msg: HostMsg) => void;
  /** The session signs in with Claude Code's own login, not with MoonVane's token. */
  ownLogin?: boolean;
  onClientsChanged?: (count: number) => void;
  /** The rules in Claude Code's settings that make it ask; null while they aren't known. */
  askRules?: () => readonly string[] | null;
  /** `files`: what the user put back in the folder with it, by name. */
  onRewind?: (messageId: string, files: readonly string[]) => Promise<void>;
  onRemoveTurn?: (messageId: string) => Promise<void>;
  onPutBack?: () => Promise<void>;
  /** Keeps the session's stage when a turn or the session ends, for when it is resumed. */
  onStage?: (sessionId: string, stage: readonly StageSurface[]) => void;
  /** Keeps the session's checklist whenever it changed. */
  onChecklist?: (sessionId: string, noted: readonly Noted[]) => void;
  /** The models' context windows from before this process. */
  windows?: ModelWindows;
  /** Keeps who wrote a message that isn't the user's, by its id, before Claude Code gets it. */
  onSaid?: (messageId: string, by: SaidBy) => void;
  /** Persists closed/answered surface records once `context.sessionId` is known. */
  onSurfaceRecord?: (sessionId: string, record: Omit<SurfaceHistoryRecord, "sessionId">) => void;
};

export const PHASE_DONE_TOOL = "mcp__kladler-phase__phase_done";

export const MOONVANE_AUTO_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  ...SURFACE_MCP_TOOLS,
  PHASE_DONE_TOOL,
  WORK_DONE_TOOL,
  REPORT_TOOL,
  READ_NOTES_TOOL,
  CHECKLIST_TOOL,
  CHOICE_TOOL,
  LOOK_AT_APP_TOOL,
  STOP_APP_TOOL,
  FIND_OTHER_APP_TOOL,
  HAND_IN_FINDINGS_TOOL,
  ANSWER_COMMENTS_TOOL,
  // Main shows only an app whose card you allowed.
  LOOK_AT_OTHER_APP_TOOL,
]);

const RUN_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const LOGIN_REJECTED_NOTICE =
  "Claude Code's own login doesn't work any more. Run `claude auth login` in a terminal, then restart MoonVane.";
const TOKEN_REJECTED_NOTICE =
  "Claude rejected the token in ~/.claude/settings.api-key.json. Run `claude setup-token`, save the new token there, then restart MoonVane.";

function capChunk(chunk: StreamChunk): StreamChunk {
  if (chunk.type !== EventType.TOOL_CALL_RESULT) return chunk;
  const content = (chunk as { content?: unknown }).content;
  if (typeof content !== "string" || content.length <= SESSION_CAPS.value) return chunk;
  return { ...chunk, content: capResult(content, SESSION_CAPS.value) } as StreamChunk;
}

/** How long changes to the last turn gather before main hears of them. */
const LATEST_MS = 250;

/** A call as main hears of it. Only these tools' description says what the call does; another's can be a whole text. */
function doingOf({ toolCallName, input }: { toolCallName?: string; input?: unknown }): Doing {
  const name = toolCallName ?? "";
  const { description } = (input ?? {}) as { description?: unknown };
  const says = ["Bash", "Agent", "Task"].includes(name) && typeof description === "string" && description !== "";
  return { name, ...(says && { description: description.slice(0, 120) }) };
}

function endOf(chunk: StreamChunk): TurnEnd {
  if (chunk.type === EventType.RUN_FINISHED) return "done";
  return (chunk as { code?: string }).code === STOPPED_CODE ? "stopped" : "error";
}

const errorText = (chunk: StreamChunk) => String((chunk as { message?: unknown }).message ?? "").trim();

/** What broke the turn; undefined when nothing did, or when the session itself did. */
function turnError(chunk: StreamChunk): string | undefined {
  if (endOf(chunk) !== "error" || (chunk as { code?: string }).code === "agent_stopped") return undefined;
  const text = errorText(chunk);
  return TOKEN_REJECTED.test(text) ? undefined : text;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Native MoonVane session hub: owns cards, DSL surfaces, transcript, tabs, settings, and subagents. */
export class SessionHub {
  readonly cards: CardBroker;
  readonly surfaces: SurfaceController;
  /** The surface feeds that Electron main reads. */
  readonly mainFeeds: MainFeeds;
  /** What a coordinator's tools ask Electron main. */
  readonly provider: ProviderId;
  readonly capabilities: ProviderCapabilities;
  readonly coordinatorCalls: CoordinatorCalls;
  readonly appCalls: AppCalls;
  readonly checklist = new Checklist((noted) => {
    this.keepChecklist();
    this.broadcast({ type: "checklist", checklist: noted });
  });
  threadId: string;
  private tabs: Tabs<SessionServerMsg>;
  private transcript = new Transcript();
  private status: AgentStatus;
  private settings: SettingsController;
  private subagents: SubagentController;
  private agent: SessionAgent | null = null;
  private backgroundTasks: BackgroundTask[] = [];
  private busy = false;
  private stopped = false;
  /** The session is being stopped: its Claude Code ends before it could read anything more. */
  private ending = false;
  /** The user messages whose turns haven't ended, oldest first: the agent runs them in this order. */
  private openTurns: string[] = [];
  /** The turn the user stopped, until it ends. */
  private stopping: string | null = null;
  /** How often the request was sent that breaks the turn now ending. */
  private tries = 1;
  /** The turn whose chat says already that Claude Code couldn't compact in it: it can try again at each step. */
  private saidUncompacted: string | null = null;
  /** The messages sent into the running turn that Claude hasn't read. */
  private steered: string[] = [];
  /** The tool calls of Claude's step that have no result yet. */
  private openCalls = new Set<string>();
  /** The calls under way whose input is whole, oldest first, as main hears of the last one. */
  private doing = new Map<string, Doing>();
  /** The question main was last told Claude asks in the chat. */
  private asked: ChatQuestion | null = null;
  private bashRun: AbortController | null = null;
  private held: (() => void)[] = [];
  /** What MoonVane says next, and what the user wrote on a phone (without `by`), once nothing runs. */
  private unsaid: (Omit<SayMsg, "type"> | (Omit<WriteMsg, "type"> & { by?: never }))[] = [];
  /** Main follows the last turn, and the timer that tells it of a change. */
  private followed = false;
  private telling: unknown = null;
  /** The `! <cmd>` the user sent while the turn of what MoonVane said ran: it runs after that turn. */
  private nextCommand: (() => void) | null = null;
  /** The user message of the last turn that isn't the user's. */
  private saidTurn: string | null = null;
  private subagentCalls = new Map<string, string>();
  /** Which session's surfaces at which revisions `onStage` got last; null before any were kept. */
  private keptStage: string | null = null;
  private pendingSurfaceRecords: Omit<SurfaceHistoryRecord, "sessionId">[] = [];
  /** Queued user messages reported by each connected tab; cleared when a tab disconnects. */
  private clientQueued = new Map<SessionClient<SessionServerMsg>, number>();
  private lastQueued = 0;
  private clock: Clock;

  constructor(private opts: SessionHubOptions) {
    this.provider = opts.provider ?? "claude";
    this.capabilities = opts.capabilities ?? capabilitiesFor(this.provider);
    this.clock = opts.clock ?? realClock;
    this.threadId = opts.threadId ?? randomUUID();
    this.status = new AgentStatus((m) => this.broadcast(m), this.opts.windows);
    this.tabs = new Tabs<SessionServerMsg>(this.clock, {
      ...(opts.graceMs !== undefined ? { graceMs: opts.graceMs } : {}),
      onChanged: (n) => this.opts.onClientsChanged?.(n),
      onLost: () => {
        settle("tab-lost", this.cards, this.surfaces.broker);
      },
    });
    this.cards = new CardBroker(
      {
        onCard: (card) => this.broadcast({ type: "card", card }),
        onClosed: (id, outcome) => this.broadcast({ type: "card-closed", id, ...(outcome ? { outcome } : {}) }),
        onAlways: (kinds) => this.opts.onHostMsg?.({ type: "always", kinds }),
      },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      this.opts.context.cwd,
      this.opts.askRules ?? (() => []),
    );
    const core: HubCore<SessionServerMsg, SessionHubOptions, SessionAgent> = {
      opts: this.opts,
      clock: this.clock,
      agent: () => this.agent,
      busy: () => this.busy,
      stopped: () => this.stopped,
      broadcast: (m) => this.broadcast(m),
      rehello: () => this.broadcast(this.hello()),
      notice: (text) => this.notice(text),
      submit: (text, runId, images) => this.submit(text, runId, images),
      usageModel: () => this.status.usage.model,
      transcript: () => this.transcript,
      broadcastSnapshot: () => this.broadcastSnapshot(),
      setBusy: (b) => this.setBusy(b),
      setAuth: (a, err) => this.setAuth(a, err),
      threadId: () => this.threadId,
    };
    const mainClock = opts.mainClock ?? this.clock;
    this.mainFeeds = new MainFeeds((ask, name) => this.opts.onHostMsg?.({ type: "feed", ask, name }), mainClock);
    this.coordinatorCalls = new CoordinatorCalls(
      (ask, call) => this.opts.onHostMsg?.({ type: "coordinate", ask, call }),
      mainClock,
    );
    this.appCalls = new AppCalls((msg) => this.opts.onHostMsg?.(msg));
    this.surfaces = new SurfaceController({
      hub: core,
      ...(opts.onHostMsg ? { onHostMsg: opts.onHostMsg } : {}),
      onRecord: (rec) => this.recordSurface(rec),
      readFeed: (name) =>
        readFeed(name, { cwd: this.opts.context.cwd, main: this.mainFeeds, tasks: this.backgroundTasks }),
      now: () => this.clock.now(),
    });
    const keeps = {
      keepMode: (mode: string | null) => this.keepMode(mode),
      keepEffort: (effort: EffortLevel | null) => opts.onHostMsg?.({ type: "effort", effort }),
    };
    this.settings = new SettingsController({ ...core, ...keeps }, opts.settings);
    this.subagents = new SubagentController(core, (id) => this.status.subagent(id), this.cards);
  }

  private recordSurface(rec: Omit<SurfaceHistoryRecord, "sessionId">): void {
    const sink = this.opts.onSurfaceRecord;
    if (!sink) return;
    const sid = this.opts.context.sessionId;
    if (sid) {
      sink(sid, rec);
      return;
    }
    this.pendingSurfaceRecords.push(rec);
  }

  get context(): SessionContext {
    return this.opts.context;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  sessionSettings(): SessionSettings {
    return this.settings.current();
  }

  /** The model the user picked; null when Claude Code chose it. */
  pickedModel(): string | null {
    return this.settings.picked();
  }

  /** The model a resumed conversation ran on last: Claude Code goes on with it. */
  goesOnWith(model: string | null): void {
    this.settings.goesOnWith(model);
  }

  /** Resolves once Claude Code has answered every settings change asked for so far. */
  settingsSettled(): Promise<void> {
    return this.settings.settled();
  }

  broadcast(msg: SessionServerMsg): void {
    this.tabs.broadcast(msg);
  }

  connect(client: SessionClient<SessionServerMsg>): void {
    this.tabs.connect(client, this.hello());
    this.surfaces.syncTab(client);
  }

  disconnect(client: SessionClient<SessionServerMsg>): void {
    this.tabs.disconnect(client);
    if (this.clientQueued.delete(client)) this.tellQueued();
  }

  private tellQueued(): void {
    let total = this.unsaid.filter((m) => !m.by).length;
    for (const n of this.clientQueued.values()) total += n;
    if (total === this.lastQueued) return;
    this.lastQueued = total;
    this.opts.onHostMsg?.({ type: "queued", count: total });
  }

  private hello(): SessionServerMsg {
    const checklist = this.checklist.current();
    return {
      type: "hello",
      provider: this.provider,
      capabilities: this.capabilities,
      context: this.opts.context,
      ...this.status.hello(),
      threadId: this.threadId,
      messages: this.transcript.snapshot() as UIMessage[],
      cards: this.cards.cards(),
      busy: this.busy,
      stopped: this.stopped,
      resumable: false,
      settings: this.settings.current(),
      ...(checklist.length > 0 && { checklist }),
    };
  }

  attachAgent(agent: SessionAgent): void {
    this.agent = agent;
    // It fails only with Claude Code's start, which the session says itself.
    void this.settings.loadModels(agent).catch(() => undefined);
    for (const run of this.held.splice(0)) run();
    this.sayNext();
  }

  /** Sets the mode and model picked after Claude Code had started: before anything the user sends. */
  startsWith(picked: Pick<StartsWithMsg, "mode" | "model">): void {
    if (!this.agent) {
      this.held.push(() => this.startsWith(picked));
      return;
    }
    this.settings.startsWith(picked).catch((err: unknown) => {
      this.notice(
        `Claude Code didn't take what you picked on New session: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  setAuth(auth: AuthState, error?: string): void {
    this.status.setAuth(auth, error);
  }

  setProjectSettings(loaded: boolean): void {
    this.status.setProjectSettings(loaded);
  }

  setSessionId(sessionId: string): void {
    const before = this.opts.context.sessionId;
    this.opts.context = { ...this.opts.context, sessionId };
    // A copy starts with the list of the session it copies, and has a file of its own from its first turn.
    if (before === null && this.checklist.current().length > 0) this.keepChecklist();
    if (before !== null && before !== sessionId) this.checklist.startOver();
    const sink = this.opts.onSurfaceRecord;
    if (sink && this.pendingSurfaceRecords.length > 0) {
      for (const rec of this.pendingSurfaceRecords.splice(0)) sink(sessionId, rec);
    }
    this.broadcast({ type: "context", context: this.opts.context });
  }

  setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.broadcast({ type: "busy", busy });
    if (busy) return;
    this.keepStage();
    this.sayNext();
  }

  /** Keeps the stage for a resume, when it changed: after each turn, so a crash loses at most the running one's. */
  private keepStage(): void {
    const sid = this.opts.context.sessionId;
    // The end itself closes the surfaces, so what was kept just before it stands.
    if (!sid || !this.opts.onStage || this.stopped) return;
    const stage = this.surfaces.broker.stage();
    const key = [sid, ...stage.map((s) => `${s.id}@${s.openedAt}:${s.rev}`)].join("\n");
    if (key === this.keptStage || (stage.length === 0 && this.keptStage === null)) return;
    this.keptStage = key;
    this.opts.onStage(sid, stage);
  }

  private keepChecklist(): void {
    const sid = this.opts.context.sessionId;
    if (sid) this.opts.onChecklist?.(sid, this.checklist.current());
  }

  /** Goes on with a checklist from before: of the session that is resumed or copied, or what a rewind left. */
  reopenChecklist(noted: readonly Noted[]): void {
    if (noted.length === 0) return;
    this.checklist.goOnWith(noted);
    this.keepChecklist();
    this.broadcast({ type: "checklist", checklist: this.checklist.current() });
  }

  /** Opens the stage kept before the session was resumed. */
  reopenStage(stage: readonly StageSurface[]): void {
    this.surfaces.broker.reopen(stage);
    // The log has one, so an empty stage is kept from here on too.
    this.keptStage = "";
  }

  setUsage(update: UsageUpdate): void {
    this.status.updateUsage(update);
  }

  setCommands(commands: SlashCommandInfo[]): void {
    this.status.setCommands(commands);
    this.opts.onHostMsg?.({ type: "commands", commands });
  }

  setMcpServers(servers: McpServerInfo[]): void {
    this.status.setMcpServers(servers);
  }

  setBackgroundTasks(tasks: BackgroundTask[]): void {
    const ran = this.runningTasks();
    this.backgroundTasks = tasks;
    const running = this.runningTasks();
    // Claude Code tells each step a subagent takes, which changes nothing here.
    if (!isDeepStrictEqual(running, ran)) this.opts.onHostMsg?.({ type: "background", tasks: running });
  }

  private runningTasks(): RunningTask[] {
    return this.backgroundTasks
      .filter((t) => t.status === "running")
      .map(({ id, kind, description, startedAt, server }) => ({
        ...{ id, kind, description, startedAt: Date.parse(startedAt) },
        ...(server && { server }),
      }));
  }

  setSubagent(subagent: SubagentInfo): void {
    this.status.updateSubagent(subagent);
    if (subagent.status !== "running") {
      this.surfaces.broker.cancel("stopped", {
        keepDetached: true,
        only: (a) => a.kind === "subagent" && a.id === subagent.id,
      });
    }
  }

  /** Associates an SDK toolUseId with the subagent taskId that invoked it. */
  recordSubagentCall(toolUseId: string, taskId: string): void {
    if (!toolUseId || !taskId) return;
    if (this.subagentCalls.size >= 1000) {
      const oldest = this.subagentCalls.keys().next().value;
      if (oldest) this.subagentCalls.delete(oldest);
    }
    this.subagentCalls.set(toolUseId, taskId);
  }

  /** Resolves the PendingAsker (main thread or labeled subagent) for a tool call. */
  askerFor(toolUseId: string | undefined): PendingAsker {
    if (!toolUseId) return { kind: "main" };
    const taskId = this.subagentCalls.get(toolUseId);
    if (!taskId) return { kind: "main" };
    const sub = this.status.subagent(taskId);
    const label = sub ? [sub.agentType, sub.description].filter(Boolean).join(" · ") || sub.name || taskId : taskId;
    return { kind: "subagent", id: taskId, label, ...(sub?.name ? { name: sub.name } : {}) };
  }

  notice(text: string): void {
    this.transcript.addNotice(text);
    this.broadcastSnapshot();
  }

  onAgentChunk(chunk: StreamChunk): void {
    const capped = capChunk(chunk);
    this.transcript.addChunk(capped);
    this.trackSteered(capped);
    this.trackDoing(capped);
    const kept = this.trackTurn(capped);
    this.broadcast({ type: "agui", chunk: capped });
    if (capped.type === EventType.RUN_ERROR) this.handleRunError(capped, kept);
    this.tellLatest();
    this.sayNext();
  }

  /** Claude reads a message sent into its turn after the tool calls under way, so what those open comes before it. */
  private trackSteered(chunk: StreamChunk): void {
    const ended = chunk.type === EventType.RUN_FINISHED || chunk.type === EventType.RUN_ERROR;
    if (chunk.type === EventType.TOOL_CALL_START) this.openCalls.add(chunk.toolCallId);
    if (chunk.type === EventType.TOOL_CALL_RESULT) this.openCalls.delete(chunk.toolCallId);
    else if (ended) this.openCalls.clear();
    else return;
    for (const id of this.steered) this.surfaces.broker.checkpoint(id);
    if (this.openCalls.size > 0) return;
    const read = this.steered.at(-1);
    if (read !== undefined) this.checklist.read(read);
    this.steered = [];
  }

  /** Tells main which call is under way: a phone's list shows it without the conversation. */
  private trackDoing(chunk: StreamChunk): void {
    const before = [...this.doing.values()].at(-1);
    if (chunk.type === EventType.TOOL_CALL_END) this.doing.set(chunk.toolCallId, doingOf(chunk));
    if (chunk.type === EventType.TOOL_CALL_RESULT) this.doing.delete(chunk.toolCallId);
    if (chunk.type === EventType.RUN_FINISHED || chunk.type === EventType.RUN_ERROR) this.doing.clear();
    const now = [...this.doing.values()].at(-1);
    if (now !== before) this.opts.onHostMsg?.({ type: "doing", call: now ?? null });
  }

  /** Keeps when each turn ran and how it ended. Tabs hear of an end before the chunk that ends it, which sends a tab's next queued message. True when the chat has the turn that ended. */
  private trackTurn(chunk: StreamChunk): boolean {
    let kept = false;
    const now = this.clock.now();
    if (chunk.type === EventType.RUN_STARTED) {
      if (this.openTurns.length > 0) return false;
      const resumed = this.transcript.resumeTurn(now);
      if (resumed === null) return false;
      this.openTurns.push(resumed);
      this.opts.onHostMsg?.({ type: "begins", id: resumed });
      // One sent too late for the turn before it is what Claude goes on with now.
      this.checklist.read(this.transcript.lastFromUser() ?? resumed);
      this.opts.onHostMsg?.({ type: "work" });
    } else if (chunk.type === EventType.RUN_FINISHED || chunk.type === EventType.RUN_ERROR) {
      const ended = this.openTurns.shift();
      if (ended === undefined) return false;
      kept = this.transcript.endTurn(ended, now, this.howEnded(ended, chunk), turnError(chunk), this.tries);
      this.stopping = null;
      this.tries = 1;
      this.checklist.turnEnded();
      // Claude Code is gone, so the turns still waiting never run.
      if ((chunk as { code?: string }).code === "agent_stopped") this.openTurns = [];
      this.startQueued(now);
    } else return false;
    this.broadcastSnapshot();
    return kept;
  }

  /** The queued turn that stands first begins, now that the one before it ended. */
  private startQueued(now: number): void {
    const next = this.openTurns[0];
    if (next === undefined) return;
    // Claude reads a queued message only now, after what the turn before it did to the surfaces.
    this.surfaces.broker.checkpoint(next);
    this.checklist.read(next);
    this.startTurn(next, now);
    // One result can answer both. Its `idle` went before this, so nothing would end the work said here.
    if (this.busy) this.opts.onHostMsg?.({ type: "work" });
  }

  private startTurn(id: string, now: number): void {
    this.transcript.startTurn(id, now, this.status.usage.context?.tokens);
    this.opts.onHostMsg?.({ type: "begins", id });
  }

  /** Claude Code compacts the conversation, as you asked or by itself. How your `/compact` failed is in its own turn. */
  onCompact(compact: CompactEvent): void {
    const running = this.openTurns[0];
    if (compact.state === "done") this.transcript.addCompact(compact.summary, compact.asked);
    if (running !== undefined && compact.state !== "done")
      this.transcript.setCompacting(running, compact.state === "runs" ? { asked: false } : null);
    if (running !== undefined && compact.state === "ended" && compact.error !== undefined)
      this.sayUncompacted(running, compact.error);
    this.broadcastSnapshot();
  }

  private sayUncompacted(running: string, error: string): void {
    if ([this.stopping, this.saidUncompacted].includes(running) || this.transcript.isYourCompact(running)) return;
    this.saidUncompacted = running;
    this.transcript.addNotice(`Claude Code couldn't compact the conversation: ${error}`);
  }

  /** Claude finished an answer in the running turn. */
  onAnswered(): void {
    const running = this.openTurns[0];
    if (running !== undefined) this.transcript.markAnswered(running);
  }

  /** An error ends the running turn. Main hears of it before the turn's `idle`, so that it says nothing into the end. */
  onFailed(error: string, tries: number): void {
    this.tries = tries;
    this.dropWakes();
    this.opts.onHostMsg?.({ type: "failed", error, tries, gone: false });
  }

  /** A coordinator that stopped is woken only once it goes on: main holds those it hasn't got, and wakes it with all. */
  private dropWakes(): void {
    this.unsaid = this.unsaid.filter(({ by }) => by?.wake === undefined);
  }

  /** The session is about to end. What MoonVane still has to say waits for the next process, which main tells. */
  sayNoMore(): void {
    this.ending = true;
  }

  /** Claude Code ended: by itself, or `asked` to. */
  onAgentExit(error?: Error, asked = false): void {
    this.dropWakes();
    const why = error?.message ?? this.status.hello().authError ?? "Claude Code ended.";
    if (!asked) this.opts.onHostMsg?.({ type: "failed", error: why, tries: 1, gone: true });
    this.keepStage();
    this.checklist.turnEnded();
    this.stopped = true;
    this.setBusy(false);
    settle("stopped", this.cards, this.surfaces.broker);
    this.broadcast({ type: "stopped", resumable: false });
    if (error) this.notice(`Claude Code stopped: ${error.message}`);
    this.sayNext();
  }

  /** The user message `id` and the chat before it, for a rewind. Throws when the chat can't be cut there now. */
  rewindTarget(id: string): NonNullable<ReturnType<Transcript["rewindTo"]>> {
    if (this.busy) throw new Error("Claude is still working. Stop the turn, then rewind.");
    const target = this.transcript.rewindTo(id);
    if (!target) throw new Error("That message is no longer in the chat.");
    return target;
  }

  /** The turn the user's message `id` began. Throws when it can't be taken out now. */
  turnToRemove(id: string): NonNullable<ReturnType<Transcript["turnOf"]>> {
    if (this.busy) throw new Error("Claude is still working. Stop the turn, then remove it.");
    const turn = this.transcript.turnOf(id);
    if (!turn) throw new Error("That turn is no longer in the chat.");
    return turn;
  }

  /** The last message in the chat that was given to Claude; null when there is none. */
  lastFromUser(): string | null {
    return this.transcript.lastFromUser();
  }

  /** Throws when something was said since a turn was removed: put back, the conversation would be without that. */
  canPutBack(): void {
    if (this.busy || !this.transcript.hasRemoved())
      throw new Error("The conversation has gone on without it. The one that has it is in History.");
  }

  /** The conversation as it is now, for `goBackTo`. */
  keep() {
    return {
      context: this.opts.context,
      chat: this.transcript.all(),
      surfaces: this.surfaces.broker.keep(),
      checklist: this.checklist.current(),
      subagents: this.status.allSubagents(),
    };
  }

  /** Resets the hub for a fresh or rewound session. */
  reset(context: SessionContext, history: UIMessage[] = []): void {
    this.keepStage();
    settle("switch", this.cards, this.surfaces.broker);
    this.keptStage = null;
    this.agent = null;
    this.opts.context = context;
    this.threadId = randomUUID();
    this.transcript = new Transcript(history);
    this.checklist.goOnWith([]);
    this.openTurns = [];
    this.stopping = null;
    this.steered = [];
    this.openCalls.clear();
    this.doing.clear();
    this.clientQueued.clear();
    this.tellQueued();
    this.setBackgroundTasks([]);
    this.status = new AgentStatus((m) => this.broadcast(m), this.opts.windows);
    this.stopped = false;
    this.setBusy(false);
    this.broadcast(this.hello());
    this.tellAsked();
    this.tellLatest();
  }

  private readonly asides = new Asides();

  /** Handles an inbound client or host message. */
  handle(client: SessionClient<SessionServerMsg>, raw: unknown): void {
    if (!isObject(raw) || typeof raw.type !== "string") {
      client.send({ type: "error", message: "Invalid message" });
      return;
    }
    if (this.surfaces.handleMessage(raw, client)) return;
    const answer = answerMsgOf(raw);
    if (answer) {
      this.cards.answer(answer.id, answer.answer);
      return;
    }
    if (this.handleControl(client, raw)) return;
    const mcp = mcpMsgOf(raw);
    if (mcp) {
      void handleMcp(client, mcp, { agent: () => this.agent, servers: () => this.status.mcpServers ?? [] });
      return;
    }
    const aside = asideMsgOf(raw);
    if (aside) {
      void this.asides.handle(client, aside, this.agent);
      return;
    }
    client.send({ type: "error", message: `Unknown message type '${raw.type}'` });
  }

  private handleControl(client: SessionClient<SessionServerMsg>, msg: Record<string, unknown>): boolean {
    switch (msg.type) {
      case "send":
        this.handleSend(client, msg);
        return true;
      case "queued":
        this.handleQueued(client, msg);
        return true;
      case "bash":
        this.handleBash(client, msg);
        return true;
      case "interrupt":
        this.handleInterrupt();
        return true;
      case "rewind": {
        const files = Array.isArray(msg.files) ? msg.files.filter((f): f is string => typeof f === "string") : [];
        this.handleCut(msg.type, msg.messageId, files);
        return true;
      }
      case "remove-turn":
      case "put-back":
        this.handleCut(msg.type, msg.messageId);
        return true;
      case "read-context":
        if (!this.agent || this.agent.isClosed) client.send({ type: "error", message: AGENT_STOPPED });
        else void this.agent.refreshContext?.();
        return true;
      case "stop-subagent":
        if (typeof msg.id === "string") {
          void this.subagents.handle(client, { type: "stop-subagent", id: msg.id });
        }
        return true;
      case "subagent-note":
        if (typeof msg.id === "string" && typeof msg.text === "string") {
          const pins = Array.isArray(msg.pins) ? msg.pins.filter((p): p is number => typeof p === "number") : undefined;
          void this.subagents.handle(client, {
            type: "subagent-note",
            id: msg.id,
            text: msg.text,
            ...(pins ? { pins } : {}),
          });
        }
        return true;
      case "set-model":
      case "set-effort":
      case "set-mode":
        this.handleSetting(client, msg);
        return true;
      default:
        return false;
    }
  }

  /** Cuts the conversation behind the user. Why it couldn't is said in the chat, where they clicked: a tab doesn't show an error message. */
  private handleCut(
    cut: "rewind" | "remove-turn" | "put-back",
    messageId: unknown,
    files: readonly string[] = [],
  ): void {
    const { onRewind, onRemoveTurn, onPutBack } = this.opts;
    const id = typeof messageId === "string" ? messageId : null;
    const [what, does] = {
      rewind: ["rewind", onRewind] as const,
      "remove-turn": ["remove the turn", onRemoveTurn] as const,
      "put-back": ["put the turn back", onPutBack] as const,
    }[cut];
    if (id === null && cut !== "put-back") return;
    void does?.(id ?? "", files).catch((e) =>
      this.notice(`Couldn't ${what}: ${e instanceof Error ? e.message : String(e)}`),
    );
  }

  /** Claude Code runs in another mode than `before`, or says for the first time which one it is in. */
  onMode(mode: string, before: string | null): void {
    this.settings.runsInMode(mode, before);
  }

  onAnsweredBy(model: string): void {
    this.settings.answeredBy(model);
  }

  /** Tells main the permission mode a restart goes on in; null is the user's own default. */
  keepMode(mode: string | null): void {
    const known = PERMISSION_MODES.find((m) => m === mode);
    if (known || mode === null) this.opts.onHostMsg?.({ type: "mode", mode: known ?? null });
  }

  private handleQueued(client: SessionClient<SessionServerMsg>, msg: Record<string, unknown>): void {
    if (typeof msg.count !== "number" || !Number.isInteger(msg.count) || msg.count < 0) return;
    if (msg.count === 0) this.clientQueued.delete(client);
    else this.clientQueued.set(client, msg.count);
    this.tellQueued();
  }

  private handleSetting(client: SessionClient<SessionServerMsg>, msg: Record<string, unknown>): void {
    let settingsMsg: SettingsMsg | null = null;
    if (msg.type === "set-model" && (msg.model === null || typeof msg.model === "string")) {
      settingsMsg = { type: "set-model", model: msg.model };
    } else if (msg.type === "set-effort" && (msg.effort === null || typeof msg.effort === "string")) {
      settingsMsg = { type: "set-effort", effort: msg.effort };
    } else if (msg.type === "set-mode" && typeof msg.mode === "string") {
      settingsMsg = { type: "set-mode", mode: msg.mode, ...(msg.own === true && { own: true }) };
    }
    if (settingsMsg) void this.settings.change(client, settingsMsg);
  }

  private handleSend(client: SessionClient<SessionServerMsg>, msg: Record<string, unknown>): void {
    const images = checkImages(msg.images);
    if (!images.ok) {
      client.send({ type: "error", message: images.error });
      return;
    }
    const checked = checkMessage(msg.text, images.value.length > 0);
    if (!checked.ok) {
      client.send({ type: "error", message: checked.error });
      return;
    }
    const runId = typeof msg.runId === "string" && RUN_ID.test(msg.runId) ? msg.runId : undefined;
    if (!this.agent) {
      this.held.push(() => {
        // What MoonVane says of a restart, or a brief, comes before what the user goes on with.
        this.sayNext();
        void this.submitSent(checked.value, runId, images.value);
      });
      return;
    }
    if (this.agent.isClosed) {
      client.send({ type: "error", message: AGENT_STOPPED });
      return;
    }
    const now = msg.now === true;
    const taken = this.submitSent(checked.value, runId, images.value, now);
    if (!now) return;
    // Claude Code reads the message at its next step, and what waits for the user holds the step under way open. That
    // ends only once the message is there: Claude would go on without it, told of words it can't see.
    // `answered`: the cards and surfaces whose answers Needs you holds while they can be undone.
    const answered: readonly unknown[] = Array.isArray(msg.answered) ? msg.answered : [];
    void taken.then(() => {
      this.cards.cancelOwn(WROTE_INSTEAD, answered);
      this.surfaces.broker.closeOwn(WROTE_INSTEAD, answered);
    });
  }

  /**
   * Gives Claude a message the user sent, and tells main it went. It goes into a turn that runs, as Claude Code takes it
   * there however it is sent: with a turn of its own, the rest of the running one would stand under it as over. The window
   * holds one back until the turn ends (`now`: Send now), but in a turn's first seconds it hasn't heard of that yet.
   * Resolves once Claude Code has the message.
   */
  private submitSent(text: string, runId: string | undefined, images: ImageInput[], now = false): Promise<void> {
    let taken = Promise.resolve();
    if ((now || this.openTurns.length > 0) && this.busy && this.agent?.steer) {
      const id = randomUUID();
      this.surfaces.broker.checkpoint(id);
      // While only a `! <cmd>` runs, Claude reads it at once.
      if (this.openTurns.length > 0) this.steered.push(id);
      else this.checklist.read(id);
      taken = this.agent.steer(text, images, id);
      this.opts.onHostMsg?.({ type: "work" });
      this.transcript.addSteered(text, images, id);
      this.broadcastSnapshot();
    } else this.submit(text, runId, images);
    this.settings.sent(text);
    const passable = images.length > 0 && this.settings.current().coordinator === true;
    this.opts.onHostMsg?.({ type: "sent", text, ...(passable ? { images } : {}) });
    return taken;
  }

  private handleBash(client: SessionClient<SessionServerMsg>, msg: Record<string, unknown>): void {
    const refuse = (message: string) =>
      client.send({ type: "error", message, ...(typeof msg.command === "string" && { command: msg.command.trim() }) });
    // The command would run in the user's shell, past Claude Code's own permissions.
    if (this.settings.current().readOnly) {
      refuse(READ_ONLY_REASON);
      return;
    }
    const checked = checkMessage(msg.command, false);
    if (!checked.ok) {
      refuse(checked.error);
      return;
    }
    if (!this.agent) {
      // A session's first message can be a command, sent while the folder's trust question still waits.
      this.held.push(() => this.handleBash(client, msg));
      return;
    }
    if (this.agent.isClosed) {
      refuse(AGENT_STOPPED);
      return;
    }
    if (this.openTurns[0] !== undefined && this.openTurns[0] === this.saidTurn) {
      // MoonVane was first, such as after a restart: the window sent it without knowing of that turn.
      this.nextCommand = () => this.handleBash(client, msg);
      return;
    }
    if (this.busy) {
      refuse("Wait for Claude to finish, or stop the turn, before running a command.");
      return;
    }
    void this.runBash(checked.value.trim()).catch((e) => replyError(client, e));
  }

  private handleInterrupt(): void {
    if (this.bashRun) {
      this.bashRun.abort();
      return;
    }
    this.stopTurn();
  }

  /** Claude Code can quit on the user's stop, before it says how the turn ended. */
  private howEnded(turn: string, chunk: StreamChunk) {
    const quit = (chunk as { code?: string }).code === "agent_stopped";
    return quit && turn === this.stopping ? "stopped" : endOf(chunk);
  }

  /** Ends Claude's turn, and no `! <cmd>` that runs beside it. */
  stopTurn(): void {
    this.stopping = this.openTurns[0] ?? null;
    if (this.stopping !== null) this.opts.onHostMsg?.({ type: "interrupted" });
    this.coordinatorCalls.stop();
    this.appCalls.stop();
    settle("interrupt", this.cards, this.surfaces.broker);
    void this.agent?.interrupt().catch(() => undefined);
  }

  /** Ends what runs beside Claude's turns and would have it go on, so not a server. */
  stopBeside(): void {
    for (const { id, description, server } of this.runningTasks()) {
      if (server) continue;
      this.agent?.stopTask?.(id).catch((err: unknown) => {
        this.notice(`Could not stop "${description}": ${err instanceof Error ? err.message : String(err)}`);
      });
    }
  }

  /** Shows a coordinator's proposal as main has it now; one whose turn was stopped meanwhile goes back as cancelled. */
  propose({ ask, card }: ProposedMsg): void {
    if (this.coordinatorCalls.wasStopped(ask))
      this.opts.onHostMsg?.({ type: "card-closed", id: card.id, outcome: { cancelled: STOPPED_WAITING } });
    else this.cards.propose(card);
  }

  private async runBash(command: string): Promise<void> {
    const agent = this.agent;
    if (!agent) throw new Error("no agent");
    const thread = this.threadId;
    const id = randomUUID();
    const ctl = new AbortController();
    this.bashRun = ctl;
    this.surfaces.broker.checkpoint(id);
    this.transcript.addBashCommand(command, id);
    this.broadcastSnapshot();
    this.setBusy(true);
    try {
      const result = await (this.opts.shell ?? runShell)(command, this.opts.context.cwd, ctl.signal);
      if (thread !== this.threadId) return;
      this.transcript.addBashOutput(result);
      this.broadcastSnapshot();
      if (this.agent === agent) agent.append?.(bashContext(result), id);
    } finally {
      if (this.bashRun === ctl) {
        this.bashRun = null;
        // Send now has Claude begin while the command runs.
        if (thread === this.threadId) this.setBusy(this.openTurns.length > 0);
      }
    }
  }

  /** What Claude should know, in the chat as Claude gets it; in the turn that runs, when one does. */
  addContext(agent: Required<Pick<SessionAgent, "append">>, text: string, by?: SaidBy): void {
    const id = randomUUID();
    if (by) this.opts.onSaid?.(id, by);
    agent.append(by ? attributed(text, by) : text, id);
    if (this.openTurns.length > 0) this.transcript.addSteered(text, [], id);
    else this.transcript.addContext(text, id);
    if (by) this.transcript.markSaid(id, by);
    else this.transcript.markGiven(id);
    this.broadcastSnapshot();
  }

  /**
   * Has Claude take a turn on what someone else than the user wrote, once nothing runs. Main hears of no `sent`, so it
   * never counts as the user's.
   */
  say(said: Omit<SayMsg, "type">): void {
    this.unsaid.push(said);
    this.sayNext();
  }

  /** Takes message `id` out of what waits. Claude has it otherwise, and is told `instead` as soon as nothing runs. */
  unsay({ id, instead, stop }: Omit<UnsayMsg, "type">): void {
    const waits = this.unsaid.some((m) => m.id === id);
    if (!waits) {
      // First, or it would end the turn on `instead` where the other one is over already.
      if (stop) this.stopTurn();
      this.say(instead);
      return;
    }
    this.unsaid = this.unsaid.filter((m) => m.id !== id);
    this.opts.onHostMsg?.({ type: "withdrawn", id });
  }

  /** Earlier, Claude Code would take it into the running turn, and the rest of that turn would stand under it. */
  private sayNext(): void {
    if (this.stopped || this.agent?.isClosed) {
      this.runNextCommand();
      const said = this.unsaid.flatMap(({ by }) => (by ? [by] : []));
      // What the user wrote waits for Claude to go on, as their phone says.
      this.unsaid = this.unsaid.filter(({ by }) => !by);
      for (const by of said) this.notice(`Claude didn't get a message from ${writerOf(by)}. ${AGENT_STOPPED}`);
      return;
    }
    if (!this.agent || this.ending || this.busy || this.openTurns.length > 0) return;
    if (this.nextCommand) {
      this.runNextCommand();
      return;
    }
    const next = this.unsaid.shift();
    if (next?.by) this.submit(next.text, undefined, next.images, next);
    else if (next) {
      void this.submitSent(next.text, undefined, []);
      this.tellQueued();
      this.opts.onHostMsg?.({ type: "wrote", id: next.id });
    }
  }

  /** A message of the user's from a phone, which can't hold it until the turn ends as the window does. */
  write({ id, text }: Omit<WriteMsg, "type">): void {
    this.unsaid.push({ id, text });
    this.tellQueued();
    this.sayNext();
  }

  /** Tells main the last turn now and soon after each change, or no more. */
  follow(on: boolean): void {
    this.followed = on;
    this.tellLatest();
  }

  /** Changes gather first: a reply comes in many times a second. */
  private tellLatest(): void {
    if (!this.followed || this.telling !== null) return;
    this.telling = this.clock.setTimeout(() => {
      this.telling = null;
      if (this.followed) this.opts.onHostMsg?.({ type: "latest", turn: this.transcript.latest() });
    }, LATEST_MS);
  }

  private runNextCommand(): void {
    const run = this.nextCommand;
    this.nextCommand = null;
    run?.();
  }

  submit(text: string, runId?: string, images: ImageInput[] = [], said?: Pick<SayMsg, "by" | "id">): void {
    if (!this.agent) throw new Error("no agent");
    const id = randomUUID();
    const by = said?.by;
    if (by) this.opts.onSaid?.(id, by);
    this.surfaces.broker.checkpoint(id);
    this.agent.send(by ? attributed(text, by) : text, runId, images, id, by !== undefined);
    this.transcript.addUser(text, images, id);
    if (by) {
      this.transcript.markSaid(id, by);
      this.saidTurn = id;
    }
    if (this.openTurns.length === 0) {
      this.startTurn(id, this.clock.now());
      this.checklist.read(id);
      this.opts.onHostMsg?.({ type: "work" });
    }
    this.openTurns.push(id);
    if (said) this.opts.onHostMsg?.({ type: "said", ...(said.id === undefined ? {} : { id: said.id }) });
    this.broadcastSnapshot();
    this.setBusy(true);
  }

  /** Tells main when what Claude asks at the end of the chat changed. */
  private tellAsked(): void {
    const asked = this.transcript.question();
    if (asked?.at === this.asked?.at && asked?.question === this.asked?.question) return;
    this.asked = asked;
    this.opts.onHostMsg?.({ type: "asked", asked });
  }

  private broadcastSnapshot(): void {
    this.tellAsked();
    this.tellLatest();
    this.broadcast({
      type: "agui",
      chunk: {
        type: EventType.MESSAGES_SNAPSHOT,
        messages: this.transcript.snapshot(),
        timestamp: this.clock.now(),
      } as StreamChunk,
    });
  }

  /** `inTurn`: the turn it ended is in the chat and carries the error, so only an error without one needs a notice. */
  private handleRunError(chunk: Extract<StreamChunk, { type: "RUN_ERROR" }>, inTurn: boolean): void {
    const code = (chunk as { code?: string }).code;
    // How a stop ended the turn is in the turn's own TurnInfo.
    if (code === "agent_stopped" || code === STOPPED_CODE) return;
    const text = errorText(chunk);
    if (TOKEN_REJECTED.test(text)) {
      const said = this.opts.ownLogin ? LOGIN_REJECTED_NOTICE : TOKEN_REJECTED_NOTICE;
      this.setAuth("failed", said);
      this.notice(said);
    } else if (!inTurn) {
      this.notice(text ? `The turn ended with an error: ${text}` : "The turn ended with an error.");
    }
  }
}
