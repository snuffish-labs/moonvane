import { randomUUID } from "node:crypto";
import type {
  AlwaysMsg,
  ApprovalAnswer,
  ApprovalCard,
  Card,
  CardAnswer,
  CardOutcome,
  CompactCard,
  FolderSettings,
  Kind,
  ProposalCard,
  Question,
  QuestionCard,
  TrustCard,
} from "../protocol.js";
import { OPEN_OTHER_APP_TOOL } from "../protocol.js";
import { stepsInWords } from "./app-steps.js";
import { changeOf } from "./card-change.js";
import { type Asked, byPattern, isItself, kindsOf, type SuggestedRule, widerOf } from "./kinds.js";
import { openingOf, otherAppLine, usesOf } from "./other-app.js";
import { ruleKinds } from "./patterns.js";
import { callSends } from "./sends.js";

/** Normalized category of a tool call, shared across providers. */
export type ToolKind = "shell" | "edit" | "write" | "read" | "subagent" | "question" | "plan_exit" | "mcp" | "other";

const TOOL_KINDS: Partial<Record<string, ToolKind>> = {
  Bash: "shell",
  PowerShell: "shell",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Write: "write",
  Read: "read",
  Grep: "read",
  Glob: "read",
  Agent: "subagent",
  Task: "subagent",
  AskUserQuestion: "question",
  ExitPlanMode: "plan_exit",
};

/** Maps a canonical MoonVane tool name to its `ToolKind`. */
export function toolKindOf(tool: string): ToolKind {
  return TOOL_KINDS[tool] ?? (tool.startsWith("mcp__") ? "mcp" : "other");
}

/** A provider-neutral permission request handled by `CardBroker.decide`. */
export type PermissionAsk = {
  toolCallId: string;
  /** Canonical tool name (e.g. `Bash`, `Edit`, `AskUserQuestion`, or an MCP tool name). */
  tool: string;
  kind?: ToolKind | undefined;
  input: Record<string, unknown>;
  /** True only when served by MoonVane's own session MCP server (eligible for auto-allow). */
  fromMoonVaneMcp?: boolean | undefined;
  agentId?: string | undefined;
  /** Provider-suggested allow rules; undefined when the provider gave none (e.g. a user hook). */
  suggestedRules?: readonly SuggestedRule[] | undefined;
  blockedPath?: string | undefined;
  decisionReason?: string | undefined;
  matchedAskRule?: boolean | undefined;
  suppressAlways?: boolean | undefined;
  defaultToNo?: boolean | undefined;
  signal: AbortSignal;
};

/** A provider-neutral decision returned by `CardBroker.decide`. */
export type PermissionDecision =
  { allow: true; updatedInput: Record<string, unknown> } | { allow: false; message: string };

/** Characters in one answer or note on a card (vc's `CAPS.value` is the same number). */
export const MAX_ANSWER = 2000;

/** Why MoonVane's own hook asks. Claude Code passes it on to `canUseTool`, unless a rule of the user's asks too. */
export const SENDS_REASON = "It sends something to a remote.";
/** And of a call that opens another app on the computer. */
export const OPENS_REASON = "It opens another app on the computer.";

/** More calls than Claude starts at once. */
const MOST_SEEN = 500;

type Pending = {
  card: Card;
  /** An approval's: what Always on it covers, unless the answer names a wider kind. */
  kinds?: Kind[] | undefined;
  /** The answer as the session took it, or null when it is malformed; the card then stays open. */
  settle: (answer: unknown) => CardAnswer | null;
  cancel: (reason: string) => void;
};

export type CardEvents = {
  onCard: (card: Card) => void;
  onClosed: (id: string, outcome: CardOutcome) => void;
  /** The user pressed Always for these. */
  onAlways: (kinds: Kind[]) => void;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Black-box text for an approval card, never cut: Allow approves the whole input, so the card shows all
 * of it (its `.card-code` block scrolls). A cut would let a long command hide its end from the user.
 */
export function approvalDetail(input: Record<string, unknown>): string {
  const pick = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  const notebook = pick("notebook_path");
  if (notebook !== undefined) {
    const cell = `${pick("edit_mode") ?? "replace"} cell ${pick("cell_id") ?? ""}`.trim();
    return [notebook, cell, pick("new_source") ?? ""].filter((l) => l !== "").join("\n");
  }
  return pick("command") ?? pick("file_path") ?? pick("url") ?? pick("pattern") ?? JSON.stringify(input);
}

const isOwnReason = (reason: string | undefined) => reason === SENDS_REASON || reason === OPENS_REASON;

/** What a tool call says of itself before it runs, which `canUseTool` isn't told: where it runs, and in which mode. */
type Seen = { cwd: string; mode: string | undefined };

/** What an approval card is about, beside the call. */
type About = {
  agent?: string;
  detail?: string;
  /** What Always on it would cover; absent when it can't hold. */
  kinds?: Kind[] | undefined;
  /** The patterns Always could cover instead. */
  wider?: Kind[] | undefined;
  /** Whether what the user allowed for good covers it. */
  covered?: boolean | undefined;
};

/** What a card says a call would do, in full. */
function detailOf(tool: string, input: Record<string, unknown>): string {
  const app = otherAppLine(tool, input);
  if (tool === OPEN_OTHER_APP_TOOL && app !== null) return app;
  const does = stepsInWords(tool, input) ?? approvalDetail(input);
  return app === null ? does : `${app}\n${does}`;
}

/** Claude's plain-language description of a shell command, when it adds something beside the command itself. */
function descriptionOf(tool: string, input: Record<string, unknown>, detail: string): string | undefined {
  if (tool !== "Bash" && tool !== "PowerShell") return undefined;
  const raw = typeof input.description === "string" ? input.description.trim() : "";
  return raw !== "" && raw !== detail.trim() ? raw : undefined;
}

/**
 * Approval, question and trust cards. Each card has a random id; only an answer for a
 * pending id counts, and the first answer wins.
 */
export class CardBroker {
  private pending = new Map<string, Pending>();
  /** What was let through before Claude Code asked (`askFirst`), by tool call, and whether an Always did that. */
  private allowed = new Map<string, { input: string; always: boolean }>();
  /** The kinds of call the user pressed Always for, by key. */
  private always = new Map<string, Kind>();
  /** What the review skill this session was started with allows itself. */
  private skill: readonly Kind[] = [];
  /** How long and where an Always holds. */
  private holds: Pick<ApprovalCard, "untilQuit" | "inFolder"> = {};
  private seen = new Map<string, Seen>();

  constructor(
    private events: CardEvents,
    /** The session's own tools (a feature's MCP tools): allowed without a card, but only from an in-process server. */
    private autoAllowed: ReadonlySet<string>,
    /** Where the session works: a file is read there for what an edit would change. */
    private cwd: string,
    /** The rules in Claude Code's settings that make it ask, such as `Bash(git push *)`; null while they aren't known. */
    private askRules: () => readonly string[] | null,
    private newId: () => string = randomUUID,
  ) {}

  cards(): Card[] {
    return [...this.pending.values()].map((p) => p.card);
  }

  has(id: string): boolean {
    return this.pending.has(id);
  }

  private open(
    card: Card,
    settle: Pending["settle"],
    cancel: Pending["cancel"],
    signal?: AbortSignal,
    kinds?: Kind[],
  ): void {
    const abortReason = () =>
      typeof signal?.reason === "string" && signal.reason.length > 0 ? signal.reason : "The request was interrupted.";
    // Aborted before the card opened: the abort event will not fire again, so answer now and show nothing.
    if (signal?.aborted) {
      cancel(abortReason());
      return;
    }
    this.pending.set(card.id, { card, settle, cancel, kinds });
    signal?.addEventListener("abort", () => this.cancel(card.id, abortReason()), { once: true });
    this.events.onCard(card);
  }

  private cancel(id: string, reason: string): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.cancel(reason);
    this.events.onClosed(id, { cancelled: reason });
  }

  /** Answer from a browser tab. Unknown or already-answered ids return false and change nothing. */
  answer(id: string, answer: unknown): boolean {
    const p = this.pending.get(id);
    const took = p?.settle(answer);
    if (!took) return false;
    this.pending.delete(id);
    if (p?.kinds && "decision" in took && took.decision === "always") {
      // Cards that wait already stay: what they are about can have changed since, and the user may be denying one.
      const picked = p.card.kind === "approval" && p.card.wider?.filter((kind) => kind.key === took.wider);
      const kinds = picked && picked.length > 0 ? picked : p.kinds;
      for (const kind of kinds) this.always.set(kind.key, kind);
      // Before the card closes: quitting waits for the card, then for the write this starts in main.
      this.events.onAlways(kinds);
    }
    this.events.onClosed(id, { answer: took });
    return true;
  }

  /**
   * A tab's answer: the error to send back when the card is still open because the answer did not
   * settle it (incomplete), or null. An id that is not a string, unknown or already closed is ignored.
   */
  answerFromTab(id: unknown, answer: unknown): string | null {
    if (typeof id !== "string") return null;
    const known = this.has(id);
    return !this.answer(id, answer) && known && this.has(id) ? "That answer is incomplete." : null;
  }

  /** Denies the approvals and questions one subagent asked (by its task id), once it was stopped. */
  cancelAgent(agent: string, reason: string): void {
    for (const p of this.cards()) if ("agent" in p && p.agent === agent) this.cancel(p.id, reason);
  }

  /**
   * Denies the conversation's own approvals and closes its questions, but those in `answered`. A subagent's doesn't wait
   * for what the user tells Claude.
   */
  cancelOwn(reason: string, answered: readonly unknown[]): void {
    for (const c of this.cards())
      if ((c.kind === "question" || c.kind === "approval") && c.agent === undefined && !answered.includes(c.id))
        this.cancel(c.id, reason);
  }

  /** Denies every approval and question, declines trust. Returns how many cards were open. */
  cancelAll(reason: string): number {
    const ids = [...this.pending.keys()];
    for (const id of ids) this.cancel(id, reason);
    return ids.length;
  }

  decide = (ask: PermissionAsk): Promise<PermissionDecision> => {
    const { tool, input, signal } = ask;
    const kind = ask.kind ?? toolKindOf(tool);
    if (this.autoAllowed.has(tool) && ask.fromMoonVaneMcp) {
      return Promise.resolve({ allow: true, updatedInput: input });
    }
    const agent = ask.agentId ? { agent: ask.agentId } : {};
    const allowed = this.allowed.get(ask.toolCallId);
    if (allowed !== undefined) {
      this.allowed.delete(ask.toolCallId);
      // Another reason than MoonVane's own is an "ask" rule of the user's, which an Always doesn't answer.
      const stands = !allowed.always || (isOwnReason(ask.decisionReason) && !ask.matchedAskRule);
      if (stands && allowed.input === JSON.stringify(input)) {
        return Promise.resolve({ allow: true, updatedInput: input });
      }
      // A hook of the user's changed it since: they see what would run, again with nothing to remember.
      return this.askApproval(tool, input, signal, { ...agent, ...wholeOf(tool, input) });
    }
    if (kind === "question") return this.askQuestion(input, signal, agent);
    if (kind === "plan_exit") return this.askApproval(tool, input, signal, agent);
    return this.askUnlessAllowed(tool, input, signal, { ...agent, ...this.about(ask) });
  };

  /** What Always covers on the card of a call that asks, and whether an earlier one answers it. */
  private about(ask: PermissionAsk): About {
    const { tool, input } = ask;
    const seen = this.seen.get(ask.toolCallId);
    this.seen.delete(ask.toolCallId);
    const plans = seen?.mode === "plan";
    // An "ask" rule of the user's comes with neither, but so does a long command line, and anything in plan mode.
    const unsaid = !plans && ask.suggestedRules === undefined && ask.decisionReason === undefined;
    const rules = this.askRules();
    if (ask.matchedAskRule) return {};
    // Unknown rules count as one: the card then only offers no Always.
    if (unsaid && (rules === null || rules.some((rule) => rulesOn(rule, tool)))) return {};
    // A provider can ask about a longer command line without a word when a part of it reaches outside the folder.
    const byPath = ask.suppressAlways !== true && ask.defaultToNo !== true;
    const path = ask.blockedPath ?? (unsaid ? null : undefined);
    const asked: Asked = {
      ...{ tool, input, cwd: seen?.cwd ?? this.cwd, folder: this.cwd, suggestedRules: ask.suggestedRules },
      odd: ask.blockedPath !== undefined || ask.suppressAlways === true,
      // Without suggestions it can come from a hook of the user's, which asks about more than an earlier Always knew.
      alone: (!plans && ask.suggestedRules === undefined) || ask.defaultToNo === true,
      ...(byPath && path !== undefined && { path }),
    };
    const about = this.alwaysOn(asked);
    // Whoever plans hasn't asked for a change yet.
    return { ...about, covered: (about.covered || this.bySkill(asked)) && !plans };
  }

  /** Whether the review skill allows itself what a call runs. What sends something still asks. */
  private bySkill(asked: Asked): boolean {
    if (this.skill.length === 0 || callSends(asked.tool, asked.input)) return false;
    return byPattern([...this.always.values(), ...this.skill], asked);
  }

  /**
   * The rules in the `allowed-tools` of the review skill this session was started with. Claude Code itself drops them
   * after the first turn, and a review goes on for as many turns as its subagents report back in.
   */
  allowSkill(rules: readonly string[]): void {
    this.skill = rules.flatMap(ruleKinds);
  }

  /** Keeps where a call runs until the provider asks for it. */
  note(toolUseId: string, seen: Seen): void {
    this.seen.set(toolUseId, seen);
    // Most calls never ask. The oldest are long over.
    const [oldest] = this.seen.keys();
    if (this.seen.size > MOST_SEEN && oldest !== undefined) this.seen.delete(oldest);
  }

  /**
   * Asks before a tool call that sends something (decision 0090), whatever the permission mode: null once the user allows
   * it or an Always of theirs covers it, else why not. `decide` then lets this one call through. With `everyTime` no
   * Always counts, and the card offers none.
   */
  async askFirst(
    toolUseId: string,
    tool: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    { cwd = this.cwd, everyTime = false, ...agent }: { agent?: string; cwd?: string; everyTime?: boolean },
  ): Promise<string | null> {
    const { covered: always = false, ...offers } = everyTime
      ? {}
      : this.alwaysOn({ tool, input, cwd, folder: this.cwd });
    const about = { ...agent, ...wholeOf(tool, input), ...offers, covered: always };
    const result = await this.askUnlessAllowed(tool, input, signal, about);
    if (!result.allow) return result.message;
    this.allowed.set(toolUseId, { input: JSON.stringify(input), always });
    return null;
  }

  /** What the user allowed for good, in place of what counted before: they can have taken one back. */
  allow({ kinds, untilQuit, inFolder }: Omit<AlwaysMsg, "type">): void {
    this.holds = { ...(untilQuit && { untilQuit }), ...(inFolder && { inFolder }) };
    this.always = new Map(kinds.map((kind) => [kind.key, kind]));
  }

  /** What Always can cover on the card of a call, and whether what is allowed already does. */
  private alwaysOn(asked: Asked): { kinds: Kind[]; wider: Kind[]; covered: boolean } {
    const kinds = kindsOf(asked);
    // None when git doesn't say in time what it would do, and then nothing is offered.
    const known = kinds.length > 0;
    const covered =
      known && (kinds.every((kind) => this.always.has(kind.key)) || byPattern(this.always.values(), asked));
    // Claude Code's own rule can say the same, as `Bash(npm run build:*)` does.
    const said = new Set(kinds.map((kind) => kind.text.replace(/^Bash\((.*)\)$/s, "$1").replace(/:\*$/, " *")));
    return { kinds, wider: known ? widerOf(asked).filter((kind) => !said.has(kind.text)) : [], covered };
  }

  private askUnlessAllowed(
    tool: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    about: About,
  ): Promise<PermissionDecision> {
    if (about.covered) return Promise.resolve({ allow: true, updatedInput: input });
    return this.askApproval(tool, input, signal, about);
  }

  /** An approval card the app asks itself (no rule to remember): true when the user allows it. */
  async confirm(tool: string, detail: string): Promise<boolean> {
    const r = await this.askApproval(tool, { url: detail }, new AbortController().signal);
    return r.allow;
  }

  private askApproval(
    tool: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    { kinds: found, wider = [], covered: _covered, ...more }: About = {},
  ): Promise<PermissionDecision> {
    const kinds = found && found.length > 0 ? found : undefined;
    const change = changeOf(tool, input, this.cwd);
    const app = openingOf(tool, input);
    const uses = usesOf(tool, input);
    const detail = detailOf(tool, input);
    const description = descriptionOf(tool, input, detail);
    const card: ApprovalCard = {
      id: this.newId(),
      kind: "approval",
      tool,
      detail,
      ...(description && { description }),
      ...(change && { change }),
      ...(app && { app }),
      ...(uses && { uses }),
      rule: kinds?.map((kind) => kind.text).join(", ") ?? null,
      ...(kinds?.every(isItself) && { exact: true }),
      ...(kinds && wider.length > 0 && { wider }),
      ...(kinds && this.holds),
      ...more,
    };
    return new Promise((resolve) => {
      const settle = (answer: unknown): ApprovalAnswer | null => {
        const taken = approvalResult(answer, input, kinds && [undefined, ...wider.map((kind) => kind.key)]);
        if (taken) resolve(taken.result);
        return taken?.answer ?? null;
      };
      const cancel = (reason: string) => resolve({ allow: false, message: reason });
      this.open(card, settle, cancel, signal, kinds);
    });
  }

  private askQuestion(
    input: Record<string, unknown>,
    signal: AbortSignal,
    asker: Pick<QuestionCard, "agent" | "coordinator">,
    id = this.newId(),
  ): Promise<PermissionDecision> {
    const questions = (Array.isArray(input.questions) ? input.questions : []) as Question[];
    const card: QuestionCard = { id, kind: "question", questions, ...asker };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        const taken = questionResult(answer, questions, input);
        if (taken) resolve(taken.result);
        return taken ? { answers: taken.answers } : null;
      };
      const cancel = (reason: string) => resolve({ allow: false, message: reason });
      this.open(card, settle, cancel, signal);
    });
  }

  /** A question of a coordinator's own: its card's id once the user answered it, or why they didn't. */
  async ask(question: Question): Promise<{ answered: string } | { refused: string }> {
    const id = this.newId();
    const { signal } = new AbortController();
    const result = await this.askQuestion({ questions: [question] }, signal, { coordinator: true }, id);
    return result.allow ? { answered: id } : { refused: result.message };
  }

  /**
   * Bare start: ask once before project hooks and settings load, showing what they are, and resolve with whether the
   * folder is trusted. Cancel counts as "no". `onRemember`: the user asked not to be asked again for this folder, or for what `whose` names,
   * while its settings stay the same.
   */
  askTrust(
    cwd: string,
    settings: FolderSettings,
    onRemember: () => void,
    onSessionTrust?: () => void,
    whose: Pick<TrustCard, "repository" | "worktreeOf"> = {},
  ): Promise<boolean> {
    const card: TrustCard = { id: this.newId(), kind: "trust", cwd, settings, ...whose };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        if (!isObj(answer) || typeof answer.trusted !== "boolean") return null;
        if (answer.remember !== undefined && typeof answer.remember !== "boolean") return null;
        const taken = { trusted: answer.trusted, remember: answer.trusted && answer.remember === true };
        // Resolved first, so the session starts even if telling main fails. Remembered before the card closes: quitting
        // waits for the card, then for the settings write this starts in main.
        resolve(taken.trusted);
        if (taken.remember) onRemember();
        else if (taken.trusted) onSessionTrust?.();
        return taken;
      };
      this.open(card, settle, () => resolve(false));
    });
  }

  /**
   * A plan session's automatic compact pauses in PreCompact (PL12): asks whether to hand off or compact. Resolves
   * `true` for Compact & continue, `false` for Write handoff, or `null` if cancelled (stop, interrupt, tab disconnect,
   * or `signal` abort).
   */
  askCompact(signal?: AbortSignal): Promise<boolean | null> {
    const card: CompactCard = { id: this.newId(), kind: "compact" };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        if (!isObj(answer) || typeof answer.compact !== "boolean") return null;
        resolve(answer.compact);
        return { compact: answer.compact };
      };
      this.open(card, settle, () => resolve(null), signal);
    });
  }

  /**
   * Shows a coordinator's proposal, or an open one as main changed it. No answer from a tab settles it: main takes the
   * user's Start, and `started` then closes it.
   */
  propose(card: ProposalCard): void {
    this.open(
      card,
      () => null,
      () => undefined,
    );
  }

  /** Closes proposal `id`, once main starts its sessions with the briefs `start`. */
  started(id: string, start: string[]): void {
    if (this.pending.delete(id)) this.events.onClosed(id, { answer: { start } });
  }
}

/** Names that Claude Code's settings may still use for a tool. */
const RENAMED: Record<string, string> = { Task: "Agent", KillShell: "TaskStop", BashOutput: "TaskOutput" };

/** Whether a rule such as `Bash(git push *)` can be about `tool`: one for Read or Edit holds for whatever opens the file. */
function rulesOn(rule: string, tool: string): boolean {
  const named = rule.replace(/\(.*$/s, "").replace(/\*$/, "");
  const on = RENAMED[named] ?? named;
  return tool.startsWith(on) || (/^(Read|Edit)$/.test(on) && !tool.startsWith("mcp__"));
}

/** A tool of an MCP server says beside its address what it does there, so its card shows it all, unless it has words. */
const wholeOf = (tool: string, input: Record<string, unknown>): { detail?: string } =>
  tool.startsWith("mcp__") && otherAppLine(tool, input) === null ? { detail: JSON.stringify(input) } : {};

/**
 * An approval card's answer from a tab, as a permission decision and as the session took it; null when it is malformed
 * (the card then stays open).
 */
function approvalResult(
  answer: unknown,
  input: Record<string, unknown>,
  /** What Always can name as the wider kind, undefined for the card's own rule; absent when it offers no Always. */
  remembers: (string | undefined)[] | undefined,
): { result: PermissionDecision; answer: ApprovalAnswer } | null {
  if (!isObj(answer)) return null;
  const note = typeof answer.note === "string" ? answer.note.slice(0, MAX_ANSWER).trim() : "";
  const allows: PermissionDecision = { allow: true, updatedInput: input };
  if (answer.decision === "allow") return { result: allows, answer: { decision: "allow" } };
  if (answer.decision === "always") {
    const wider = remembers?.find((key) => key === answer.wider);
    if (!remembers || wider !== answer.wider) return null;
    return { result: allows, answer: { decision: "always", ...(wider !== undefined && { wider }) } };
  }
  if (answer.decision === "deny")
    return {
      result: { allow: false, message: note ? `The user denied this: ${note}` : "The user denied this." },
      answer: note ? { decision: "deny", note } : { decision: "deny" },
    };
  return null;
}

/** A question card's answer, as a permission decision and the answers taken: every question answered, within the cap, plus any notes; null otherwise. */
function questionResult(
  answer: unknown,
  questions: Question[],
  input: Record<string, unknown>,
): { result: PermissionDecision; answers: Record<string, string> } | null {
  if (!isObj(answer) || !isObj(answer.answers)) return null;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const a = answer.answers[q.question];
    if (typeof a !== "string" || !a.trim() || a.length > MAX_ANSWER) return null;
    answers[q.question] = a;
  }
  const updatedInput: Record<string, unknown> = { ...input, answers };
  const annotations = isObj(answer.annotations) ? notesFor(answer.annotations, answers) : {};
  if (Object.keys(annotations).length) updatedInput.annotations = annotations;
  return { result: { allow: true, updatedInput }, answers };
}

/** The non-empty notes a tab sent, only for questions that were answered. */
function notesFor(raw: Record<string, unknown>, answers: Record<string, string>): Record<string, { notes: string }> {
  const annotations: Record<string, { notes: string }> = {};
  for (const [q, v] of Object.entries(raw)) {
    if (q in answers && isObj(v) && typeof v.notes === "string" && v.notes.trim())
      annotations[q] = { notes: v.notes.slice(0, MAX_ANSWER) };
  }
  return annotations;
}
