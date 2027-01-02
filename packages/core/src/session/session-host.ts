// MoonVane's native session host: every session in one process of its own (`serveSessionHost`), or one session alone
// when this file is what runs.

import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  forkSession,
  type Options,
  resolveSettings,
  type SessionMessage,
  type SyncHookJSONOutput,
} from "@anthropic-ai/claude-agent-sdk";
import { extractSurfaceSummary, parseDsl } from "@moonvane/dsl";
import type { UIMessage } from "@tanstack/ai";
import { storedSubagents } from "../agent/stored-subagents.js";
import type { CardBroker } from "../cards/cards.js";
import { askBeforeOpening, askBeforeSending, seeCalls } from "../cards/sends.js";
import { buildSdkEnv, claudePath, loadToken, ownLogin } from "../claude-code/env.js";
import {
  folderSettings,
  repositoryIn,
  trustedAlready,
  trustFingerprint,
  type Whose,
  worktreeFingerprint,
} from "../claude-code/folder-settings.js";
import { skillRules } from "../claude-code/skills.js";
import { sessionCwd } from "../conversation/cwd.js";
import {
  historyMessages,
  lastModel,
  promptText,
  rewindPoint,
  SESSION_ID,
  sessionTitle,
  storedMessages,
  toUIMessages,
} from "../conversation/history.js";
import { keepSaid, keepSaidOfCopy, unattributed } from "../conversation/said.js";
import { storedUsage, type UsageTotals } from "../conversation/stored-usage.js";
import { newestPart } from "../conversation/whole-conversation.js";
import { callsIn, type TakenOut, withoutTurn } from "../conversation/without-turn.js";
import { defineTool, type SessionFeature, type ToolDef, type ToolGroup } from "../feature.js";
import {
  COMPACT_FLAG,
  type ContextMsg,
  EFFORT_LEVELS,
  type EffortLevel,
  type HostMsg,
  isProviderId,
  type Noted,
  PERMISSION_MODES,
  type PermissionMode,
  type PhaseDoneReplyMsg,
  type ProviderId,
  REMOVED_FLAG,
  SAID_FLAG,
  type SignIn,
  type SubagentInfo,
  type TemplateDraftEditedMsg,
  worktreesOf,
} from "../protocol.js";
import { antigravityFolderSettings, antigravityTrustFingerprint } from "../providers/antigravity/folder-settings.js";
import { antigravityHistoryMessages, antigravityHistorySession } from "../providers/antigravity/history.js";
import { createAntigravityProvider } from "../providers/antigravity/provider.js";
import { createClaudeProvider } from "../providers/claude.js";
import type { ProviderLaunchConfig, ProviderSessionAgent, SessionProvider } from "../providers/provider.js";
import { followClaudeCode } from "../runtime/claude-process.js";
import { KeptSessions } from "../runtime/kept-sessions.js";
import {
  type Clock,
  currentSessionContext,
  installStopHandlers,
  realClock,
  runInSessionContext,
  type SessionContext,
} from "../runtime/lifecycle.js";
import { type HostPort, type SessionRunOpts, trackTabPorts } from "../runtime/pool.js";
import { type ControlOpts, ServerControl, serveControl } from "../runtime/server-control.js";
import { refusesOwn, refusesPried, runSessionServer } from "../runtime/session-server.js";
import { createSurfaceFeature, draftBack, type TemplateMaking, takeEdit } from "../surfaces/feature.js";
import {
  appendShownBefore,
  appendStage,
  appendSurfaceRecord,
  readShownSurfaces,
  readStage,
} from "../surfaces/history-store.js";
import { readSurfaceKit, type Told } from "../surfaces/kit.js";
import { answersToolGroup } from "./answers-tool.js";
import { APP_PROMPT, appToolGroup } from "./app-tools.js";
import { runShell } from "./bash.js";
import { CHECKLIST_PROMPT, CHECKLIST_SERVER, checklistToolGroup } from "./checklist.js";
import { keepChecklist, readChecklist } from "./checklist-store.js";
import { coordinatorFeature, STARTED_PROMPT, startedTools } from "./coordinator.js";
import { FINDINGS_PROMPT, findingsToolGroup } from "./findings-tool.js";
import { connectHostPort, rememberedTrustOf } from "./host-port.js";
import { SessionHub } from "./hub.js";
import { modelWindows } from "./model-windows.js";
import { OTHER_APPS_PROMPT, otherAppsToolGroup } from "./other-app-tools.js";
import { isMarkedReadOnly, markReadOnly } from "./read-only-mark.js";
import { nextSession } from "./switch.js";

type ParsedArgs = {
  provider: ProviderId;
  permissionMode: PermissionMode | null;
  model: string | null;
  effort: EffortLevel | null;
  resume: string | null;
  fork: string | null;
  readOnly: boolean;
  coordinator: boolean;
  startedByCoordinator: boolean;
  /** MoonVane started it on a schedule, with nobody there. */
  scheduled: boolean;
  /** The user said of its schedule that its runs load the user's own settings alone: it asks for no trust. */
  userSettings: boolean;
  /** What Claude Code's history calls the session as it begins; null for Claude Code's own words. */
  title: string | null;
  codeDrawings: boolean;
  /** This computer has what sees and uses other apps. */
  otherApps: boolean;
  /** The repository whose worktree MoonVane made the folder as; null for any other folder. */
  worktreeOf: string | null;
  /** What your own pull requests in its repository are remembered under, ending in its name, with a fingerprint for each settings you trusted; null for any other folder. */
  trustFor: string | null;
  /** The fingerprint of the folder's settings you trusted in this session before it was started again; null for none. */
  trustedBefore: string | null;
  /** The review skill MoonVane started it with, whose own rules hold as long as it runs; null for any other session. */
  reviewSkill: string | null;
  /** Tool specs disallowed for this session via `--disallow-tool`. */
  disallowedTools: string[];
  /** The folder of the user's own templates, which every session is told of; null when main names none. */
  ownTemplates: string | null;
  /** The paths of the templates the user keeps from Claude, as this session's two shelves have them. */
  untoldTemplates: string[];
  /** The paths of the templates the user used, the last used first: they get the prompt's room when it is short. */
  usedTemplates: string[];
  /** The most templates the prompt lists, for both shelves together; 0 lists none. */
  templatesMost: number;
  /** The prompt says a surface drawn three times can be saved as a template. */
  offerSaveTemplate: boolean;
  /** The user started it to make a template: main keeps what it draws as the template's draft. */
  makesTemplate: boolean;
  /** The id of the surface that draft holds so far; null with nothing drawn in it, and for any other session. */
  draftSurface: string | null;
};

function takeFlagValue(
  argv: readonly string[],
  idx: number,
  eqVal: string | undefined,
): { value: string; next: number } {
  if (eqVal !== undefined) return { value: eqVal, next: idx };
  return { value: argv[idx + 1] ?? "", next: idx + 1 };
}

/** The flags whose value is taken as it is. */
const TEXT_FLAGS = {
  "--model": "model",
  "--resume": "resume",
  "--fork": "fork",
  "--worktree-of": "worktreeOf",
  "--trust-for": "trustFor",
  "--trusted-before": "trustedBefore",
  "--review-skill": "reviewSkill",
  "--title": "title",
  "--own-templates": "ownTemplates",
  "--draft-surface": "draftSurface",
} as const;
const isTextFlag = (flag: string): flag is keyof typeof TEXT_FLAGS => Object.hasOwn(TEXT_FLAGS, flag);

function applyHostFlag(flag: string, value: string, out: ParsedArgs): void {
  if (flag === "--provider" && isProviderId(value)) {
    out.provider = value;
  } else if (flag === "--permission-mode" && (PERMISSION_MODES as readonly string[]).includes(value)) {
    out.permissionMode = value as PermissionMode;
  } else if (flag === "--effort" && (EFFORT_LEVELS as readonly string[]).includes(value)) {
    out.effort = value as EffortLevel;
  } else if (isTextFlag(flag) && value) {
    out[TEXT_FLAGS[flag]] = value;
  } else if (flag === "--disallow-tool" && value) {
    out.disallowedTools.push(value);
  } else {
    applyTemplateFlag(flag, value, out);
  }
}

function applyTemplateFlag(flag: string, value: string, out: ParsedArgs): void {
  if (flag === "--untold-template" && value) out.untoldTemplates.push(value);
  else if (flag === "--used-template" && value) out.usedTemplates.push(value);
  else if (flag === "--templates-most" && /^\d+$/.test(value)) out.templatesMost = Number(value);
}

/**
 * Whether `flag` is there, looked for anywhere, so a flag before it that lost its value can't take it and hand out write
 * tools; in any form, since `--read-only=…` ignored would do the same.
 */
const hasFlag = (argv: readonly string[], flag: string) => argv.some((arg) => arg.split("=")[0] === flag);

const VALUE_FLAGS = new Set([
  "--provider",
  "--permission-mode",
  "--effort",
  "--disallow-tool",
  "--untold-template",
  "--used-template",
  "--templates-most",
  ...Object.keys(TEXT_FLAGS),
]);

function parseHostArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = {
    provider: "claude",
    permissionMode: null,
    model: null,
    effort: null,
    resume: null,
    fork: null,
    readOnly: hasFlag(argv, "--read-only"),
    coordinator: hasFlag(argv, "--coordinator"),
    startedByCoordinator: hasFlag(argv, "--started-by-coordinator"),
    scheduled: hasFlag(argv, "--scheduled"),
    codeDrawings: hasFlag(argv, "--code-drawings"),
    otherApps: hasFlag(argv, "--other-apps"),
    worktreeOf: null,
    trustFor: null,
    trustedBefore: null,
    reviewSkill: null,
    userSettings: hasFlag(argv, "--user-settings"),
    title: null,
    disallowedTools: [],
    ownTemplates: null,
    untoldTemplates: [],
    usedTemplates: [],
    // What Settings has at first, for a host main gave no number.
    templatesMost: 20,
    offerSaveTemplate: hasFlag(argv, "--offer-save-template"),
    makesTemplate: hasFlag(argv, "--makes-template"),
    draftSurface: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i] ?? "";
    const eq = raw.indexOf("=");
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    if (!VALUE_FLAGS.has(flag)) continue;
    const taken = takeFlagValue(argv, i, eq >= 0 ? raw.slice(eq + 1) : undefined);
    i = taken.next;
    applyHostFlag(flag, taken.value, out);
  }
  return out;
}

/** How long PreCompact may wait for the user to choose Hand off or Compact, matching ASK_SECONDS. */
const COMPACT_PAUSE_SECONDS = 7 * 24 * 60 * 60;

function createCompactHold(ask: (signal: AbortSignal) => Promise<boolean | null>, stopTurn: () => void) {
  let inPlan = false;
  let asking: AbortController | null = null;
  const close = (reason?: string) => {
    asking?.abort(reason);
    asking = null;
  };
  return {
    plan: () => {
      inPlan = true;
    },
    reset: (reason?: string) => {
      close(reason);
    },
    before: async (trigger: "manual" | "auto", hookSignal?: AbortSignal): Promise<SyncHookJSONOutput> => {
      if (trigger !== "auto" || !inPlan || hookSignal?.aborted) return {};
      close();
      const ac = new AbortController();
      asking = ac;
      const onHookAbort = () => ac.abort("Turn stopped");
      hookSignal?.addEventListener("abort", onHookAbort, { once: true });
      try {
        const choice = await ask(ac.signal);
        if (ac.signal.aborted || choice === true) return {};
        if (choice === null) {
          return {
            decision: "block",
            continue: false,
            stopReason: "Turn stopped before compact",
            reason: "The turn was interrupted while paused before compacting.",
          };
        }
        // Claude Code doesn't stop on a PreCompact hook's `continue: false`: it blocks the compact and works on.
        stopTurn();
        return {
          decision: "block",
          continue: false,
          stopReason: "Handing off to a fresh session",
          reason: "The user chose to hand off to a fresh session instead of compacting.",
        };
      } finally {
        hookSignal?.removeEventListener("abort", onHookAbort);
        if (asking === ac) asking = null;
      }
    },
    after: (trigger: "manual" | "auto") =>
      close(trigger === "manual" ? "Compacted manually" : "Claude Code compacted by itself"),
  };
}

type PhaseDoneResult = { isError?: true; content: { type: "text"; text: string }[] };

const PHASE_DONE_OK: PhaseDoneResult = { content: [{ type: "text", text: "Phase completion noted by MoonVane." }] };
/** Safety cap so a missing reply from main can never wedge Claude's phase_done tool forever. */
const PHASE_DONE_TIMEOUT_MS = 15_000;

/** Formats main's refusal of an early `phase_done` call, naming the checkboxes still open in the plan file. */
function phaseDoneRefusal(reply: Extract<PhaseDoneReplyMsg, { ok: false }>): PhaseDoneResult {
  const label = reply.name ? `Phase ${reply.phase} (${reply.name})` : `Phase ${reply.phase}`;
  const items = reply.open.map((step) => `- ${step}`).join("\n");
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `${label} isn't done yet — these checkboxes in ${reply.file} are still open:\n${items}\nFinish and tick them in ${reply.file} before calling phase_done.`,
      },
    ],
  };
}

/** Coordinates `phase_done` with main when the session runs a plan, so open checkboxes are refused before advancing. */
function createPhaseDoneCheck(post: (msg: HostMsg) => void, clock: Clock = realClock) {
  let inPlan = false;
  let nextAsk = 1;
  const pending = new Map<number, { resolve: (reply: PhaseDoneReplyMsg) => void; timer: unknown }>();
  const settle = (ask: number, reply: PhaseDoneReplyMsg) => {
    const entry = pending.get(ask);
    if (!entry) return;
    clock.clearTimeout(entry.timer);
    pending.delete(ask);
    entry.resolve(reply);
  };
  return {
    plan: () => {
      inPlan = true;
    },
    answer: (reply: PhaseDoneReplyMsg) => settle(reply.ask, reply),
    reset: () => {
      for (const ask of [...pending.keys()]) settle(ask, { type: "phase-done-reply", ask, ok: true });
    },
    check: async (): Promise<PhaseDoneResult> => {
      if (!inPlan) {
        post({ type: "phase-done" });
        return PHASE_DONE_OK;
      }
      const ask = nextAsk++;
      const reply = await new Promise<PhaseDoneReplyMsg>((resolve) => {
        const expire = () => settle(ask, { type: "phase-done-reply", ask, ok: true });
        const timer = clock.setTimeout(expire, PHASE_DONE_TIMEOUT_MS);
        pending.set(ask, { resolve, timer });
        try {
          post({ type: "phase-done", ask });
        } catch {
          settle(ask, { type: "phase-done-reply", ask, ok: true });
        }
      });
      return reply.ok ? PHASE_DONE_OK : phaseDoneRefusal(reply);
    },
  };
}

/** When Claude calls work_done. Its result asks nothing of Claude, so it never commits or pushes for the mark's sake. */
const WORK_DONE_PROMPT = `## When the work is finished
MoonVane marks a session done once you say its work is finished. Call \`work_done\` when everything the user asked for in this session is done and checked, and nothing is left to do, to ask or to wait for. Call it once, as the last thing in the turn, before your closing words. Don't call it after only answering a question or making a plan, for one phase of a plan with more to go (that is \`phase_done\`), or while something is unfinished or failing. It doesn't ask you to commit or push: do that only when the user wants it. Don't mention the call to the user.`;

/** Claude-Code-only lifecycle hooks (ask-rules refresh, send/open-app guards, compaction pause). */
function buildClaudeHooks(
  compact: ReturnType<typeof createCompactHold>,
  cards: CardBroker,
  readAskRules: () => Promise<void>,
  asksToSend: boolean,
  scheduled: boolean,
): Options["hooks"] {
  const sending = asksToSend ? askBeforeSending(cards) : null;
  return {
    UserPromptSubmit: [
      {
        hooks: [
          async () => {
            await readAskRules();
            return {};
          },
        ],
      },
    ],
    ...sending,
    PreToolUse: [...(sending?.PreToolUse ?? seeCalls(cards)), ...askBeforeOpening(cards, scheduled)],
    PreCompact: [
      {
        timeout: COMPACT_PAUSE_SECONDS,
        hooks: [
          async (input, _toolUseId, { signal }) => {
            const trigger = (input as { trigger?: "manual" | "auto" }).trigger ?? "auto";
            return compact.before(trigger, signal);
          },
        ],
      },
    ],
    PostCompact: [
      {
        hooks: [
          async (input) => {
            const trigger = (input as { trigger?: "manual" | "auto" }).trigger ?? "auto";
            compact.after(trigger);
            return {};
          },
        ],
      },
    ],
  };
}

function sessionProviderFor(
  args: ParsedArgs,
  signIn: SessionBootstrap["signIn"],
  compact: ReturnType<typeof createCompactHold>,
  cards: CardBroker,
  readAskRules: () => Promise<void>,
): SessionProvider {
  if (args.provider === "antigravity") {
    return createAntigravityProvider({
      asksToSend: args.startedByCoordinator || args.scheduled,
      scheduled: args.scheduled,
    });
  }
  const hooks = args.coordinator
    ? undefined
    : buildClaudeHooks(compact, cards, readAskRules, args.startedByCoordinator || args.scheduled, args.scheduled);
  return createClaudeProvider({
    claudePath: claudePath(),
    env: buildSdkEnv(process.env, signIn),
    ...(hooks ? { hooks } : {}),
  });
}

function buildCombinedFeature(
  surfaceFeature: SessionFeature,
  onPhaseDone: () => Promise<PhaseDoneResult>,
  onWorkDone: () => void,
  checklist: ToolGroup,
  app: ToolGroup,
  /** Null where nothing can use other apps. */
  otherApps: ToolGroup | null,
  findings: ToolGroup,
  answers: ToolGroup,
  /** Null for a session no coordinator started: it has nobody to report to, and no notes. */
  started: readonly ToolDef[] | null,
): SessionFeature {
  const phaseGroup: ToolGroup = {
    name: "kladler-phase",
    version: "0.1.0",
    tools: [
      defineTool(
        "phase_done",
        "Signal MoonVane that the current plan phase is finished so MoonVane can run its phase checks.",
        {},
        async () => onPhaseDone(),
      ),
      defineTool(
        "work_done",
        "Tell MoonVane that everything the user asked for in this session is finished, so it can mark the session done.",
        {},
        async () => {
          onWorkDone();
          return { content: [{ type: "text", text: "Noted by MoonVane. Nothing more is needed for it." }] };
        },
      ),
      ...(started ?? []),
    ],
    // Behind tool search, saying that the work is finished takes a turn more, and each sends the whole conversation.
    alwaysLoad: true,
  };

  return {
    prompt: [
      surfaceFeature.prompt,
      CHECKLIST_PROMPT,
      APP_PROMPT,
      ...(otherApps ? [OTHER_APPS_PROMPT] : []),
      FINDINGS_PROMPT,
      WORK_DONE_PROMPT,
      ...(started ? [STARTED_PROMPT] : []),
    ].join("\n\n"),
    toolGroups: [
      ...surfaceFeature.toolGroups,
      phaseGroup,
      checklist,
      app,
      ...(otherApps ? [otherApps] : []),
      findings,
      answers,
    ],
    ...(surfaceFeature.beforeTurn ? { beforeTurn: surfaceFeature.beforeTurn } : {}),
  };
}

/**
 * What a session that makes a template gives the surface feature of all its agents, what main's word that the draft
 * is gone does, what puts the user's own source on the draft once the session `begins` with its stage back, and what
 * hands the draft on `again` as it is. Nothing for any other session, nor for a coordinator or
 * a read-only one, which show no surfaces.
 */
function templateMaking(
  args: ParsedArgs,
  readOnly: boolean,
  broker: SessionHub["surfaces"]["broker"],
  post: (msg: HostMsg) => void,
): {
  options: { making?: TemplateMaking };
  gone: () => void;
  again: () => void;
  edited: (msg: TemplateDraftEditedMsg) => void;
  begins: () => void;
} {
  const nothing = () => undefined;
  if (!args.makesTemplate || readOnly || args.coordinator)
    return { options: {}, gone: nothing, again: nothing, edited: nothing, begins: nothing };
  /** The user's last change that this has, and one that came before the stage was back. */
  let edit: string | undefined;
  let waits: TemplateDraftEditedMsg | null = null;
  let begun = false;
  const making: TemplateMaking = {
    surface: args.draftSurface,
    gone: false,
    earlier: [],
    drew: (surface, dsl) => post({ type: "template-draft", surface, dsl, ...(edit !== undefined && { edit }) }),
    examples: (shown, others) => post({ type: "template-examples", shown, others }),
  };
  const gone = () => {
    making.gone = true;
  };
  const edited = (msg: TemplateDraftEditedMsg) => {
    if (!begun) {
      waits = msg;
      return;
    }
    edit = msg.edit;
    takeEdit(broker, making, msg.dsl);
  };
  const begins = () => {
    begun = true;
    if (waits) edited(waits);
  };
  return { options: { making }, gone, again: () => draftBack(broker, making), edited, begins };
}

/**
 * Reads the kit of `cwd`, a folder the user trusts, and the user's own templates in `own`, which need no trust: they are
 * their files. The chat says what Claude won't see of them. Gives what the surface tools take of it.
 */
function useKit(
  hub: SessionHub,
  cwd: string | null,
  own: string | null,
  told: Told,
): { extraPrompt?: string; ownTemplates?: { dir: string; untold: readonly string[] } } {
  const kit = readSurfaceKit(cwd, own, told);
  for (const problem of kit.problems) hub.notice(`Claude won't see a surface file of this folder. ${problem}`);
  for (const problem of kit.ownProblems) hub.notice(`Claude won't see a template of your own. ${problem}`);
  hub.surfaces.broker.useMacros(kit.macros);
  return {
    ...(kit.prompt ? { extraPrompt: kit.prompt } : {}),
    ...(own !== null && kit.listsOwn ? { ownTemplates: { dir: own, untold: told.untold } } : {}),
  };
}

/** Lets the review skill `name` do what it allows itself. Without trust Claude Code loads none of the folder's skills. */
function allowSkill(hub: SessionHub, name: string | null, cwd: string, trusted: boolean): void {
  if (name === null) return;
  try {
    hub.cards.allowSkill(skillRules(name, trusted ? cwd : null));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`What /${name} allows itself can't be read, so Claude asks for it: ${why}`);
  }
}

/** Answers the open trust card once the user had the same settings trusted from another session's card. */
function trustedMeanwhile(
  hub: SessionHub,
  cwd: string,
  whose: Whose,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  setAutoTrusting: (on: boolean) => void,
) {
  const card = hub.cards.cards().find((c) => c.kind === "trust");
  const fp = hub.provider === "antigravity" ? antigravityTrustFingerprint(cwd) : trustFingerprint(cwd);
  const said = card && trustedAlready(cwd, whose, remembered, planTrusted, fp);
  if (!said) return;
  setAutoTrusting(true);
  try {
    hub.cards.answer(card.id, { trusted: true });
  } finally {
    setAutoTrusting(false);
  }
  hub.notice(said);
}

async function askFolderTrust(
  hub: SessionHub,
  cwd: string,
  whose: Whose,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  onTrust: (said: Omit<Extract<HostMsg, { type: "trust" }>, "type">) => void,
): Promise<boolean> {
  const settings = hub.provider === "antigravity" ? antigravityFolderSettings(cwd) : folderSettings(cwd);
  if (settings.files.length === 0) return false;
  const fp = hub.provider === "antigravity" ? antigravityTrustFingerprint(cwd) : trustFingerprint(cwd);
  const said = trustedAlready(cwd, whose, remembered, planTrusted, fp);
  if (said) {
    hub.notice(said);
    return true;
  }
  const { at, as, named } = rememberedAs(cwd, whose, fp);
  return hub.cards.askTrust(
    cwd,
    settings,
    // The next worktree you remember replaces what is kept there, and this session's own answer stands.
    () => onTrust({ cwd: at, fingerprint: as, remember: true, own: { cwd, fingerprint: fp } }),
    () => onTrust({ cwd, fingerprint: fp, remember: false }),
    named,
  );
}

/** What Remember on the card holds for, the fingerprint kept there, and what the card calls it. */
function rememberedAs(cwd: string, { worktreeOf, trustFor }: Whose, fp: string) {
  if (trustFor !== null) return { at: trustFor, as: fp, named: { repository: repositoryIn(trustFor) } };
  if (worktreeOf === null) return { at: cwd, as: fp, named: {} };
  return {
    at: worktreesOf(worktreeOf),
    as: worktreeFingerprint(cwd, worktreeOf),
    named: { worktreeOf: basename(worktreeOf) },
  };
}

/** Runs one MoonVane session over `opts.host`, reporting completion via `opts.onExit`. */
export function runSession(opts: SessionRunOpts): Promise<void> {
  const errOut = opts.stderr ?? ((s: string) => process.stderr.write(s));
  const parentCtx = currentSessionContext();
  const sessionCtx: SessionContext = { stderr: errOut, onError: parentCtx?.onError, outer: parentCtx };
  return runInSessionContext(sessionCtx, () => runSessionInner(opts, errOut));
}

/** What a coordinator starts on: it answers in a few lines from what main tells it. */
const COORDINATOR_MODEL = "sonnet";
const COORDINATOR_EFFORT = "low";

type SessionBootstrap = {
  args: ParsedArgs;
  signIn: SignIn;
  cwd: string;
  remembered: Map<string, string>;
  planTrusted: Map<string, string>;
  readOnly: boolean;
};

function loadBootstrap(opts: SessionRunOpts, errOut: (s: string) => void): SessionBootstrap | null {
  const args = parseHostArgs(opts.argv);
  // Claude Code goes on with a session's own model, which the session menu may have changed, but not with its effort.
  if (args.coordinator && args.provider === "claude" && !args.resume && !args.fork) args.model ??= COORDINATOR_MODEL;
  if (args.coordinator && args.provider === "claude") args.effort ??= COORDINATOR_EFFORT;
  try {
    const forkCwd =
      args.fork === null
        ? opts.cwd
        : args.provider === "antigravity"
          ? (antigravityHistorySession(args.fork)?.cwd ?? opts.cwd)
          : sessionCwd(args.fork);
    return {
      args,
      signIn: opts.signIn ?? (args.provider === "antigravity" ? { token: "" } : { token: loadToken() }),
      cwd: forkCwd,
      remembered: rememberedTrustOf(opts.trustedEnv),
      planTrusted: rememberedTrustOf(opts.planTrustedEnv),
      readOnly: args.readOnly || [args.resume, args.fork].some((id) => id !== null && isMarkedReadOnly(id)),
    };
  } catch (err) {
    errOut(`moonvane: ${err instanceof Error ? err.message : String(err)}\n`);
    opts.onExit(1);
    return null;
  }
}

/** Fills the hub with the conversation the session goes on with; returns the subagents it ran. */
async function hydrateHistory(hub: SessionHub, cwd: string, args: ParsedArgs): Promise<SubagentInfo[]> {
  const fromId = args.fork ?? args.resume;
  if (!fromId) return [];
  hub.surfaces.broker.rehydrate(readShownSurfaces(fromId));
  if (args.provider === "antigravity") {
    const history = antigravityHistoryMessages(fromId) ?? [];
    if (history.length > 0) {
      hub.reset({ cwd, sessionId: args.resume, forkOf: args.fork, ...(args.resume ? { resumed: true } : {}) }, history);
    }
    return [];
  }
  let unread: unknown = null;
  const stored = await storedMessages(fromId).catch((err) => {
    unread = err;
    // Claude goes on with the newest part all the same, so you see at least that.
    return storedMessages(fromId, newestPart).catch(() => []);
  });
  const history = await historyMessages(fromId, async () => stored).catch(() => []);
  const saysUnread = () => {
    if (unread === null) return;
    const why = unread instanceof Error ? unread.message : String(unread);
    hub.notice(`The session's earlier messages can't be shown: ${why}`);
  };
  if (history.length === 0) {
    saysUnread();
    return [];
  }
  hub.goesOnWith(lastModel(stored));
  hub.reset({ cwd, sessionId: args.resume, forkOf: args.fork, ...(args.resume ? { resumed: true } : {}) }, history);
  saysUnread();
  try {
    const subagents = await storedSubagents(fromId);
    for (const s of subagents) hub.setSubagent(s);
    return subagents;
  } catch (err) {
    hub.notice(`The session's earlier subagents can't be shown: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/** Has main hear only what comes on top of what session `id` cost before; a copy a rewind makes starts at zero by itself. */
async function countOn(hub: SessionHub, id: string | null, countFrom: (totals: UsageTotals) => void): Promise<void> {
  if (id === null || hub.provider === "antigravity") return;
  try {
    const before = await storedUsage(id);
    if (before) countFrom(before);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`What this session cost before can't be read, so it may count twice: ${why}`);
  }
}

/** The conversation Claude Code starts on, and with which settings. */
type AgentStart = Pick<
  ProviderLaunchConfig,
  "forkOf" | "resume" | "title" | "permissionMode" | "model" | "effort" | "subagents"
>;

/**
 * Copies `stored` up to `cut` into a session of its own, saved at once, so a restart before the next message goes on
 * there too. The copy's messages get new ids: `idOf` has each one's by its old id, for the next rewind to find.
 */
async function forkAt(from: string, cut: string, stored: SessionMessage[], cwd: string) {
  const title = await sessionTitle(from, cwd);
  const { sessionId } = await forkSession(from, { upToMessageId: cut, ...(title ? { title } : {}) });
  const copied = await storedMessages(sessionId);
  const idOf = new Map(stored.slice(0, copied.length).map((m, i) => [m.uuid, copied[i]?.uuid ?? m.uuid]));
  return { sessionId, idOf };
}

/** What a message says when the user wrote it. */
function yourWords(m: UIMessage): string[] {
  const text = promptText(m);
  return m.role === "user" && m.metadata?.[SAID_FLAG] === undefined && unattributed(text) === text ? [text] : [];
}

/**
 * The session a rewind to just before a message goes on in (null: a fresh one, before the first message), and the
 * chat up to there.
 */
async function rewound(hub: SessionHub, messageId: string, files: readonly string[], cwd: string, trusted: boolean) {
  // A fork has no id of its own until its first turn: until then its conversation is the one it copies.
  const from = hub.context.sessionId ?? hub.context.forkOf;
  if (!from) throw new Error("Claude Code hasn't saved this conversation yet.");
  const stored = await storedMessages(from);
  const { message, before, fromEnd } = hub.rewindTarget(messageId);
  const text = promptText(message);
  const next = nextSession(
    { kind: "rewind", sessionId: from, messageId, fromEnd, text, before, files },
    {
      here: cwd,
      current: from,
      lockedId: null,
      runningTrusted: trusted,
      trustOf: () => undefined,
      rewindAt: rewindPoint(stored, { messageId, fromEnd, text }),
    },
  );
  const fork = next.resumeAt ? await forkAt(from, next.resumeAt, stored, cwd) : null;
  // A mode picked while Claude Code starts must reach it before it ends, or the next one starts in the old mode.
  await hub.settingsSettled();
  // Again, after the waits: a message sent meanwhile stops the rewind rather than get lost in it.
  hub.rewindTarget(messageId);
  const idOf = fork?.idOf ?? new Map<string, string>();
  // The chat holds only the newest part of a long conversation, so what is left is read from the stored one too.
  const kept = stored.slice(0, stored.findIndex((m) => m.uuid === next.resumeAt) + 1);
  return {
    left: [...new Set([...toUIMessages(kept, Number.POSITIVE_INFINITY), ...next.history].flatMap(yourWords))],
    sessionId: fork?.sessionId ?? null,
    idOf,
    history: next.history
      .filter((m) => !m.metadata?.[REMOVED_FLAG])
      // A compact stands before the turn it came in, so a rewind to that turn leaves it behind.
      .filter((m) => !m.metadata?.[COMPACT_FLAG] || kept.some((k) => k.uuid === m.id))
      .map((m) => ({ ...m, id: idOf.get(m.id) ?? m.id })),
    notice: next.notice,
  };
}

/** The session from before a turn was removed, and before the one removed ahead of that. */
type Removed = ReturnType<SessionHub["keep"]> & { from: string; earlier: Removed | null };

/** The surfaces that `calls` of Claude's opened. */
const openedBy = (calls: TakenOut["calls"]): string[] =>
  calls.flatMap(({ name, input }) => {
    const dsl = (input as { dsl?: unknown } | null)?.dsl;
    if (name !== "mcp__kladler_ui__surface_open" || typeof dsl !== "string") return [];
    return parseDsl(dsl).nodes.map((node) => extractSurfaceSummary(node).id);
  });

/** The subagents `all` but those that `calls` started, and those they did. Its Claude Code ends, and with it any that still runs. */
function subagentsWithout(all: readonly SubagentInfo[], calls: ReadonlySet<string>): SubagentInfo[] {
  const gone = new Set<string>();
  return all.flatMap((s) => {
    if (calls.has(s.toolUseId ?? "") || gone.has(s.parentId ?? "")) {
      gone.add(s.id);
      return [];
    }
    return [s.status === "running" ? { ...s, status: "stopped", endedAt: Date.now() } : s];
  });
}

/** What Claude noted, but for what it noted under the messages in `turn` or with the calls in `late`. */
function notedWithout(noted: readonly Noted[], turn: ReadonlySet<string>, late: TakenOut["calls"]): Noted[] {
  const inputs = (tool: string) =>
    late.filter((c) => c.name === `mcp__${CHECKLIST_SERVER}__${tool}`).map((c) => c.input);
  const choices = inputs("note_choice");
  const texts = (items: unknown) => (Array.isArray(items) ? items.map((i: { text?: unknown }) => i.text) : []);
  const lists = inputs("checklist").map((input) => texts((input as { items?: unknown }).items));
  return noted
    .filter((n) => !turn.has(n.message))
    .map(({ items, ...n }) => ({
      ...n,
      ...(items && !lists.some((list) => isDeepStrictEqual(list, texts(items))) && { items }),
      choices: n.choices.filter((c) => !choices.some((input) => isDeepStrictEqual(input, c))),
    }));
}

/** The conversation without the turn that message `messageId` began, on a copy, and what to go back to. */
async function withoutTheTurn(
  hub: SessionHub,
  messageId: string,
  cwd: string,
  stopping: () => boolean,
): Promise<{ before: Omit<Removed, "earlier">; next: GoesOn }> {
  const from = hub.context.sessionId ?? hub.context.forkOf;
  if (!from) throw new Error("Claude Code hasn't saved this conversation yet.");
  const { turn, next: after, without } = hub.turnToRemove(messageId);
  const newest = hub.lastFromUser();
  const stored = await storedMessages(from);
  const { sessionId, idOf, out } = await withoutTurn(
    from,
    { id: messageId, next: after },
    stored,
    await sessionTitle(from, cwd),
    async () => {
      await hub.settingsSettled();
      hub.turnToRemove(messageId);
      // The copy would be without it.
      if (hub.lastFromUser() !== newest) throw new Error("Claude was told something meanwhile. Try again.");
      if (stopping()) throw new Error("The session stops.");
    },
  );
  const before = { ...hub.keep(), from };
  const idNow = (id: string) => idOf.get(id) ?? id;
  const isLeft = stored.map((m) => idOf.has(m.uuid));
  const chatOf = (left: boolean) =>
    toUIMessages(
      stored.filter((_, i) => isLeft[i] === left),
      Number.POSITIVE_INFINITY,
    );
  const history = without(out.late).map((m) => ({ ...m, id: idNow(m.id) }));
  const subagents = subagentsWithout(before.subagents, new Set(out.calls.map((c) => c.id)));
  const stays = new Set(subagents.map((s) => s.id));
  // One that a later turn opened again is as that turn has it.
  const again = new Set(openedBy(callsIn(stored.filter((_, i) => isLeft[i] && isLeft.lastIndexOf(false, i) !== -1))));
  const opened = [
    ...openedBy(out.calls),
    ...before.surfaces.open.flatMap(({ id, asker }) =>
      asker.kind === "subagent" && !stays.has(asker.id ?? "") ? [id] : [],
    ),
  ];
  return {
    before,
    next: {
      sessionId,
      idOf,
      history,
      checklist: notedWithout(
        before.checklist,
        new Set(turn.map((m) => m.id)),
        out.late.flatMap((l) => l.calls),
      ).map((n) => ({ ...n, message: idNow(n.message) })),
      subagents,
      openSurfaces: () =>
        hub.surfaces.broker.goOnWith(before.surfaces, (id) => idOf.get(id), {
          message: messageId,
          opened: new Set(opened.filter((id) => !again.has(id))),
        }),
      left: {
        left: [...new Set([...chatOf(true), ...history].flatMap(yourWords))],
        removed: { spans: out.spans, said: [...chatOf(false), ...turn].flatMap(yourWords) },
      },
    },
  };
}

/** The conversation as it was with the turn: the session itself, or a copy where it had none of its own yet. */
async function withTheTurn(hub: SessionHub, before: Removed, cwd: string): Promise<GoesOn> {
  const stored = before.context.sessionId ? [] : await storedMessages(before.from);
  const last = stored.at(-1);
  const copy = last && (await forkAt(before.from, last.uuid, stored, cwd));
  await hub.settingsSettled();
  hub.canPutBack();
  const idNow = (id: string) => copy?.idOf.get(id) ?? id;
  return {
    sessionId: copy?.sessionId ?? before.from,
    ...(copy && { idOf: copy.idOf }),
    history: before.chat.map((m) => ({ ...m, id: idNow(m.id) })),
    checklist: before.checklist.map((n) => ({ ...n, message: idNow(n.message) })),
    subagents: subagentsWithout(before.subagents, new Set()),
    openSurfaces: () => hub.surfaces.broker.goOnWith(before.surfaces, idNow),
  };
}

function createSessionAgent(
  provider: SessionProvider,
  hub: SessionHub,
  boot: SessionBootstrap,
  start: AgentStart,
  trusted: boolean,
  feature: SessionFeature,
  onAgentExit: (err?: Error) => void,
): { agent: ProviderSessionAgent; retire: () => void } {
  let retired = false;
  /** A rewound-away agent still reports its own end, which isn't the session's. */
  const whileCurrent =
    <A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => {
      if (!retired) fn(...args);
    };
  const keepId = (sessionId: string) => {
    try {
      // Before main hears the id, so nothing can resume it unmarked.
      if (boot.readOnly && (boot.args.provider !== "antigravity" || SESSION_ID.test(sessionId))) {
        markReadOnly(sessionId);
      }
    } catch (err) {
      agent.close();
      onAgentExit(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    hub.setSessionId(sessionId);
  };
  const agent = provider.createAgent(
    {
      cwd: boot.cwd,
      ...start,
      trusted,
      readOnly: boot.readOnly,
      coordinator: boot.args.coordinator,
      cards: hub.cards,
      threadId: hub.threadId,
      ...(boot.args.disallowedTools.length > 0 && { disallowedTools: boot.args.disallowedTools }),
      feature,
    },
    {
      onReady: whileCurrent((sessionId) => {
        hub.setAuth("subscription");
        if (sessionId) keepId(sessionId);
      }),
      onChunk: whileCurrent((chunk) => hub.onAgentChunk(chunk)),
      onAnswered: whileCurrent(() => hub.onAnswered()),
      onFailed: whileCurrent((error, tries) => hub.onFailed(error, tries)),
      onCompact: whileCurrent((compact) => hub.onCompact(compact)),
      onSessionId: whileCurrent(keepId),
      onMode: whileCurrent((mode, before) => hub.onMode(mode, before)),
      onAnsweredBy: whileCurrent((model) => hub.onAnsweredBy(model)),
      onAuthFailed: whileCurrent((err) => {
        hub.setAuth("failed", err.message);
        hub.notice(`Claude Code could not sign in: ${err.message}`);
      }),
      onBusy: whileCurrent((busy) => hub.setBusy(busy)),
      onExit: whileCurrent(onAgentExit),
      onUsage: whileCurrent((update) => hub.setUsage(update)),
      onCommands: whileCurrent((commands) => hub.setCommands(commands)),
      onMcpServers: whileCurrent((servers) => hub.setMcpServers(servers)),
      onSubagent: whileCurrent((subagent) => hub.setSubagent(subagent)),
      onSubagentCall: whileCurrent((toolUseId, taskId) => hub.recordSubagentCall(toolUseId, taskId)),
      onBackgroundTasks: whileCurrent((tasks) => hub.setBackgroundTasks(tasks)),
    },
  );
  return {
    agent,
    retire: () => {
      retired = true;
      agent.close();
    },
  };
}

/** Has a running agent work in `folders` too, and in no others; the chat says why when it won't. */
function workIn(hub: SessionHub, agent: ProviderSessionAgent, folders: readonly string[]): void {
  if (!agent.setFolders) return;
  agent.setFolders(folders).catch((err: unknown) => {
    if (agent.isClosed) return;
    hub.notice(`Claude Code didn't take the session's other folders: ${err instanceof Error ? err.message : err}`);
  });
}

/** What the user can do to the conversation behind them. */
type Cuts = {
  rewind: (messageId: string, files: readonly string[]) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  putBack: () => Promise<void>;
};

/** The conversation a session goes on with in place of its own, and what of the session goes along. */
type GoesOn = {
  sessionId: string | null;
  history: UIMessage[];
  checklist: readonly Noted[];
  /** Opens its surfaces, once those of the conversation before are closed. */
  openSurfaces: () => void;
  /** The new ids of the messages a copy has, by their old ones; absent when it is no copy. */
  idOf?: ReadonlyMap<string, string>;
  subagents?: SubagentInfo[];
  /** What main hears of a coordinator's. */
  left?: Omit<Extract<HostMsg, { type: "rewound" }>, "type">;
  notice?: string | undefined;
};

type Launcher = {
  provider: SessionProvider;
  hub: SessionHub;
  folders: () => readonly string[];
  boot: SessionBootstrap;
  trusted: boolean;
  feature: () => SessionFeature;
  compact: ReturnType<typeof createCompactHold>;
  phaseDone: ReturnType<typeof createPhaseDoneCheck>;
  host: HostPort;
  stopping: () => boolean;
  /** The agent the session now runs, and what cuts its conversation. */
  onCurrent: (agent: ProviderSessionAgent, cuts: Cuts) => void;
  /** Main hears only what comes on top of what the session cost before. */
  countOn: (sessionId: string) => Promise<void>;
  /** Its Claude Code runs; one that couldn't start never gets here. */
  onStarted: () => void;
  /** The surfaces are as they were at an earlier point of the conversation, after it was cut there. */
  onSurfacesBack: () => void;
};

/** Keeps what the surfaces before a rewind showed in the log of the session it goes on in, for after a restart. */
function keepShown(hub: SessionHub, sessionId: string | null): void {
  const shown = hub.surfaces.broker.shown();
  if (!sessionId || shown.length === 0) return;
  try {
    appendShownBefore(sessionId, shown);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`After a restart, revised surfaces won't show their earlier versions: ${why}`);
  }
}

/** Keeps who said the copied messages of a rewound session, for after a restart. */
function keepSaidBefore(hub: SessionHub, idOf: ReadonlyMap<string, string>): void {
  try {
    keepSaidOfCopy(idOf);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`After a restart, the messages that aren't yours will show as yours: ${why}`);
  }
}

/** Goes on with the checklist of the session `from`, which this one resumes or copies. */
function reopenChecklist(hub: SessionHub, from: string): void {
  if (hub.provider === "antigravity" && !SESSION_ID.test(from)) return;
  try {
    hub.reopenChecklist(readChecklist(from));
  } catch (err) {
    hub.notice(`The session's checklist can't be shown: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The checklist as it was before a message, for the conversation `next` that a rewind to it goes on with. */
function checklistBefore(hub: SessionHub, messageId: string, next: Awaited<ReturnType<typeof rewound>>): Noted[] {
  // Without a saved conversation it starts over, also where a compact left messages of the list out of the chat.
  if (!next.sessionId) return [];
  const before = hub.checklist.before(hub.rewindTarget(messageId).cut);
  return before.map((n) => ({ ...n, message: next.idOf.get(n.message) ?? n.message }));
}

/**
 * The mode a rewound session starts in: the one Claude Code says it is in, as `ran`. One it left by itself is picked
 * again, as only a process that was started in it, or told of it, can go back to it.
 */
function modeAfter(
  { mode, runsIn }: ReturnType<SessionHub["sessionSettings"]>,
  ran: string | null | undefined,
): string | null {
  return mode !== null && runsIn !== undefined ? mode : (ran ?? mode);
}

/** Starts the session's Claude Code, and another in its place each time its conversation is cut. */
function launcher(l: Launcher): (start: AgentStart) => Promise<void> {
  const { hub, boot, trusted } = l;
  let cutting = false;
  /** The conversation with the turn that was removed last, for as long as that can be put back. */
  let removed: Removed | null = null;

  const rewind = async (messageId: string, files: readonly string[]): Promise<GoesOn> => {
    const next = await rewound(hub, messageId, files, boot.cwd, trusted);
    removed = null;
    return {
      ...next,
      checklist: checklistBefore(hub, messageId, next),
      openSurfaces: () => hub.surfaces.broker.rewindTo(messageId, next.idOf),
      left: { left: next.left },
    };
  };

  const remove = async (messageId: string): Promise<GoesOn> => {
    const { before, next } = await withoutTheTurn(hub, messageId, boot.cwd, l.stopping);
    const { chat } = before;
    removed = { ...before, earlier: chat.some((m) => m.metadata?.[REMOVED_FLAG]) ? removed : null };
    return next;
  };

  const putBack = async (): Promise<GoesOn> => {
    hub.canPutBack();
    if (!removed) throw new Error("There is no removed turn.");
    const next = await withTheTurn(hub, removed, boot.cwd);
    removed = removed.earlier;
    return next;
  };

  /** What the session's next Claude Code starts with, read while the one before runs. */
  const settingsNow = (
    { agent }: ReturnType<typeof createSessionAgent>,
    started: AgentStart,
    sessionId: string | null,
  ) => {
    const settings = hub.sessionSettings();
    const inEffect = modeAfter(settings, agent.mode ?? started.permissionMode);
    return {
      permissionMode: PERMISSION_MODES.find((m) => m === inEffect) ?? null,
      // A saved conversation goes on with its own model, which the one shown may only be close to: without its `[1m]`.
      model: sessionId ? hub.pickedModel() : settings.model,
      effort: settings.effort,
    };
  };

  /** Shows the conversation `next` in place of the one before, with what goes along. */
  const show = ({ sessionId, history, subagents = [], openSurfaces, checklist, idOf, notice }: GoesOn) => {
    hub.reset({ cwd: boot.cwd, sessionId, forkOf: null }, history);
    for (const s of subagents) hub.setSubagent(s);
    openSurfaces();
    l.onSurfacesBack();
    hub.reopenChecklist(checklist);
    if (idOf) {
      keepShown(hub, sessionId);
      keepSaidBefore(hub, idOf);
    }
    hub.setProjectSettings(trusted);
    if (notice) hub.notice(notice);
  };

  /** Has the session go on with `next`, and gives what to start on it. */
  const goOn = (running: ReturnType<typeof createSessionAgent>, started: AgentStart, next: GoesOn): AgentStart => {
    const { sessionId, subagents, left } = next;
    if (sessionId && boot.readOnly) markReadOnly(sessionId);
    const settings = settingsNow(running, started, sessionId);
    running.retire();
    l.compact.reset("Session rewound");
    l.phaseDone.reset();
    show(next);
    l.host.postMessage({ type: "session", id: sessionId });
    if (next.idOf) l.host.postMessage({ type: "copied", ids: [...next.idOf] });
    if (boot.args.coordinator && left) l.host.postMessage({ type: "rewound", ...left });
    return {
      ...settings,
      forkOf: null,
      resume: sessionId ? { id: sessionId, fork: false } : null,
      ...(subagents && { subagents }),
    };
  };

  const launch = async (start: AgentStart): Promise<void> => {
    const running = createSessionAgent(l.provider, hub, boot, start, trusted, l.feature(), (err) => {
      if (!l.stopping()) hub.onAgentExit(err);
    });
    const cut = async (to: () => Promise<GoesOn>) => {
      // A second click while the first one reads the saved session.
      if (cutting) return;
      cutting = true;
      let next: AgentStart | null = null;
      try {
        const goesOn = await to();
        if (l.stopping()) return;
        next = goOn(running, start, goesOn);
        // A copy starts at zero by itself.
        if (goesOn.sessionId && !goesOn.idOf) await l.countOn(goesOn.sessionId);
      } finally {
        cutting = false;
      }
      if (l.stopping()) return;
      // From here on another cut may come, and ends the Claude Code this one starts.
      await launch(next);
    };
    l.onCurrent(running.agent, {
      rewind: (messageId, files) => cut(() => rewind(messageId, files)),
      remove: (messageId) => cut(() => remove(messageId)),
      putBack: () => cut(putBack),
    });
    try {
      const started = running.agent.start();
      if (l.folders().length > 0) workIn(hub, running.agent, l.folders());
      // Not before: the hub asks it for its models, which an agent that isn't started refuses.
      hub.attachAgent(running.agent);
      await started;
      if (!running.agent.isClosed) l.onStarted();
      l.host.postMessage({ type: "up", ok: !running.agent.isClosed });
    } catch (err) {
      l.host.postMessage({ type: "up", ok: false });
      hub.setAuth("failed", err instanceof Error ? err.message : String(err));
      hub.notice(`Claude Code did not start: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  return launch;
}

async function runSessionInner(opts: SessionRunOpts, errOut: (s: string) => void): Promise<void> {
  const boot = loadBootstrap(opts, errOut);
  if (!boot) return;
  const { args, cwd, remembered, planTrusted, readOnly } = boot;
  // Main said it of the folder it named: a copy of a past session can run in another.
  const whose = cwd === opts.cwd ? args : { ...args, worktreeOf: null, trustFor: null, trustedBefore: null };

  let stopping = false;
  let agent: ProviderSessionAgent | null = null;
  let cuts: Cuts | null = null;
  let checklistKept = true;
  let resolveDone!: () => void;
  const donePromise = new Promise<void>((r) => {
    resolveDone = r;
  });

  let askRules: readonly string[] | null = args.provider === "antigravity" ? [] : null;
  // Read again with each turn, as Claude Code takes a change of its settings while it runs.
  const readAskRules = async () => {
    try {
      askRules = (await resolveSettings({ cwd })).effective.permissions?.ask ?? [];
    } catch {
      // Unknown counts as asked for, and Claude Code itself says what is wrong with its settings.
      askRules = null;
    }
  };
  const cutting = (): Cuts => {
    if (!cuts) throw new Error("Claude Code has not started yet.");
    return cuts;
  };
  const hub = new SessionHub({
    provider: args.provider,
    context: { cwd, sessionId: args.resume, forkOf: args.fork, ...(args.resume ? { resumed: true } : {}) },
    settings: {
      mode: args.permissionMode,
      model: args.model,
      effort: args.effort,
      readOnly,
      coordinator: args.coordinator,
    },
    onHostMsg: (msg) => opts.host.postMessage(msg),
    mainClock: opts.mainClock,
    shell: (command, folder, signal) =>
      runShell(command, folder, signal, (pid) => opts.host.postMessage({ type: "started", pid, claude: false })),
    ownLogin: "noProfiles" in boot.signIn,
    windows: modelWindows((err) =>
      errOut(`The context meter's window isn't kept: ${err instanceof Error ? err.message : String(err)}\n`),
    ),
    askRules: () => askRules,
    onRewind: async (messageId, files) => cutting().rewind(messageId, files),
    onRemoveTurn: async (messageId) => cutting().remove(messageId),
    onPutBack: async () => cutting().putBack(),
    onSurfaceRecord: (sessionId, record) => {
      try {
        appendSurfaceRecord(sessionId, record);
      } catch {
        // Non-fatal: surface persistence must never interrupt an active session.
      }
    },
    onSaid: (messageId, by) => {
      try {
        keepSaid(messageId, by);
      } catch (err) {
        hub.notice(
          `After a restart, the next message will show as yours: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    onChecklist: (sessionId, noted) => {
      if (args.provider === "antigravity" && !SESSION_ID.test(sessionId)) return;
      try {
        keepChecklist(sessionId, noted);
        checklistKept = true;
      } catch (err) {
        // It changes many times in a turn, and each would say the same.
        if (!checklistKept) return;
        checklistKept = false;
        hub.notice(`A resumed session won't have this checklist: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    onStage: (sessionId, stage) => {
      try {
        appendStage(sessionId, stage);
      } catch (err) {
        hub.notice(`A resumed session won't have these surfaces: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  const compact = createCompactHold(
    (signal) => hub.cards.askCompact(signal),
    () => hub.stopTurn(),
  );
  const phaseDone = createPhaseDoneCheck((msg) => opts.host.postMessage(msg), opts.mainClock);
  const unfollow = followClaudeCode(claudePath(), (pid) =>
    opts.host.postMessage({ type: "started", pid, claude: true }),
  );
  const stop = async (_reason: string, exitCode = 0) => {
    if (stopping) return;
    stopping = true;
    unfollow();
    compact.reset("Session stopped");
    phaseDone.reset();
    hub.sayNoMore();
    if (agent) {
      await agent.interrupt().catch(() => undefined);
      agent.close();
      agent = null;
    }
    hub.onAgentExit(undefined, true);
    opts.onExit(exitCode);
    resolveDone();
  };

  opts.onStopReady?.(stop);
  opts.signal?.addEventListener("abort", () => void stop("aborted", 0), { once: true });

  const out = opts.stdout ?? ((s: string) => process.stdout.write(s));
  // Main may send it before there is a Claude Code to tell, or after one couldn't start: the next one is told.
  const untold: ContextMsg[] = [];
  // Handed to a Claude Code that is still starting; null once it runs.
  let unsure: string[] | null = [];
  const told = (id: string) => opts.host.postMessage({ type: "told", id });
  const tell = (to: ProviderSessionAgent, { id, text, by }: ContextMsg) => {
    const append = to.append;
    if (append) hub.addContext({ append: append.bind(to) }, text, by);
    if (unsure) unsure.push(id);
    else told(id);
  };
  hub.surfaces.broker.codeAllowed = args.codeDrawings;
  const template = templateMaking(args, readOnly, hub.surfaces.broker, (msg) => opts.host.postMessage(msg));
  let autoTrusting = false;
  /** Those beside its own that main last said it works in: it says so first, once this process is ready. */
  let folders: readonly string[] = [];
  const countFrom = connectHostPort(hub, opts.host, {
    codeDrawings: (on) => {
      hub.surfaces.broker.codeAllowed = on;
    },
    templateDraftGone: template.gone,
    templateDraftEdited: template.edited,
    always: (msg) => hub.cards.allow(msg),
    folders: (now) => {
      folders = now;
      if (agent && !agent.isClosed) workIn(hub, agent, folders);
    },
    plan: () => {
      compact.plan();
      phaseDone.plan();
    },
    phaseDoneReply: (reply) => phaseDone.answer(reply),
    context: (msg) => {
      if (agent && !agent.isClosed) tell(agent, msg);
      else untold.push(msg);
    },
    trusted: (msg) => {
      for (const [folder, fp] of Object.entries(msg.folders)) remembered.set(folder, fp);
      if (msg.planFolders) {
        for (const [folder, fp] of Object.entries(msg.planFolders)) planTrusted.set(folder, fp);
      }
      trustedMeanwhile(hub, cwd, whose, remembered, planTrusted, (on) => {
        autoTrusting = on;
      });
    },
  });
  out(`MoonVane session host ready in ${cwd}\n`);

  const subagents = await hydrateHistory(hub, cwd, args);
  const from = args.fork ?? args.resume;
  await countOn(hub, from, countFrom);

  // These load none of the folder's settings, so there is nothing to trust, remembered or not.
  const trusted =
    !readOnly &&
    !args.coordinator &&
    !args.userSettings &&
    (await askFolderTrust(hub, cwd, whose, remembered, planTrusted, (said) => {
      if (autoTrusting) return;
      if (said.remember) remembered.set(said.cwd, said.fingerprint);
      opts.host.postMessage({ type: "trust", ...said });
    }));

  if (stopping) return donePromise;
  hub.setProjectSettings(trusted);
  allowSkill(hub, args.reviewSkill, cwd, trusted);

  // A coordinator and a read-only session show no surfaces.
  const shows = !(readOnly || args.coordinator);
  const lists = {
    untold: args.untoldTemplates,
    used: args.usedTemplates,
    most: args.templatesMost,
    offer: shows && args.offerSaveTemplate,
  };
  const surfaceOptions = {
    ...useKit(hub, trusted ? cwd : null, shows ? args.ownTemplates : null, lists),
    askerFor: (toolUseId: string | undefined) => hub.askerFor(toolUseId),
    ...template.options,
  };
  // One for each agent: an MCP server serves one connection.
  const featureFor = (): SessionFeature =>
    args.coordinator
      ? coordinatorFeature(hub.coordinatorCalls, hub.cards, cwd)
      : buildCombinedFeature(
          createSurfaceFeature(hub.surfaces.broker, surfaceOptions),
          () => phaseDone.check(),
          () => opts.host.postMessage({ type: "work-done" }),
          checklistToolGroup(hub.checklist, (toolUseId) => hub.askerFor(toolUseId)),
          appToolGroup(hub.appCalls),
          args.otherApps ? otherAppsToolGroup(hub.appCalls) : null,
          findingsToolGroup(hub.appCalls),
          answersToolGroup(hub.appCalls),
          args.startedByCoordinator
            ? startedTools(
                hub.coordinatorCalls,
                (report) => opts.host.postMessage({ type: "report", ...report }),
                (toolUseId) => hub.askerFor(toolUseId),
              )
            : null,
        );

  const provider = sessionProviderFor(args, boot.signIn, compact, hub.cards, readAskRules);

  const launch = launcher({
    provider,
    hub,
    boot,
    folders: () => folders,
    trusted,
    feature: featureFor,
    compact,
    phaseDone,
    host: opts.host,
    stopping: () => stopping,
    countOn: (id) => countOn(hub, id, countFrom),
    // A rewind takes the draft of a session that makes a template back with the conversation.
    onSurfacesBack: template.again,
    onCurrent: (running, itsCuts) => {
      agent = running;
      unsure = [];
      for (const msg of untold.splice(0)) tell(running, msg);
      cuts = itsCuts;
    },
    onStarted: () => {
      for (const id of unsure ?? []) told(id);
      unsure = null;
    },
  });

  // Just before there is a Claude Code to take an answer: earlier, one would be lost, and later, a message that waited
  // for Claude Code would be sent with an empty stage to rewind to.
  if (from) hub.reopenStage(readStage(from));
  template.begins();
  if (from) reopenChecklist(hub, from);

  await launch({
    forkOf: args.fork,
    title: args.title,
    resume: args.resume ? { id: args.resume, fork: false } : null,
    permissionMode: args.permissionMode,
    model: args.model,
    effort: args.effort,
    subagents,
  });

  return donePromise;
}

/** Makes this process MoonVane's session host: it runs every session that MoonVane asks for over `socket`. */
export function serveSessionHost(socket: string, pageOrigin: string): void {
  runSessionServer({ socket, pageOrigin, runSession });
}

export type OnServer = {
  /** The sockets that are open already: MoonVane comes to one, and the server's own command asks at the other. */
  line: number;
  command: number;
  /** Where the host keeps what it needs. */
  folder: string;
  pageOrigin: string;
} & Omit<ControlOpts, "kept" | "titleOf">;

/** Makes this process the session host of a server, which stays. */
export function serveOnServer({ line, command, folder, pageOrigin, ...asked }: OnServer): void {
  refusesPried();
  refusesOwn(command);
  const sessions = new KeptSessions(join(folder, "sessions.json"));
  runSessionServer({
    socket: { fd: line },
    pageOrigin,
    runSession,
    stays: {
      sessions,
      signIn: ownLogin(join(folder, "no-login")),
      control: (running) => {
        const titleOf = (conversation: string, cwd: string, provider?: ProviderId) =>
          provider === "antigravity"
            ? Promise.resolve(antigravityHistorySession(conversation)?.title ?? null)
            : sessionTitle(conversation, cwd);
        const control = new ServerControl(running, { kept: sessions, ...asked, titleOf });
        serveControl(
          { fd: command },
          (ask) => control.answer(ask),
          (err) => {
            process.stderr.write(`moonvane: the server's command can't reach it: ${err.message}\n`);
            process.exit(1);
          },
        );
        return control;
      },
    },
  });
}

/** Standalone single-session entrypoint. */
function runStandalone(): void {
  const proc = process as NodeJS.Process & { parentPort?: HostPort };
  const parentPort = proc.parentPort;
  const pageOrigin = proc.env.MOONVANE_PAGE_ORIGIN;
  if (!parentPort || !pageOrigin) {
    process.stderr.write("moonvane: the session host runs only inside MoonVane.\n");
    process.exit(1);
    return;
  }
  const trustedEnv = proc.env.MOONVANE_TRUSTED;
  delete proc.env.MOONVANE_TRUSTED;
  const tracked = trackTabPorts(parentPort);
  let stopFn: ((reason: string, exitCode?: number) => void) | null = null;
  installStopHandlers(process, (reason) => {
    stopFn?.(reason, 0);
    setTimeout(() => process.exit(0), 200).unref();
  });
  void runSession({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    pageOrigin,
    liveKey: "",
    trustedEnv,
    host: tracked.host,
    installProcessHandlers: false,
    onStopReady: (fn) => {
      stopFn = fn;
    },
    onExit: (code) => {
      tracked.closeTabs();
      process.exit(code);
    },
  });
}

const isEntrypoint =
  typeof process !== "undefined" &&
  typeof process.argv[1] === "string" &&
  /(?:^|[/\\])session-host\.[cm]?[jt]s$/.test(process.argv[1]);

if (isEntrypoint) runStandalone();
