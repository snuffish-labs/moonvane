// The shapes the core shares with a page: cards, subagents, transcript messages, the session's model and usage, and
// past sessions. No runtime imports, so a browser bundle and its typecheck can use it (`@moonvane/core/protocol`).

import type { DraftPhase } from "./plans/plan.js";

export type QuestionOption = { label: string; description: string; preview?: string };
export type Question = { question: string; header: string; multiSelect: boolean; options: QuestionOption[] };

/** A line of an approval's change; `n` is its number in the file, the old one for a line that goes. */
export type ChangeLine = { kind: "same" | "add" | "del"; text: string; n?: number } | { kind: "gap" };
/** What an edit that waits for approval would do to its file, all of it. */
export type ApprovalChange = {
  path: string;
  isNew: boolean;
  lines: ChangeLine[];
  /** What each line of the file ends with from then on, when that changes too. */
  endings?: "LF" | "CRLF";
};
/** An app on the computer as the system names it: its bundle id on the Mac. */
export type OtherApp = { id: string; name: string };
export type ApprovalCard = {
  id: string;
  kind: "approval";
  tool: string;
  /** Command, path or short input summary shown in the black box. */
  detail: string;
  /** Plain-language summary Claude gave for a shell command; absent when none or identical to `detail`. */
  description?: string;
  /** What it would change, for a tool that edits a file; absent for any other. */
  change?: ApprovalChange;
  /** The app of the computer's that Claude wants to open, on the card of that alone. */
  app?: OtherApp & { runsCommands?: true };
  /** The app you allowed that Claude wants to click and type in, on the card of that alone. */
  uses?: OtherApp;
  /** What "Always" would allow in this repository, e.g. `Bash(npm test)`; null when it can't be offered. */
  rule: string | null;
  /** Always would allow only this call as it stands, not a kind of call. */
  exact?: true;
  /** Patterns of commands that Always can cover in place of `rule`, the narrowest first. */
  wider?: Kind[];
  /** Always holds only until MoonVane quits: this computer has nowhere safe to keep it. */
  untilQuit?: true;
  /** Always holds in the session's folder, which is no whole repository. */
  inFolder?: true;
  /** The subagent that asked (its task id, as `SubagentInfo.id`); absent when the main thread did. */
  agent?: string;
};
export type QuestionCard = {
  id: string;
  kind: "question";
  questions: Question[];
  /** As ApprovalCard's. */
  agent?: string;
  /** A coordinator asks it, with `ask_user`: the answer is a word of the user's (decision 0086). */
  coordinator?: true;
};
/** What a folder's project settings would load (core's `folderSettings`), shown on the trust card. */
export type FolderSettings = {
  /**
   * Project files that would load, relative to the folder: settings, `.mcp.json`, CLAUDE.md, rules, skills, agents,
   * commands, and each skill, agent or command whose frontmatter runs or allows something. Those of a folder above start
   * with `../`.
   */
  files: string[];
  hooks: { event: string; matcher: string | null; command: string }[];
  mcpServers: { name: string; run: string }[];
  /** Settings files, and frontmatter of skills and agents, that are there but could not be read, with why. */
  unreadable: string[];
};
/** A tool of an MCP server. `does` is what the server says of it, which nothing checks; absent when it says neither. */
export type McpToolInfo = { name: string; does?: "reads" | "changes" };
/** An MCP server of a running session, never with its address, headers or arguments: they can hold keys. */
export type McpServerInfo = {
  name: string;
  /** `connected` can be out of date: Claude Code doesn't notice a server that dies until it is used. */
  status: "connected" | "failed" | "needs-auth" | "pending" | "disabled";
  /** Why it failed. */
  error?: string;
  /** Where it was set up: `user`, `project`, `local`, `claudeai`, `plugin` and the like; null when Claude Code doesn't say. */
  from: string | null;
  /** Empty until it is connected. */
  tools: McpToolInfo[];
};
/**
 * What Remember on the card of a worktree MoonVane made is kept under, beside the folders: `repository`'s own answer
 * stays apart, so neither replaces the other where the two load other settings.
 */
export const worktreesOf = (repository: string) => `worktrees-of/${repository}`;
export type TrustCard = {
  id: string;
  kind: "trust";
  cwd: string;
  settings: FolderSettings;
  /** The repository whose pull requests of yours a remembered answer holds for; absent when it holds for the folder. */
  repository?: string;
  /** The repository MoonVane made the folder as a worktree of: a remembered answer holds for it and all its worktrees. */
  worktreeOf?: string;
  /** From a server whose MoonVane is older and keeps no answer: this one is for the session alone. */
  once?: true;
};
/** A plan session paused in PreCompact before an automatic compact (PL12): hand off or compact. */
export type CompactCard = { id: string; kind: "compact" };
/**
 * A session a coordinator proposes, for the repository of `folder`, one of the coordinator's. `owns` says in a line which
 * paths it should keep to: nothing enforces it.
 */
export type ProposedSession = {
  name: string;
  brief: string;
  folder: string;
  branch: string;
  owns: string;
  /** The person said that it shouldn't commit; without it, it commits its work on its own branch. */
  uncommitted?: boolean | undefined;
  /** The pictures of the person's that its first message has, by the numbers main gave them; absent for none. */
  images?: number[] | undefined;
  /** The phases the work runs in, a session each, one after another; absent for work that one session does. */
  phases?: DraftPhase[] | undefined;
};
/** A picture of the person's as a proposal shows it: small, as main keeps the one a session gets. */
export type ProposedImage = ImageInput & { number: number };
/**
 * The sessions a coordinator asks to start (decision 0071), each in a worktree of its own, in `mode` and on `model`
 * (null: the user's own). Main makes the card and changes it. No session takes its answer: main does.
 */
export type ProposalCard = {
  id: string;
  kind: "proposal";
  mode: PermissionMode | null;
  model: string | null;
  sessions: ProposedSession[];
  /** Each picture its sessions name, once; absent while they name none. */
  images?: ProposedImage[];
  /** How many of a coordinator's sessions run at a time, when more are proposed than there are places free. */
  atATime?: number;
  /** The dollars the coordinator and its sessions spent today, while that lets none of them start before midnight. */
  spentToday?: number;
  /** When the plan's 5-hour window resets, while it lets none of them start before that. */
  waitsUntil?: number;
  /** What Settings has follow a phase, while one of the sessions runs in phases. */
  phaseEnd?: "auto" | "ask" | "off";
  /** Start was pressed, and main is making the worktrees. */
  starting?: true;
  /** Why the last Start started nothing. */
  problem?: string;
};
export type Card = ApprovalCard | QuestionCard | TrustCard | CompactCard | ProposalCard;

export type ApprovalAnswer = {
  decision: "allow" | "always" | "deny";
  note?: string;
  /** With "always": the key of the wider kind picked from the card's `wider`; absent for what `rule` says. */
  wider?: string;
};
export type QuestionAnswer = { answers: Record<string, string>; annotations?: Record<string, { notes?: string }> };
/** `remember` (only with `trusted`): don't ask again for this folder while its settings stay the same. */
export type TrustAnswer = { trusted: boolean; remember?: boolean };
/** `compact`: true lets Claude compact and continue now; false blocks compact and stops the turn for a handoff. */
export type CompactAnswer = { compact: boolean };
/**
 * `start`: the brief each proposed session starts with, in the card's order, as the user left it. `leftOut`, in the same
 * order: the pictures they took from each one; absent when they took none. `phases`, in the same order: the phases each
 * runs in, none for one that runs in none; absent when none does.
 */
export type StartAnswer = { start: string[]; leftOut?: number[][]; phases?: DraftPhase[][] };
export type CardAnswer = ApprovalAnswer | QuestionAnswer | TrustAnswer | CompactAnswer | StartAnswer;
/** How a card closed: with the answer the session took, or cancelled (interrupted, stopped, its tab lost) and why. */
export type CardOutcome = { answer: CardAnswer } | { cancelled: string };

/**
 * What runs beside a session's turns now: `kind` is `shell`, `agent` or `workflow`, or Claude Code's name for another.
 * `server`: a command that runs until it is stopped, such as a dev server, so Claude doesn't wait for its end.
 */
export type RunningTask = { id: string; kind: string; description: string; startedAt: number; server?: true };

/**
 * What a session host tells MoonVane's main process over its port (plan 0d2): the open cards as they change,
 * `ready` once it listens and takes the window's tabs (plan 0d5a), and the Claude Code session it runs once that has
 * an id, so main can resume it after the process dies (plan 7b), and `turn` when Claude starts a turn, so main can
 * keep the folder as it was for the Review tab's This turn (plan 6b4).
 */
export type HostMsg =
  | { type: "cards"; cards: Card[] }
  | { type: "card"; card: Card }
  | { type: "card-closed"; id: string; outcome?: CardOutcome }
  | { type: "ready" }
  /** Claude Code has the `ContextMsg` with this id: a restart brings it back with the conversation. */
  | { type: "told"; id: string }
  /** The Claude Code session a restart goes on with; null after a rewind to before the first message. */
  | { type: "session"; id: string | null }
  /** Claude Code runs and takes messages; with `ok` false it couldn't start. */
  | { type: "up"; ok: boolean }
  /** The session started a Claude Code, whose process has this pid. */
  | { type: "started"; pid: number; claude: boolean }
  /**
   * The user rewound a coordinator, or removed a turn of it: the messages of theirs that are still in its conversation.
   * `removed`: what they said in the removed turn, and when each part of it was.
   */
  | { type: "rewound"; left: string[]; removed?: RemovedTurn }
  /** The conversation goes on in a copy, where its messages have other ids: each old one with its new one. */
  | { type: "copied"; ids: [string, string][] }
  | { type: "turn" }
  /** Claude begins on the user's message with this id, or goes on with it by itself: main keeps the folder as it is. */
  | { type: "begins"; id: string }
  /** The turn ended: the session waits for the user's next message. */
  | { type: "idle" }
  /** The slash commands and skills the session offers, once Claude Code has listed them. */
  | { type: "commands"; commands: SlashCommandInfo[] }
  /** The shells, subagents and workflows that run beside the turns, whenever they change: one can outlive its turn. */
  | { type: "background"; tasks: RunningTask[] }
  /**
   * You trusted a folder's settings. With `remember` `cwd` is what that holds for, which can be more than the folder:
   * `own` then has the folder's own fingerprint, which the session keeps.
   */
  | { type: "trust"; cwd: string; fingerprint: string; remember?: boolean; own?: { cwd: string; fingerprint: string } }
  /** The user pressed Always for these kinds of call: main keeps them for the repository. */
  | AlwaysMsg
  /** Spend since the last report, in dollars at API prices, which main adds to the day's total, and the tokens it bought. */
  | { type: "spent"; usd: number; tokens: number }
  /** The latest reading of each of the account's plan windows, once one is new. */
  | { type: "rate-limits"; rateLimits: RateLimit[] }
  /** Claude has the message of the user's that a `WriteMsg` with this `id` brought. */
  | { type: "wrote"; id: string }
  /** The tool call under way that Claude began last, whenever that changes; null while none is. */
  | { type: "doing"; call: Doing | null }
  /** The last turn, soon after each change to it, while main follows the session (`FollowMsg`). */
  | { type: "latest"; turn: LatestTurn }
  /** Claude called phase_done: main checks the phase the session runs, and answers `ask` when given. */
  | { type: "phase-done"; ask?: number }
  /** Claude itself got something to do: a turn of its own or a message in one, where `turn` is also a `! <cmd>`. */
  | { type: "work" }
  /**
   * A message the user sent went to Claude, as its own turn or into the running one: a queued one hasn't until then. A
   * coordinator's has its `images`, which main may pass on to a session it starts.
   */
  | { type: "sent"; text: string; images?: ImageInput[] }
  /** The session's permission mode changed: main starts it again in this one, or in the user's own default (null). */
  | { type: "mode"; mode: PermissionMode | null }
  /** The effort picked in the session menu changed (null: the user's own default). Claude Code keeps no session's. */
  | { type: "effort"; effort: EffortLevel | null }
  /** How many user messages are currently queued behind the running turn across connected clients. */
  | { type: "queued"; count: number }
  /** What main had MoonVane say (`SayMsg`) went to Claude as a turn of its own, which starts now, with the `id` main gave it. */
  | { type: "said"; id?: string }
  /** What an `UnsayMsg` was about still waited here, so Claude never gets it, nor the message that would have followed it. */
  | { type: "withdrawn"; id: string }
  /**
   * An error ended the turn, which `idle` then says too, after `tries` requests. With `gone` it ended Claude Code
   * itself: nothing runs in the session until it is started again.
   */
  | { type: "failed"; error: string; tries: number; gone: boolean }
  /** The user stopped the turn, or had it stopped for a message they took back: its `idle` ends no work. */
  | { type: "interrupted" }
  /** Claude called work_done: main marks the session done if its own checks agree. */
  | { type: "work-done" }
  /** A coordinator's session called report. It marks nothing: the coordinator hears of it in its next wake. */
  | ({ type: "report" } & Report)
  /**
   * A session that makes a template drew its draft: the surface's source as it is now, which holds the data it shows,
   * for main to keep in the template draft, and its id, which the session's next start names as the draft's. `edit` is
   * the user's last change to the source that it has (`TemplateDraftEditedMsg`): main keeps none drawn without theirs.
   */
  | { type: "template-draft"; surface: string; dsl: string; edit?: string }
  /**
   * The same session named the data its draft can be tried with: `shown` names the data the draft shows, which its
   * source holds, and `others` are whole sets beside that.
   */
  | { type: "template-examples"; shown: string; others: TemplateExample[] }
  /** What Claude asks at the end of the chat, whenever that changes; null once it no longer waits for an answer. */
  | { type: "asked"; asked: ChatQuestion | null }
  /** The blocking DSL surfaces waiting for the user's reply, the whole set (on connect), then one at a time. */
  | { type: "surfaces"; surfaces: WaitingSurface[] }
  | { type: "surface"; surface: WaitingSurface }
  | { type: "surface-closed"; id: string; outcome?: SurfaceOutcome }
  /** An open surface shows a feed that only main can read; it answers with a `FeedMsg` that has the same `ask`. */
  | { type: "feed"; ask: number; name: MainFeed }
  /** A coordinator called one of its tools; main answers with a `CoordinatedMsg` that has the same `ask`. */
  | { type: "coordinate"; ask: number; call: CoordinateCall }
  /** Claude called one of its tools for the running app or another app on the computer, handed in findings or answered a review; main answers with an `AppAnsweredMsg` that has the same `ask`. */
  | { type: "app"; ask: string; call: AnyAppCall }
  /** The user stopped Claude: main does no more of what these calls asked for, and answers nobody. */
  | { type: "app-stop" };

/** A tool call as a phone's list says it: its tool, and for a command or a subagent what Claude said it does. */
export type Doing = { name: string; description?: string };

/** The last turn of a conversation as a phone's page of the session shows it, in words alone: no calls, no pictures. */
export type LatestTurn = {
  words: { from: "you" | "claude"; text: string }[];
  /** What broke the turn, where an error ended it. */
  failed?: string;
};

/** What a session tells the coordinator that started it; only `done` always says something. */
export type Report = { done: string; left: string; learned: string; asks?: Asks };

/**
 * What a session asks the user as it reports, and the answers one press gives; none where only their own words can answer.
 * `stuck`: its work can't go on without the answer.
 */
export type Asks = { question: string; answers: string[]; stuck?: true };

/** The most a reported question has: longer than this it doesn't stand whole over the message box. */
export const ASKS = { question: 200, answers: 3, answer: 40 } as const;

/** The tool a coordinator's session reports with. */
export const REPORT_TOOL = "mcp__kladler-phase__report";

/** The tool a coordinator's session reads the coordinator's notes with. */
export const READ_NOTES_TOOL = "mcp__kladler-phase__read_notes";

/** How the list of notes starts that a session is given before its brief. It is never what a session is about. */
export const NOTES_LEAD = "Notes the coordinator keeps on this repository, from what earlier sessions reported.";

/** The tool Claude says with that the session's work is finished. */
export const WORK_DONE_TOOL = "mcp__kladler-phase__work_done";

/** One line of the checklist: a part of what Claude set out to do. */
export type ChecklistItem = { text: string; status: "waiting" | "doing" | "done" };

/** Something Claude settled that the user could have wanted another way. */
export type Choice = { choice: string; over: string; why: string };

/**
 * What Claude said of its work after it had read `message` and before it read the next: the checklist as it last was
 * then, if it touched it, and the choices it made. The last one with `items` has the list as it is now.
 */
export type Noted = { message: string; items?: ChecklistItem[]; choices: Choice[] };

/** The tools Claude keeps the checklist with, and tells the user of a choice. */
export const CHECKLIST_TOOL = "mcp__moonvane-checklist__checklist";
/** Claude's tools for the app that runs beside a session (plan LD4). */
export const APP_SERVER = "moonvane-app";
export const LOOK_AT_APP_TOOL = `mcp__${APP_SERVER}__look_at_app`;
export const USE_APP_TOOL = `mcp__${APP_SERVER}__use_app`;
export const START_APP_TOOL = `mcp__${APP_SERVER}__start_app`;
export const STOP_APP_TOOL = `mcp__${APP_SERVER}__stop_app`;

/** Claude's tools for the other apps on the computer (plan CU). */
export const OTHER_APPS_SERVER = "moonvane-other-apps";
export const FIND_OTHER_APP_TOOL = `mcp__${OTHER_APPS_SERVER}__find_other_app`;
export const LOOK_AT_OTHER_APP_TOOL = `mcp__${OTHER_APPS_SERVER}__look_at_other_app`;
export const OPEN_OTHER_APP_TOOL = `mcp__${OTHER_APPS_SERVER}__open_other_app`;
export const USE_OTHER_APP_TOOL = `mcp__${OTHER_APPS_SERVER}__use_other_app`;

/** What Claude can look at in the app. */
export const APP_SIGHTS = ["page", "picture", "console", "requests", "output"] as const;
export type AppSight = (typeof APP_SIGHTS)[number];
export const APP_SIZES = ["fit", "phone", "tablet", "desktop"] as const;
export type AppSize = (typeof APP_SIZES)[number];
export const APP_KEYS = [
  ...["Enter", "Tab", "Shift+Tab", "Escape", "Space", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown"],
  ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
] as const;

/** One thing Claude does in the app's page. `on` and `name` are an element's number and name, as the page's text has them. */
export type AppStep =
  | { do: "click"; on: number; name: string }
  | { do: "fill"; on: number; name: string; text: string }
  | { do: "press"; key: string }
  | { do: "open"; address: string }
  | { do: "back" }
  | { do: "reload" };

/** What an ordinary session hands a review's findings to MoonVane with (plan RV2). */
export const FINDINGS_SERVER = "moonvane-findings";
export const HAND_IN_FINDINGS_TOOL = `mcp__${FINDINGS_SERVER}__hand_in_findings`;

/** How serious a finding is, the most serious first. */
export const SEVERITIES = ["blocking", "should-fix", "minor"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** What a review found on a line of a pull request. `text` is the comment to the author; the rest only the reviewer sees. */
export type Finding = {
  path: string;
  line: number;
  text: string;
  severity: Severity;
  /** Whether the review showed that it happens, rather than took it to be likely. */
  verified: boolean;
  title: string;
  happens: string;
  proof: string;
  fix: string;
};

/** The whole of what one review of a pull request found; `by` is the skill that did it, and `commit` the one its lines are in. */
export type FindingsCall = {
  tool: "hand_in_findings";
  pull: number;
  commit: string;
  by: string;
  findings: Finding[];
};

/** The same for a session's own changes (plan RV6): its lines are in the files as the review read them in the folder. */
export type OwnFindingsCall = { tool: "hand_in_findings"; pull?: undefined; by: string; findings: Finding[] };

/** What a session answers the comments of your review with (plan RV4). */
export const ANSWERS_SERVER = "moonvane-review";
export const ANSWER_COMMENTS_TOOL = `mcp__${ANSWERS_SERVER}__answer_comments`;

export const ANSWER_STATES = ["fixed", "not-fixed", "disagrees", "answered"] as const;
export type AnswerState = (typeof ANSWER_STATES)[number];

/** Claude's answer to a comment, and where to look: the change that did it, or the code that shows why not. */
export type Answer = { state: AnswerState; text: string; changed: { path: string; line: number }[] };

/** `comment` is the number the review's message gave it. */
export type AnswersCall = { tool: "answer_comments"; answers: (Answer & { comment: number })[] };

/** Every call that goes to main as an `app` message. */
export type AnyAppCall = AppCall | OtherAppCall | FindingsCall | OwnFindingsCall | AnswersCall;

/** What Claude can look at in another app. */
export const OTHER_APP_SIGHTS = ["window", "picture", "menus"] as const;
export type OtherAppSight = (typeof OTHER_APP_SIGHTS)[number];

/** One thing Claude does in another app. `on` and `name` are a part's number and name, as the window's text has them. */
export type OtherAppStep =
  | Extract<AppStep, { do: "click" | "fill" | "press" }>
  | { do: "type"; text: string }
  /** Moves what the part lies in by so many pages, up when negative. */
  | { do: "scroll"; on: number; name: string; pages: number };

/** A call of one of the tools for the other apps on the computer. */
export type OtherAppCall =
  | { tool: "find_other_app"; what: string }
  | { tool: "open_other_app"; id: string; name: string; path?: string }
  | { tool: "look_at_other_app"; id: string; name: string; show: OtherAppSight[] }
  /** `look` is the number of the look that the steps' parts are from. */
  | { tool: "use_other_app"; id: string; name: string; look: number; steps: OtherAppStep[] };

/** A call of one of these tools. `command` is what the card showed, so that nothing else starts. */
export type AppCall =
  | { tool: "look_at_app"; show: AppSight[]; size?: AppSize; server?: string }
  | { tool: "use_app"; steps: AppStep[] }
  | { tool: "start_app"; server: string; command: string }
  | { tool: "stop_app"; server: string };

export const CHOICE_TOOL = "mcp__moonvane-checklist__note_choice";

const TELLS = new Set([REPORT_TOOL, WORK_DONE_TOOL, CHECKLIST_TOOL, CHOICE_TOOL]);

/** Whether a call only tells how the work goes, so that what Claude wrote before it is still its last word. */
export const tellsOutcome = (tool: string): boolean => TELLS.has(tool);

/** What a coordinator's tools ask main (decision 0071), by the tool's name. */
export type CoordinateCall =
  | { tool: "list_sessions" }
  /** No tool of Claude's: MoonVane asks it for each message Claude gets, which brings the answer along. */
  | { tool: "catch_up" }
  | { tool: "read_session"; id: string }
  | { tool: "start_sessions"; sessions: ProposedSession[] }
  | { tool: "note_word"; quote: string }
  | { tool: "list_words" }
  /** `word` is the id of something the user typed to it (decision 0078); `summary` tells them of the message in a sentence. */
  | { tool: "message_session"; session: string; text: string; word: string; summary: string }
  /** Leaves the `question` a session asks in its chat to the user: `why` in a line, and a standing rule it suggests, "" for none. */
  | { tool: "pass_on"; session: string; question: string; why: string; rule: string }
  /** `session` is the one it learned that from. */
  | { tool: "write_note"; subject: string; line: string; session: string }
  /** The one call that a session a coordinator started makes too. Without a `subject` it asks which there are. */
  | { tool: "read_notes"; subject?: string }
  /** The user answered question `card` of `ask_user`: asks what main saw them answer, and the word it made of that. */
  | { tool: "ask_user"; card: string };

/**
 * A question Claude ended a turn with: the sentence, and when that turn ended (ms since the epoch). Without `answers` it
 * was only written in the reply.
 */
export type ChatQuestion = { question: string; at: number; answers?: string[]; stuck?: true };

/** The feeds main reads: the Azure DevOps account and its synced pull requests live there. */
export type MainFeed = "azdo.prChecks";

/** A set of example data a template's draft can be tried with, under the name the user picks it by. */
export type TemplateExample = { name: string; data: Record<string, unknown> };
/**
 * The most a template draft keeps: sets of data to try it with beside the one it shows, characters in a set's name,
 * and characters of its source, and of those sets as JSON. Each on its own, so that no set Claude was told is kept
 * stops a later drawing from being kept. The session host refuses more where Claude gives it, and main where it is
 * written.
 */
export const TEMPLATE_DRAFT_MOST = { others: 2, name: 80, size: 1_000_000 } as const;

/** A blocking DSL surface waiting for the user's reply, projected into Needs you. */
export type WaitingSurface = {
  id: string;
  title: string;
  slot: "stage" | "inline" | "pane";
  asker: string;
  confidence: "high" | "medium" | "low" | null;
  recommended: string | null;
  choices: { id: string; title: string }[];
  /** Several of `choices` can be picked, so one pick isn't a whole answer. */
  multi: boolean;
  openedAt: number;
};

/** How a blocking DSL surface left the queue. */
export type SurfaceOutcome = {
  status: "sent" | "superseded" | "cancelled";
  picks: string[];
  action?: string;
};

/**
 * What MoonVane's main process sends a session host: an answer, a surface reply, a new tab of the session for the
 * window (plan 0d3), whose MessagePort travels with the message and then carries the Hub's own messages as JSON text,
 * what a feed reads, what a coordinator's tool asked for, a coordinator's proposal and its start, what MoonVane says to
 * Claude, or `plan` once the session runs a phase of a plan, so it holds its first automatic compact (plan HO4d).
 */
export type MainMsg =
  | AnswerMsg
  | SurfaceReplyMsg
  | FeedMsg
  | CoordinatedMsg
  | AppAnsweredMsg
  | ProposedMsg
  | StartedMsg
  | ContextMsg
  | SayMsg
  | UnsayMsg
  | WriteMsg
  | FollowMsg
  | TrustedMsg
  | AlwaysMsg
  | PhaseDoneReplyMsg
  | CodeDrawingsMsg
  | TemplateDraftGoneMsg
  | TemplateDraftEditedMsg
  | StopTurnMsg
  | FoldersMsg
  | StartsWithMsg
  | { type: "tab" }
  | { type: "plan" };
/** Main's answer to a plan session's `phase_done` call: accepted, or refused with the checkboxes still open in the plan. */
export type PhaseDoneReplyMsg =
  | { type: "phase-done-reply"; ask: number; ok: true }
  | {
      type: "phase-done-reply";
      ask: number;
      ok: false;
      phase: number;
      name: string;
      file: string;
      open: string[];
    };
/**
 * What Claude should know before its first turn: it joins the conversation, and Claude isn't asked to answer it. With
 * `by` the chat and Claude read who wrote it, as with a `SayMsg`.
 */
export type ContextMsg = { type: "context"; id: string; text: string; by?: SaidBy };
/** What MoonVane says to a session in the user's place (decision 0073): it starts a turn, after the one that runs. */
export type SayMsg = { type: "say"; text: string; by: SaidBy; id?: string; images?: ImageInput[] };
/** A message the user wrote outside the window, on a phone: it goes to Claude as theirs once nothing runs. */
export type WriteMsg = { type: "write"; id: string; text: string };
/**
 * The user pressed the key that stops Claude from any program: its turn ends, as by Stop. `beside`: and what runs beside
 * its turns, except a server, as when a whole server is paused.
 */
export type StopTurnMsg = { type: "stop-turn"; beside?: true };
/** Whether main wants the session's last turn (`latest`), for a phone that shows it. */
export type FollowMsg = { type: "follow"; on: boolean };
/** Every folder the user trusts for good, and any folders trusted for the current plan run (PL7). */
export type TrustedMsg = {
  type: "trusted";
  folders: Record<string, string>;
  planFolders?: Record<string, string>;
};
/** A kind of call that Always on an approval card covers: what tells it from others, and what the user reads of it. */
export type Kind = { key: string; text: string };
/** From main it is every kind the user allowed for good in the session's repository, in place of what it said before; `untilQuit` when none is kept longer, `inFolder` when they count in its folder alone. */
export type AlwaysMsg = { type: "always"; kinds: Kind[]; untilQuit?: true; inFolder?: true };
/** The folders beside its own that the session may work in, in place of those before: Claude gets their files, never their settings. */
export type FoldersMsg = { type: "folders"; folders: string[] };
/** The mode and model picked for a session whose Claude Code started before it was: each only when it is another one. */
export type StartsWithMsg = { type: "starts-with"; mode?: PermissionMode; model?: string };
/** Whether the user has drawings with code on, which counts at once for a session that runs. */
export type CodeDrawingsMsg = { type: "code-drawings"; on: boolean };
/** The template draft a session makes was saved or deleted: nothing it draws is kept in one any more. */
export type TemplateDraftGoneMsg = { type: "template-draft-gone" };
/**
 * The source of the template draft a session makes, as its file has it: at the session's start, and each time the user
 * changes it. It goes on the draft's surface, and the draft's next `template-draft` has `edit`.
 */
export type TemplateDraftEditedMsg = { type: "template-draft-edited"; dsl: string; edit: string };
/**
 * Takes back what an earlier `SayMsg` with this `id` said. While that waits for the running turn it goes no further, and
 * nothing is said; once Claude has it, MoonVane says `instead`. The host decides which, so nothing comes in between.
 * With `stop` the turn that runs ends for it, so Claude is told at once.
 */
export type UnsayMsg = { type: "unsay"; id: string; instead: SayMsg; stop?: true };
/**
 * Who wrote a message that isn't the user's, and what it is in a word or two, such as `brief`: the chat labels it so.
 * `wake` is for one that wakes a coordinator (decision 0077): its first fact, `#4220 ended a turn`, when that happened
 * (ms since the epoch), how many more there are, and when it was `sent`, whose day its times without one are of (an
 * older wake doesn't say). The first after MoonVane was quit has when that was, as `closedAt`. `word` is for one a coordinator sent under the user's word
 * (decision 0078): what they typed, as they typed it; with `rule` it is a standing rule of theirs (decision 0092).
 * `answered` is for one under the user's answer to the coordinator's own question (decision 0086): when they answered.
 * `takenBack` is for one that says such a message no longer stands: when the user took it back. `again` is for the
 * first one after the session stopped and the user started it again. `home` is for the one that says the session came
 * home from a server.
 */
export type SaidBy = {
  who: "coordinator" | "moonvane";
  label: string;
  word?: string;
  rule?: true;
  answered?: number;
  takenBack?: number;
  wake?: { at: number; headline: string; more: number; sent?: number; closedAt?: number };
  again?: StartedAgain;
  home?: CameHome;
};

/** When a session came home from your server `from`, and what of its work came along that only that had (plan SV9). */
export type CameHome = { at: number; from: string; commits: number; files: number };

/** The labels of what MoonVane has Claude know in its own name (`ContextMsg`), which nothing answers. */
const TO_KNOW: readonly string[] = ["notes", "branch", "folder", "pushed", "home"];
export const isToKnow = (by: SaidBy | undefined): boolean => by?.who === "moonvane" && TO_KNOW.includes(by.label);

/**
 * When the user started a session again, and what had stopped it: the error that ended its turn after `tries` requests,
 * or with none its process ended. `left`, for any session but a coordinator: how far it was, in the window's words.
 * `cut`: a turn of it ran when it stopped.
 */
export type StartedAgain = { at: number; error?: string; tries?: number; left?: string; cut?: true };
/** What a feed main reads shows now, for the session host's `ask`. */
export type FeedMsg = { type: "feed"; ask: number; value: Record<string, unknown> };
/** Main's answer to a coordinator's `ask`: what the tool returns, or why main refused it, which the model reads. */
export type CoordinatedMsg = { type: "coordinated"; ask: number } & (
  | { value: Record<string, unknown> }
  | { error: string }
);
/** Main's answer to a tool for the running app: what Claude reads, with a PNG in base64 when it asked for a picture. */
export type AppAnsweredMsg = { type: "app-answered"; ask: string } & (
  | { text: string; picture?: string }
  | { error: string }
);
/** The card for a coordinator's `start_sessions`, its `ask`: a new one, or the open one as it is now. */
export type ProposedMsg = { type: "proposed"; ask: number; card: ProposalCard };
/** The user started proposal `id` with these briefs, and nothing can take that back any more: its card closes. */
export type StartedMsg = { type: "started"; id: string } & Pick<StartAnswer, "start">;
/** An answer to an open card, from a notification. */
export type AnswerMsg = { type: "answer"; id: string; answer: CardAnswer };
/** A serialized `@moonvane/dsl` reply block sent back to resolve an open blocking surface. */
export type SurfaceReplyMsg = { type: "surface-reply"; id: string; reply: string };
/** A live `emit(...)` action sent from a non-blocking surface to the session. */
export type SurfaceActionMsg = {
  type: "surface-action";
  id: string;
  action: string;
  payload?: unknown;
  ui?: Record<string, unknown>;
};
/** A `refresh()` click: the session host reads the surface's feeds now, and Claude gets no turn. */
export type SurfaceRefreshMsg = { type: "surface-refresh"; id: string };

/** Control messages main sends to the shared session pool process (`--pool`, decision 0030). */
export type PoolMainMsg =
  | { type: "spawn"; id: string; cwd: string; args: string[]; trusted: string; planTrusted?: string; signIn?: SignIn }
  | { type: "stop"; id: string };

/** Control messages the shared session pool process sends back to main. */
export type PoolHostMsg =
  { type: "log"; id: string; stream: "stdout" | "stderr"; text: string } | { type: "exit"; id: string; code: number };

const RATE_LIMIT_STATES: readonly unknown[] = [
  "allowed",
  "allowed_warning",
  "rejected",
] satisfies RateLimit["status"][];

/** A plan window's reading, checked where it enters, as from a file. */
export function isRateLimit(data: unknown): data is RateLimit {
  if (typeof data !== "object" || data === null) return false;
  const { window, utilization, resetsAt, status, overage } = data as Record<string, unknown>;
  const known = (n: unknown) => n === null || (typeof n === "number" && Number.isFinite(n));
  if (overage !== undefined && overage !== true) return false;
  return typeof window === "string" && known(utilization) && known(resetsAt) && RATE_LIMIT_STATES.includes(status);
}

function rateLimitsOf(rateLimits: unknown): HostMsg | null {
  return Array.isArray(rateLimits) && rateLimits.every(isRateLimit) ? { type: "rate-limits", rateLimits } : null;
}

/** A turn's spend: positive, finite dollars and a finite number of tokens, or not a message at all. */
function spentOf(usd: unknown, tokens: unknown): HostMsg | null {
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return null;
  return typeof tokens === "number" && Number.isFinite(tokens) && tokens >= 0 ? { type: "spent", usd, tokens } : null;
}

/** The pictures of a message between main and a session's host; null when one isn't whole. */
function imagesOf(images: unknown): { images?: ImageInput[] } | null {
  if (images === undefined) return {};
  if (!Array.isArray(images)) return null;
  const whole = images.flatMap((image: unknown): ImageInput[] => {
    const { mimeType, data } = (image ?? {}) as Record<string, unknown>;
    return IMAGE_TYPES.some((type) => type === mimeType) && isText(data) ? [{ mimeType: String(mimeType), data }] : [];
  });
  return whole.length === images.length ? { images: whole } : null;
}

function sentOf({ text, images }: Record<string, unknown>): HostMsg | null {
  const carried = imagesOf(images);
  return typeof text === "string" && carried ? { type: "sent", text, ...carried } : null;
}

function failedOf({ error, tries, gone }: Record<string, unknown>): HostMsg | null {
  const whole = typeof error === "string" && typeof tries === "number" && typeof gone === "boolean";
  return whole ? { type: "failed", error, tries, gone } : null;
}

function namedOf(type: "session" | "told" | "wrote" | "begins", id: unknown): HostMsg | null {
  if (typeof id === "string") return { type, id };
  return type === "session" && id === null ? { type, id } : null;
}

const saidMsgOf = (id: unknown): HostMsg => ({ type: "said", ...(typeof id === "string" ? { id } : {}) });

const withdrawnOf = (id: unknown): HostMsg | null => (typeof id === "string" ? { type: "withdrawn", id } : null);

function isSpan(v: unknown): v is RemovedSpan {
  if (typeof v !== "object" || v === null) return false;
  const { from, to } = v as Record<string, unknown>;
  return typeof from === "number" && (to === null || typeof to === "number");
}

function rewoundOf(left: unknown, removed: unknown): HostMsg | null {
  if (!Array.isArray(left) || !left.every(isText)) return null;
  if (removed === undefined) return { type: "rewound", left };
  const { said, spans } = (typeof removed === "object" && removed !== null ? removed : {}) as Record<string, unknown>;
  const isTurn = Array.isArray(said) && said.every(isText) && Array.isArray(spans) && spans.every(isSpan);
  return isTurn ? { type: "rewound", left, removed: { said, spans } } : null;
}

function askedOf(m: Record<string, unknown>): HostMsg | null {
  if (m.asked === null) return { type: "asked", asked: null };
  if (typeof m.asked !== "object") return null;
  const { question, at, answers, stuck } = m.asked as Record<string, unknown>;
  if (typeof question !== "string" || typeof at !== "number") return null;
  if (answers === undefined) return { type: "asked", asked: { question, at } };
  const asks = asksOf({ question, answers, stuck });
  return asks && { type: "asked", asked: { ...asks, at } };
}

function feedAskOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type !== "feed" || typeof m.ask !== "number" || m.name !== "azdo.prChecks") return null;
  return { type: "feed", ask: m.ask, name: m.name };
}

const isText = (v: unknown): v is string => typeof v === "string";

const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === "number");

/** The phases of a plan as a page or a tool gave them, or null when they aren't whole. */
export function draftPhasesOf(v: unknown): DraftPhase[] | null {
  if (!Array.isArray(v)) return null;
  const phases = v.map((one: unknown) => {
    const { name, steps } = typeof one === "object" && one !== null ? (one as Record<string, unknown>) : {};
    return isText(name) && Array.isArray(steps) && steps.every(isText) ? { name, steps } : null;
  });
  return phases.every((one) => one !== null) ? phases : null;
}

function wantedSessionOf(v: unknown): ProposedSession | null {
  if (typeof v !== "object" || v === null) return null;
  const { name, brief, folder, branch, owns, uncommitted, images, phases } = v as Record<string, unknown>;
  const ok = isText(name) && isText(brief) && isText(folder) && isText(branch) && isText(owns);
  if (!ok || (images !== undefined && !isNumbers(images))) return null;
  const inPhases = phases === undefined ? undefined : draftPhasesOf(phases);
  if (inPhases === null) return null;
  return {
    ...{ name, brief, folder, branch, owns },
    ...(uncommitted === true && { uncommitted }),
    ...(images && { images }),
    ...(inPhases && { phases: inPhases }),
  };
}

type Tool = CoordinateCall["tool"];

/** Each tool's call as the host posted it, or null when it isn't whole. */
const CALLS: { [T in Tool]: (call: Record<string, unknown>) => Extract<CoordinateCall, { tool: T }> | null } = {
  list_sessions: () => ({ tool: "list_sessions" }),
  catch_up: () => ({ tool: "catch_up" }),
  read_session: ({ id }) => (isText(id) ? { tool: "read_session", id } : null),
  start_sessions: ({ sessions }) => {
    if (!Array.isArray(sessions)) return null;
    const wanted = sessions.map(wantedSessionOf).filter((s) => s !== null);
    return wanted.length === sessions.length ? { tool: "start_sessions", sessions: wanted } : null;
  },
  note_word: ({ quote }) => (isText(quote) ? { tool: "note_word", quote } : null),
  list_words: () => ({ tool: "list_words" }),
  message_session: ({ session, text, word, summary }) =>
    isText(session) && isText(text) && isText(word) && isText(summary)
      ? { tool: "message_session", session, text, word, summary }
      : null,
  pass_on: ({ session, question, why, rule }) =>
    isText(session) && isText(question) && isText(why) && isText(rule)
      ? { tool: "pass_on", session, question, why, rule }
      : null,
  write_note: ({ subject, line, session }) =>
    isText(subject) && isText(line) && isText(session) ? { tool: "write_note", subject, line, session } : null,
  read_notes: ({ subject }) => {
    if (subject === undefined) return { tool: "read_notes" };
    return isText(subject) ? { tool: "read_notes", subject } : null;
  },
  ask_user: ({ card }) => (isText(card) ? { tool: "ask_user", card } : null),
};

const isTool = (tool: unknown): tool is Tool => isText(tool) && Object.hasOwn(CALLS, tool);

function coordinateCallOf(call: unknown): CoordinateCall | null {
  if (typeof call !== "object" || call === null) return null;
  const c = call as Record<string, unknown>;
  return isTool(c.tool) ? CALLS[c.tool](c) : null;
}

function coordinateOf(m: Record<string, unknown>): HostMsg | null {
  const call = coordinateCallOf(m.call);
  return call && typeof m.ask === "number" ? { type: "coordinate", ask: m.ask, call } : null;
}

const isOneOf = <T extends string>(all: readonly T[], v: unknown): v is T => (all as readonly unknown[]).includes(v);

/** Each step's shape as the host posted it, or null when it isn't whole. */
const STEPS: { [D in AppStep["do"]]: (step: Record<string, unknown>) => Extract<AppStep, { do: D }> | null } = {
  click: ({ on, name }) => (typeof on === "number" && isText(name) ? { do: "click", on, name } : null),
  fill: ({ on, name, text }) =>
    typeof on === "number" && isText(name) && isText(text) ? { do: "fill", on, name, text } : null,
  press: ({ key }) => (isText(key) ? { do: "press", key } : null),
  open: ({ address }) => (isText(address) ? { do: "open", address } : null),
  back: () => ({ do: "back" }),
  reload: () => ({ do: "reload" }),
};

/** One of `use_app`'s steps, checked where it comes in; null for anything else. */
export function appStepOf(v: unknown): AppStep | null {
  if (typeof v !== "object" || v === null) return null;
  const step = v as Record<string, unknown>;
  return isText(step.do) && Object.hasOwn(STEPS, step.do) ? STEPS[step.do as AppStep["do"]](step) : null;
}

const APP_CALLS: { [T in AppCall["tool"]]: (call: Record<string, unknown>) => Extract<AppCall, { tool: T }> | null } = {
  look_at_app: ({ show, size, server }) => {
    if (!Array.isArray(show) || !show.every((one) => isOneOf(APP_SIGHTS, one))) return null;
    if ((size !== undefined && !isOneOf(APP_SIZES, size)) || (server !== undefined && !isText(server))) return null;
    return { tool: "look_at_app", show, ...(size && { size }), ...(server !== undefined && { server }) };
  },
  use_app: ({ steps }) => {
    const whole = Array.isArray(steps) ? steps.map(appStepOf).filter((step) => step !== null) : [];
    return Array.isArray(steps) && whole.length === steps.length ? { tool: "use_app", steps: whole } : null;
  },
  start_app: ({ server, command }) =>
    isText(server) && isText(command) ? { tool: "start_app", server, command } : null,
  stop_app: ({ server }) => (isText(server) ? { tool: "stop_app", server } : null),
};

const OTHER_STEPS: {
  [D in OtherAppStep["do"]]: (step: Record<string, unknown>) => Extract<OtherAppStep, { do: D }> | null;
} = {
  click: STEPS.click,
  fill: STEPS.fill,
  press: STEPS.press,
  type: ({ text }) => (isText(text) ? { do: "type", text } : null),
  scroll: ({ on, name, pages }) =>
    typeof on === "number" && isText(name) && typeof pages === "number" ? { do: "scroll", on, name, pages } : null,
};

/** One of `use_other_app`'s steps, checked where it comes in; null for anything else. */
export function otherAppStepOf(v: unknown): OtherAppStep | null {
  if (typeof v !== "object" || v === null) return null;
  const step = v as Record<string, unknown>;
  return isText(step.do) && Object.hasOwn(OTHER_STEPS, step.do)
    ? OTHER_STEPS[step.do as OtherAppStep["do"]](step)
    : null;
}

const OTHER_APP_CALLS: {
  [T in OtherAppCall["tool"]]: (call: Record<string, unknown>) => Extract<OtherAppCall, { tool: T }> | null;
} = {
  find_other_app: ({ what }) => (isText(what) ? { tool: "find_other_app", what } : null),
  open_other_app: ({ id, name, path }) => {
    if (!isText(id) || !isText(name) || (path !== undefined && !isText(path))) return null;
    return { tool: "open_other_app", id, name, ...(path !== undefined && { path }) };
  },
  look_at_other_app: ({ id, name, show }) =>
    isText(id) && isText(name) && Array.isArray(show) && show.every((one) => isOneOf(OTHER_APP_SIGHTS, one))
      ? { tool: "look_at_other_app", id, name, show }
      : null,
  use_other_app: ({ id, name, look, steps }) => {
    const whole = Array.isArray(steps) ? steps.map(otherAppStepOf).filter((step) => step !== null) : [];
    if (!isText(id) || !isText(name) || typeof look !== "number") return null;
    return Array.isArray(steps) && whole.length === steps.length
      ? { tool: "use_other_app", id, name, look, steps: whole }
      : null;
  },
};

export const isOtherAppCall = (call: AppCall | OtherAppCall): call is OtherAppCall =>
  Object.hasOwn(OTHER_APP_CALLS, call.tool);

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;

/** A finding as a session or a file has it; null when it isn't whole. */
export function findingOf(v: unknown): Finding | null {
  if (typeof v !== "object" || v === null) return null;
  const { path, line, text, severity, verified, title, happens, proof, fix } = v as Record<string, unknown>;
  if (!isText(path) || !isCount(line) || !isText(text) || !isOneOf(SEVERITIES, severity)) return null;
  if (typeof verified !== "boolean" || !isText(title) || !isText(happens) || !isText(proof) || !isText(fix))
    return null;
  return { path, line, text, severity, verified, title, happens, proof, fix };
}

function findingsCallOf(call: Record<string, unknown>): FindingsCall | OwnFindingsCall | null {
  const { pull, commit, by, findings } = call;
  if (!isText(by) || !Array.isArray(findings)) return null;
  const whole = findings.map(findingOf).filter((f) => f !== null);
  if (whole.length !== findings.length) return null;
  if (pull === undefined) return { tool: "hand_in_findings", by, findings: whole };
  return isCount(pull) && isText(commit) ? { tool: "hand_in_findings", pull, commit, by, findings: whole } : null;
}

/** An answer to a comment as a session or a file has it; null when it isn't whole. */
export function answerOf(v: unknown): Answer | null {
  if (typeof v !== "object" || v === null) return null;
  const { state, text, changed } = v as Record<string, unknown>;
  if (!isOneOf(ANSWER_STATES, state) || !isText(text) || !Array.isArray(changed)) return null;
  const places = changed.flatMap((at: unknown) => {
    const { path, line } = typeof at === "object" && at !== null ? (at as Record<string, unknown>) : {};
    return isText(path) && isCount(line) ? [{ path, line }] : [];
  });
  return places.length === changed.length ? { state, text, changed: places } : null;
}

function answersCallOf({ answers }: Record<string, unknown>): AnswersCall | null {
  if (!Array.isArray(answers)) return null;
  const whole = answers.flatMap((v: unknown) => {
    const answer = answerOf(v);
    const { comment } = answer ? (v as Record<string, unknown>) : {};
    return answer && isCount(comment) ? [{ ...answer, comment }] : [];
  });
  return whole.length === answers.length ? { tool: "answer_comments", answers: whole } : null;
}

function anyAppCallOf(c: Record<string, unknown>): AnyAppCall | null {
  if (!isText(c.tool)) return null;
  if (c.tool === "hand_in_findings") return findingsCallOf(c);
  if (c.tool === "answer_comments") return answersCallOf(c);
  if (Object.hasOwn(APP_CALLS, c.tool)) return APP_CALLS[c.tool as AppCall["tool"]](c);
  return Object.hasOwn(OTHER_APP_CALLS, c.tool) ? OTHER_APP_CALLS[c.tool as OtherAppCall["tool"]](c) : null;
}

function appCallOf({ ask, call }: Record<string, unknown>): HostMsg | null {
  if (!isText(ask) || typeof call !== "object" || call === null) return null;
  const whole = anyAppCallOf(call as Record<string, unknown>);
  return whole && { type: "app", ask, call: whole };
}

function trustOf(m: Record<string, unknown>): HostMsg | null {
  if (typeof m.cwd !== "string" || typeof m.fingerprint !== "string") return null;
  if (m.remember !== undefined && typeof m.remember !== "boolean") return null;
  const own = m.own === undefined ? undefined : ownTrustOf(m.own);
  if (own === null) return null;
  return {
    type: "trust",
    cwd: m.cwd,
    fingerprint: m.fingerprint,
    ...(m.remember !== undefined ? { remember: m.remember } : {}),
    ...(own !== undefined ? { own } : {}),
  };
}

function ownTrustOf(v: unknown): { cwd: string; fingerprint: string } | null {
  const { cwd, fingerprint } = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  return typeof cwd === "string" && typeof fingerprint === "string" ? { cwd, fingerprint } : null;
}

const CONFIDENCES: readonly unknown[] = ["high", "medium", "low", null];
const SURFACE_SLOTS: readonly unknown[] = ["stage", "inline", "pane"];
const SURFACE_STATUSES: readonly unknown[] = ["sent", "superseded", "cancelled"];

function surfaceChoiceOf(v: unknown): { id: string; title: string } | null {
  if (typeof v !== "object" || v === null) return null;
  const c = v as Record<string, unknown>;
  return typeof c.id === "string" && typeof c.title === "string" ? { id: c.id, title: c.title } : null;
}

function waitingSurfaceOf(v: unknown): WaitingSurface | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Record<string, unknown>;
  if (typeof s.id !== "string" || typeof s.title !== "string" || typeof s.asker !== "string") return null;
  if (!SURFACE_SLOTS.includes(s.slot) || !CONFIDENCES.includes(s.confidence) || typeof s.openedAt !== "number")
    return null;
  if (typeof s.multi !== "boolean") return null;
  if (s.recommended !== null && typeof s.recommended !== "string") return null;
  if (!Array.isArray(s.choices)) return null;
  const choices = s.choices.map(surfaceChoiceOf);
  if (choices.some((c) => c === null)) return null;
  return {
    id: s.id,
    title: s.title,
    slot: s.slot as WaitingSurface["slot"],
    asker: s.asker,
    confidence: s.confidence as WaitingSurface["confidence"],
    recommended: s.recommended,
    choices: choices as { id: string; title: string }[],
    multi: s.multi,
    openedAt: s.openedAt,
  };
}

function surfaceOutcomeOf(v: unknown): SurfaceOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!SURFACE_STATUSES.includes(o.status) || !Array.isArray(o.picks) || !o.picks.every((p) => typeof p === "string")) {
    return null;
  }
  const action = typeof o.action === "string" ? o.action : undefined;
  return action !== undefined
    ? { status: o.status as SurfaceOutcome["status"], picks: o.picks, action }
    : { status: o.status as SurfaceOutcome["status"], picks: o.picks };
}

function surfaceMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "surfaces") {
    if (!Array.isArray(m.surfaces)) return null;
    const surfaces = m.surfaces.map(waitingSurfaceOf);
    return surfaces.every((s) => s !== null) ? { type: "surfaces", surfaces: surfaces as WaitingSurface[] } : null;
  }
  if (m.type === "surface") {
    const surface = waitingSurfaceOf(m.surface);
    return surface ? { type: "surface", surface } : null;
  }
  if (typeof m.id !== "string") return null;
  const outcome = surfaceOutcomeOf(m.outcome);
  return outcome ? { type: "surface-closed", id: m.id, outcome } : { type: "surface-closed", id: m.id };
}

/** A card's outcome, or null when it isn't one. The answer is the session's own, already checked against its card. */
function cardOutcomeOf(v: unknown): CardOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.cancelled === "string") return { cancelled: o.cancelled };
  if (typeof o.answer === "object" && o.answer !== null) return { answer: o.answer as CardAnswer };
  return null;
}

/** A card message: all open cards, one opened, or one closed; null when its fields are wrong. */
function cardMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "cards") return Array.isArray(m.cards) ? { type: "cards", cards: m.cards as Card[] } : null;
  if (m.type === "card")
    return typeof m.card === "object" && m.card !== null ? { type: "card", card: m.card as Card } : null;
  if (typeof m.id !== "string") return null;
  const outcome = cardOutcomeOf(m.outcome);
  return outcome ? { type: "card-closed", id: m.id, outcome } : { type: "card-closed", id: m.id };
}

/** Whether it stands on one line of at most `most` characters. */
const isLine = (v: unknown, most: number): v is string =>
  typeof v === "string" && v.trim() !== "" && v.length <= most && !/[\r\n]/.test(v);

/**
 * A question to the user with its answers; null for one that can't be shown whole. An answer goes out as the user's own
 * message, so none may be a command.
 */
export function asksOf(data: unknown): Asks | null {
  if (typeof data !== "object" || data === null) return null;
  const { question, answers, stuck } = data as Record<string, unknown>;
  if (stuck !== undefined && typeof stuck !== "boolean") return null;
  if (!isLine(question, ASKS.question) || !Array.isArray(answers) || answers.length > ASKS.answers) return null;
  const fits = answers.every((a) => isLine(a, ASKS.answer) && !/^\s*[/!]/.test(a));
  if (!fits || new Set(answers).size !== answers.length) return null;
  return { question, answers, ...(stuck && { stuck }) };
}

/** What a report says, from the tool's input or the host; null when a text is missing, `done` says nothing or `asks` is wrong. */
export function reportOf(data: unknown): Report | null {
  if (typeof data !== "object" || data === null) return null;
  const { done, left, learned, asks: asked } = data as Record<string, unknown>;
  if (!isText(done) || !isText(left) || !isText(learned) || !done.trim()) return null;
  if (asked === undefined) return { done, left, learned };
  const asks = asksOf(asked);
  return asks && { done, left, learned, asks };
}

function reportMsgOf(m: Record<string, unknown>): HostMsg | null {
  const report = reportOf(m);
  return report && { type: "report", ...report };
}

function runningTaskOf(task: unknown): RunningTask[] {
  if (typeof task !== "object" || task === null) return [];
  const { id, kind, description, startedAt, server } = task as Record<string, unknown>;
  if (!isText(id) || !isText(kind) || typeof description !== "string" || typeof startedAt !== "number") return [];
  return [{ id, kind, description, startedAt, ...(server === true && { server }) }];
}

function backgroundOf(sent: unknown): HostMsg | null {
  if (!Array.isArray(sent)) return null;
  const tasks = sent.flatMap(runningTaskOf);
  return tasks.length === sent.length ? { type: "background", tasks } : null;
}

const isSlashCommand = (sent: unknown): sent is SlashCommandInfo => {
  if (typeof sent !== "object" || sent === null) return false;
  const { name, description, argumentHint } = sent as Record<string, unknown>;
  return isText(name) && isText(description) && isText(argumentHint);
};

function commandsOf(sent: unknown): HostMsg | null {
  return Array.isArray(sent) && sent.every(isSlashCommand) ? { type: "commands", commands: sent } : null;
}

function doingOf(call: unknown): HostMsg | null {
  if (call === null) return { type: "doing", call };
  if (typeof call !== "object") return null;
  const { name, description } = call as Record<string, unknown>;
  if (!isText(name)) return null;
  return { type: "doing", call: { name, ...(isText(description) && { description }) } };
}

/** A surface's `$data`: an object, whatever it holds. */
const dataOf = (data: unknown): Record<string, unknown> | null =>
  typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null;

function templateExamplesOf({ shown, others }: Record<string, unknown>): HostMsg | null {
  if (!isText(shown) || !Array.isArray(others)) return null;
  const sets = others.map((set: unknown): TemplateExample | null => {
    const { name, data } = dataOf(set) ?? {};
    const its = dataOf(data);
    return isText(name) && its ? { name, data: its } : null;
  });
  return sets.every((set) => set !== null) ? { type: "template-examples", shown, others: sets } : null;
}

type SimpleHostType = "ready" | "turn" | "idle" | "interrupted" | "work" | "work-done" | "app-stop";
const SIMPLE_HOST_TYPES: ReadonlySet<unknown> = new Set([
  "ready",
  "turn",
  "idle",
  "interrupted",
  "app-stop",
  "work",
  "work-done",
] satisfies SimpleHostType[]);

function phaseDoneOf(ask: unknown): HostMsg | null {
  if (ask === undefined) return { type: "phase-done" };
  return typeof ask === "number" && Number.isFinite(ask) ? { type: "phase-done", ask } : null;
}

/** The messages of one type each, by that type. */
function latestOf(turn: unknown): HostMsg | null {
  if (typeof turn !== "object" || turn === null) return null;
  const { words, failed } = turn as Record<string, unknown>;
  const ok =
    Array.isArray(words) &&
    words.every(
      (w: LatestTurn["words"][number] | null) => (w?.from === "you" || w?.from === "claude") && isText(w.text),
    ) &&
    (failed === undefined || isText(failed));
  return ok ? { type: "latest", turn: turn as LatestTurn } : null;
}

function modeMsgOf(value: unknown): HostMsg | null {
  if (value === null) return { type: "mode", mode: null };
  const mode = PERMISSION_MODES.find((m) => m === value);
  return mode ? { type: "mode", mode } : null;
}

function effortMsgOf(value: unknown): HostMsg | null {
  if (value === null) return { type: "effort", effort: null };
  const effort = EFFORT_LEVELS.find((e) => e === value);
  return effort ? { type: "effort", effort } : null;
}

function queuedOf(count: unknown): HostMsg | null {
  return typeof count === "number" && Number.isInteger(count) && count >= 0 ? { type: "queued", count } : null;
}

function copiedOf(ids: unknown): HostMsg | null {
  const isPair = (pair: unknown): pair is [string, string] =>
    Array.isArray(pair) && pair.length === 2 && pair.every((id) => typeof id === "string");
  return Array.isArray(ids) && ids.every(isPair) ? { type: "copied", ids } : null;
}

const HOST_PARSERS: ReadonlyMap<string, (m: Record<string, unknown>) => HostMsg | null> = new Map([
  ["sent", sentOf],
  [
    "started",
    (m) =>
      Number.isInteger(m.pid) && typeof m.claude === "boolean"
        ? { type: "started", pid: m.pid as number, claude: m.claude }
        : null,
  ],
  ["up", (m) => (typeof m.ok === "boolean" ? { type: "up", ok: m.ok } : null)],
  ["mode", (m) => modeMsgOf(m.mode)],
  ["effort", (m) => effortMsgOf(m.effort)],
  ["queued", (m) => queuedOf(m.count)],
  ["said", (m) => saidMsgOf(m.id)],
  ["withdrawn", (m) => withdrawnOf(m.id)],
  ["failed", failedOf],
  ["rewound", (m) => rewoundOf(m.left, m.removed)],
  ["copied", (m) => copiedOf(m.ids)],
  ["spent", (m) => spentOf(m.usd, m.tokens)],
  ["rate-limits", (m) => rateLimitsOf(m.rateLimits)],
  ["trust", trustOf],
  ["always", alwaysMsgOf],
  ["asked", askedOf],
  ["background", (m) => backgroundOf(m.tasks)],
  ["commands", (m) => commandsOf(m.commands)],
  ["doing", (m) => doingOf(m.call)],
  ["latest", (m) => latestOf(m.turn)],
  ["phase-done", (m) => phaseDoneOf(m.ask)],
  ["feed", feedAskOf],
  ["coordinate", coordinateOf],
  ["app", appCallOf],
  ["report", reportMsgOf],
  [
    "template-draft",
    ({ surface, dsl, edit }) =>
      isText(surface) && isText(dsl)
        ? { type: "template-draft", surface, dsl, ...(typeof edit === "string" && { edit }) }
        : null,
  ],
  ["template-examples", templateExamplesOf],
]);

/** A message from the session host, checked where it enters; null for anything else. */
export function hostMsgOf(data: unknown): HostMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  const t = m.type;
  if (t === "cards" || t === "card" || t === "card-closed") return cardMsgOf(m);
  if (t === "surfaces" || t === "surface" || t === "surface-closed") return surfaceMsgOf(m);
  if (SIMPLE_HOST_TYPES.has(t)) return { type: t as SimpleHostType };
  if (t === "session" || t === "told" || t === "wrote" || t === "begins") return namedOf(t, m.id);
  return (typeof t === "string" && HOST_PARSERS.get(t)?.(m)) || null;
}

/**
 * An answer from the window or main, checked where it enters: its shape only. The session checks the answer against
 * its card, as it does for any tab's.
 */
export function answerMsgOf(data: unknown): AnswerMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "answer" || typeof m.id !== "string" || typeof m.answer !== "object" || m.answer === null) return null;
  return { type: "answer", id: m.id, answer: m.answer as AnswerMsg["answer"] };
}

/** A DSL surface reply from the window or main, checked where it enters; null for anything else. */
export function surfaceReplyMsgOf(data: unknown): SurfaceReplyMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "surface-reply" || typeof m.id !== "string" || typeof m.reply !== "string") return null;
  return { type: "surface-reply", id: m.id, reply: m.reply };
}

/** A live surface action from a tab, checked where it enters; null for anything else. */
export function surfaceActionMsgOf(data: unknown): SurfaceActionMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "surface-action" || typeof m.id !== "string" || typeof m.action !== "string") return null;
  const ui =
    typeof m.ui === "object" && m.ui !== null && !Array.isArray(m.ui) ? (m.ui as Record<string, unknown>) : undefined;
  return {
    type: "surface-action",
    id: m.id,
    action: m.action,
    ...(m.payload !== undefined ? { payload: m.payload } : {}),
    ...(ui ? { ui } : {}),
  };
}

/** A request to read a surface's feeds now, checked where it enters; null for anything else. */
export function surfaceRefreshMsgOf(data: unknown): SurfaceRefreshMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  return m.type === "surface-refresh" && typeof m.id === "string" ? { type: "surface-refresh", id: m.id } : null;
}

/** A feed's value from main, checked where it enters; null for anything else. */
export function feedMsgOf(data: unknown): FeedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, value } = data as Record<string, unknown>;
  if (type !== "feed" || typeof ask !== "number") return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return { type, ask, value: value as FeedMsg["value"] };
}

/** Main's answer to a plan session's `phase_done` call, checked where it enters the host; null for anything else. */
export function phaseDoneReplyMsgOf(data: unknown): PhaseDoneReplyMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, ok, phase, name, file, open } = data as Record<string, unknown>;
  if (type !== "phase-done-reply" || typeof ask !== "number" || !Number.isFinite(ask)) return null;
  if (ok === true) return { type, ask, ok: true };
  if (
    ok === false &&
    typeof phase === "number" &&
    Number.isFinite(phase) &&
    typeof name === "string" &&
    typeof file === "string" &&
    Array.isArray(open) &&
    open.every((item): item is string => typeof item === "string")
  ) {
    return { type, ask, ok: false, phase, name, file, open };
  }
  return null;
}

/** Main's answer to a coordinator, checked where it enters the host; null for anything else. */
export function coordinatedMsgOf(data: unknown): CoordinatedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, value, error } = data as Record<string, unknown>;
  if (type !== "coordinated" || typeof ask !== "number") return null;
  if (typeof error === "string") return { type, ask, error };
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return { type, ask, value: value as Record<string, unknown> };
}

/** Main's answer to a tool for the running app, checked where it enters the host; null for anything else. */
export function appAnsweredMsgOf(data: unknown): AppAnsweredMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, text, picture, error } = data as Record<string, unknown>;
  if (type !== "app-answered" || !isText(ask)) return null;
  if (isText(error)) return { type, ask, error };
  return isText(text) ? { type, ask, text, ...(isText(picture) && { picture }) } : null;
}

/** A coordinator's proposal from main, checked where it enters the host: its shape only, as main made the card. */
export function proposedMsgOf(data: unknown): ProposedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, card } = data as Record<string, unknown>;
  if (type !== "proposed" || typeof ask !== "number" || typeof card !== "object" || card === null) return null;
  const { id, kind } = card as Record<string, unknown>;
  return typeof id === "string" && kind === "proposal" ? { type, ask, card: card as ProposalCard } : null;
}

/** That main started a proposal, checked where it enters the host; null for anything else. */
export function startedMsgOf(data: unknown): StartedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, start } = data as Record<string, unknown>;
  if (type !== "started" || typeof id !== "string" || !Array.isArray(start) || !start.every(isText)) return null;
  return { type, id, start };
}

/** What main has a session know, checked where it enters the host; null for anything else. */
export function contextMsgOf(data: unknown): ContextMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, text, by } = data as Record<string, unknown>;
  if (type !== "context" || typeof id !== "string" || typeof text !== "string") return null;
  if (by === undefined) return { type, id, text };
  // Without who wrote it, it would stand in the chat as the user's.
  const said = saidByOf(by);
  return said && { type, id, text, by: said };
}

function wakeOf(data: unknown): Pick<SaidBy, "wake"> | null {
  if (data === undefined) return {};
  if (typeof data !== "object" || data === null) return null;
  const { at, headline, more, sent, closedAt } = data as Record<string, unknown>;
  if (typeof at !== "number" || typeof headline !== "string" || typeof more !== "number") return null;
  const times = {
    ...(typeof sent === "number" ? { sent } : {}),
    ...(typeof closedAt === "number" ? { closedAt } : {}),
  };
  return { wake: { at, headline, more, ...times } };
}

function homeOf(data: unknown): Pick<SaidBy, "home"> | null {
  if (data === undefined) return {};
  if (typeof data !== "object" || data === null) return null;
  const { at, from, commits, files } = data as Record<string, unknown>;
  const isHome = typeof from === "string" && [at, commits, files].every((one) => typeof one === "number");
  return isHome ? { home: { at, from, commits, files } as CameHome } : null;
}

function againOf(data: unknown): Pick<SaidBy, "again"> | null {
  if (data === undefined) return {};
  if (typeof data !== "object" || data === null) return null;
  const { at, error, tries, left, cut } = data as Record<string, unknown>;
  if (typeof at !== "number") return null;
  return {
    again: {
      at,
      ...(typeof error === "string" ? { error } : {}),
      ...(typeof tries === "number" ? { tries } : {}),
      ...(typeof left === "string" ? { left } : {}),
      ...(cut === true ? { cut } : {}),
    },
  };
}

function underOf(word: unknown, rule: unknown): Pick<SaidBy, "word" | "rule"> | null {
  if (!isText(word)) return null;
  return rule === true ? { word, rule } : { word };
}

/** Who wrote a message, from main or from the file that keeps it; null for anything else. */
export function saidByOf(data: unknown): SaidBy | null {
  if (typeof data !== "object" || data === null) return null;
  const { who, label, word, ...more } = data as Record<string, unknown>;
  if ((who !== "coordinator" && who !== "moonvane") || typeof label !== "string") return null;
  if (word !== undefined) {
    const under = underOf(word, more.rule);
    return under && { who, label, ...under };
  }
  if (more.answered !== undefined)
    return typeof more.answered === "number" ? { who, label, answered: more.answered } : null;
  if (more.takenBack !== undefined)
    return typeof more.takenBack === "number" ? { who, label, takenBack: more.takenBack } : null;
  const [wake, again, home] = [wakeOf(more.wake), againOf(more.again), homeOf(more.home)];
  return wake && again && home ? { who, label, ...wake, ...again, ...home } : null;
}

/** What main says to a session, checked where it enters the host; null for anything else. */
export function sayMsgOf(data: unknown): SayMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, text, by, id, images } = data as Record<string, unknown>;
  const said = saidByOf(by);
  const carried = imagesOf(images);
  if (type !== "say" || typeof text !== "string" || !said || !carried || (id !== undefined && !isText(id))) return null;
  return { type, text, by: said, ...(id === undefined ? {} : { id }), ...carried };
}

/** What the user wrote on a phone, checked where it enters the host; null for anything else. */
export function writeMsgOf(data: unknown): WriteMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, text } = data as Record<string, unknown>;
  return type === "write" && isText(id) && typeof text === "string" ? { type, id, text } : null;
}

/** Whether main follows the last turn, checked where it enters the host; null for anything else. */
export function followMsgOf(data: unknown): FollowMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, on } = data as Record<string, unknown>;
  return type === "follow" && typeof on === "boolean" ? { type, on } : null;
}

/** The stop key's word, checked where it enters the host; null for anything else. */
export function stopTurnMsgOf(data: unknown): StopTurnMsg | null {
  if (typeof data !== "object" || data === null || !("type" in data) || data.type !== "stop-turn") return null;
  return { type: "stop-turn", ...("beside" in data && data.beside === true && { beside: true }) };
}

/** The folders the user trusts for good (and for the current plan), checked where it enters the host; null for anything else. */
export function trustedMsgOf(data: unknown): TrustedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, folders, planFolders } = data as Record<string, unknown>;
  if (type !== "trusted" || typeof folders !== "object" || folders === null || Array.isArray(folders)) return null;
  const all = Object.entries(folders);
  if (!all.every((one): one is [string, string] => isText(one[1]))) return null;
  if (planFolders === undefined) return { type, folders: Object.fromEntries(all) };
  if (typeof planFolders !== "object" || planFolders === null || Array.isArray(planFolders)) return null;
  const planEntries = Object.entries(planFolders);
  if (!planEntries.every((one): one is [string, string] => isText(one[1]))) return null;
  return { type, folders: Object.fromEntries(all), planFolders: Object.fromEntries(planEntries) };
}

const isKind = (v: unknown): v is Kind =>
  typeof v === "object" && v !== null && "key" in v && "text" in v && isText(v.key) && typeof v.text === "string";

/** Kinds of call, checked where they enter a process; null when one isn't. */
export const kindsIn = (v: unknown): Kind[] | null =>
  Array.isArray(v) && v.every(isKind) ? v.map(({ key, text }) => ({ key, text })) : null;

/** What the user allowed for good, checked where it enters the host or main; null for anything else. */
export function alwaysMsgOf(data: unknown): AlwaysMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, kinds: said, untilQuit, inFolder } = data as Record<string, unknown>;
  const kinds = type === "always" ? kindsIn(said) : null;
  if (!kinds) return null;
  return { type: "always", kinds, ...(untilQuit === true && { untilQuit }), ...(inFolder === true && { inFolder }) };
}

/** Whether drawings with code are on, checked where it enters the host; null for anything else. */
export function codeDrawingsMsgOf(data: unknown): CodeDrawingsMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, on } = data as Record<string, unknown>;
  return type === "code-drawings" && typeof on === "boolean" ? { type, on } : null;
}

/** The template draft's source as the user has it, checked where it enters the host; null for anything else. */
export function templateDraftEditedMsgOf(data: unknown): TemplateDraftEditedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, dsl, edit } = data as Record<string, unknown>;
  return type === "template-draft-edited" && isText(dsl) && isText(edit) ? { type, dsl, edit } : null;
}

/** The folders a session may work in too, checked where they enter the host; null for anything else. */
export function foldersMsgOf(data: unknown): FoldersMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, folders } = data as Record<string, unknown>;
  return type === "folders" && Array.isArray(folders) && folders.every(isText) ? { type, folders } : null;
}

/** What was picked after Claude Code had started, checked where it enters the host; null for anything else. */
export function startsWithMsgOf(data: unknown): StartsWithMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, mode, model } = data as Record<string, unknown>;
  const known = PERMISSION_MODES.find((m) => m === mode);
  if (type !== "starts-with" || (mode !== undefined && !known) || (model !== undefined && !isText(model))) return null;
  return { type, ...(known && { mode: known }), ...(model !== undefined && { model }) };
}

/** What main takes back of what it said, checked where it enters the host; null for anything else. */
export function unsayMsgOf(data: unknown): UnsayMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, instead: next, stop } = data as Record<string, unknown>;
  const instead = sayMsgOf(next);
  if (type !== "unsay" || typeof id !== "string" || !instead) return null;
  return { type, id, instead, ...(stop === true ? { stop } : {}) };
}

/**
 * What Claude Code signs in with: the subscription token MoonVane has, or the login Claude Code keeps itself, which
 * MoonVane never reads. `noProfiles` is the empty folder it then looks in for Anthropic's other saved logins.
 */
export type SignIn = { token: string } | { noProfiles: string };

/** Checked in each child process. An empty `noProfiles` would have Claude Code look in the usual place. */
export function isSignIn(data: unknown): data is SignIn {
  if (typeof data !== "object" || data === null) return false;
  const { token, noProfiles } = data as Record<string, unknown>;
  return noProfiles === undefined
    ? typeof token === "string"
    : token === undefined && isText(noProfiles) && noProfiles !== "";
}

/** A control message from main to the shared session pool, checked where it enters vc; null for anything else. */
export function poolMainMsgOf(data: unknown): PoolMainMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (typeof m.id !== "string") return null;
  if (m.type === "stop") return { type: "stop", id: m.id };
  if (
    m.type === "spawn" &&
    typeof m.cwd === "string" &&
    Array.isArray(m.args) &&
    m.args.every((a) => typeof a === "string") &&
    typeof m.trusted === "string" &&
    (m.planTrusted === undefined || typeof m.planTrusted === "string") &&
    (m.signIn === undefined || isSignIn(m.signIn))
  ) {
    return {
      type: "spawn",
      id: m.id,
      cwd: m.cwd,
      args: m.args,
      trusted: m.trusted,
      ...(m.planTrusted !== undefined ? { planTrusted: m.planTrusted } : {}),
      ...(m.signIn !== undefined ? { signIn: m.signIn } : {}),
    };
  }
  return null;
}

/** A control message from the shared session pool, checked where it enters main; null for anything else. */
export function poolHostMsgOf(data: unknown): PoolHostMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (typeof m.id !== "string") return null;
  if (m.type === "log" && (m.stream === "stdout" || m.stream === "stderr") && typeof m.text === "string") {
    return { type: "log", id: m.id, stream: m.stream, text: m.text };
  }
  if (m.type === "exit" && typeof m.code === "number" && Number.isFinite(m.code)) {
    return { type: "exit", id: m.id, code: m.code };
  }
  return null;
}

/** One step of a subagent's work: a tool call with its status, or text it wrote. */
export type SubagentStep =
  | { kind: "tool"; id: string; name: string; detail: string; status: "running" | "done" | "error" }
  | { kind: "text"; text: string };

export type SubagentStatus = "running" | "completed" | "failed" | "stopped";

/** A subagent (Agent tool) of this session, from the SDK's task events and its forwarded messages. */
export type SubagentInfo = {
  /** The SDK's task_id. */
  id: string;
  /** The main thread's Agent tool call that started it; null when the SDK did not say. */
  toolUseId: string | null;
  /** task_id of the subagent that started this one; null when the main thread did. */
  parentId: string | null;
  description: string;
  /** subagent_type, e.g. Explore or general-purpose. */
  agentType: string | null;
  /** The `name` its Agent call gave it, if any: SendMessage reaches it by that name from the thread that started it. */
  name?: string;
  prompt: string | null;
  status: SubagentStatus;
  background: boolean;
  startedAt: number;
  endedAt: number | null;
  tokens: number | null;
  toolUses: number;
  /** The SDK's summary when it ended, or the reason it failed. */
  summary: string | null;
  /** The Agent tool's result as the main thread got it (foreground subagents). */
  result: string | null;
  /** Newest last; the oldest drop off past SUBAGENT_STEPS. */
  steps: SubagentStep[];
  /** Steps dropped off the front. */
  droppedSteps: number;
};

/** Steps kept per subagent; the viewer says how many older ones it no longer has. */
export const SUBAGENT_STEPS = 300;

/** A pasted image: base64 bytes, no data: prefix. */
export type ImageInput = { mimeType: string; data: string };

/** An AskUserQuestion option's preview frame: sandboxed with no permissions at all. */
export const PREVIEW_SANDBOX = "";

/** Question previews: no scripts, no network, inline styles and data: images only. */
export function previewDoc(html: string): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">" +
    "<style>body{margin:0;padding:8px;font:12px system-ui,sans-serif;background:#fff;color:#1d1d1f}</style>" +
    `</head><body>${html}</body></html>`
  );
}

/** The most characters a standing rule may have, and what a coordinator suggests as one: it is one case, not a page of them. */
export const RULE_CHARS = 200;

/** The image types Claude takes. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
/** The most characters one message may have; a longer one is refused. */
export const MESSAGE_CHARS = 20_000;
/** What one message may carry in pasted images; the page checks before sending, the session again on arrival. */
export const IMAGE_CAPS = {
  /** Pasted images per message. */
  images: 4,
  /** Base64 characters per image: about 3.75 MB of bytes, under the API's 5 MB image limit. */
  imageChars: 5_000_000,
  /** Base64 characters of all images in one message, so the frame stays under the socket's 10 MB payload. */
  imagesTotalChars: 9_000_000,
} as const;

/** Metadata flag on the system messages that carry a notice (a turn's error, token rejected, ...). */
export const NOTICE_FLAG = "vcNotice";
/** Metadata flag on the system message that carries a `! <cmd>` result (a BashResult under the flag). */
export const BASH_FLAG = "vcBash";
/** Metadata flag on a user message: how the turn it started went (a TurnInfo under the flag). */
export const TURN_FLAG = "mvTurn";
/**
 * A turn's times, in ms since the epoch. `endedAt` and `end` are missing while it runs. When Claude Code goes on by
 * itself after the end (a background task finished), `startedAt` moves, so the idle time between never counts.
 * `error` is the text of what broke the turn, which may be empty. It is missing when the session broke, not the turn:
 * Claude Code is gone, or the token was refused. `tries`: how often Claude Code sent the request that broke it, when
 * that was more than once. `answered`: Claude finished an answer in it, whatever came after.
 * `stored`: it was read from a stored session, so what happened to the files since isn't known.
 * `cut`: MoonVane closed in the middle of it, which the stored session doesn't say; the window adds it.
 */
export type TurnInfo = {
  startedAt: number;
  endedAt?: number;
  end?: TurnEnd;
  error?: string;
  tries?: number;
  answered?: true;
  stored?: true;
  cut?: CutBy;
  compacting?: Compacting;
};
export type TurnEnd = "done" | "stopped" | "error";
/** How MoonVane closed in the middle of a turn: you quit it, or it ended without a quit, as in a crash. */
export type CutBy = "quit" | "crash";
/** What Claude Code gets, and keeps as the call's result, for a call whose approval still waited when the user stopped the turn. */
export const STOPPED_WAITING = "The user stopped the turn.";
/** The same for an approval, a question or a surface that still waited when the user sent a message instead of answering. */
export const WROTE_INSTEAD =
  "The user closed this without allowing or answering it, and wrote a message instead. Go by that message.";
/** Metadata flag on a user message sent into a running turn: it belongs to that turn. */
export const STEERED_FLAG = "mvSteered";
/** Metadata flag on a user message that MoonVane sent in the user's place: who wrote it (a SaidBy under the flag). */
export const SAID_FLAG = "mvSaid";
/** Metadata flag on the system message that carries the summary Claude goes on from after a compact (a CompactInfo under the flag). */
export const COMPACT_FLAG = "mvCompact";
/** A part of a removed turn, in ms since the epoch; `to` is null for one that ended the conversation. */
export type RemovedSpan = { from: number; to: number | null };
export type RemovedTurn = { said: string[]; spans: RemovedSpan[] };
/** Metadata flag on the system message that stands where a turn was removed, until something is said after it. */
export const REMOVED_FLAG = "mvRemoved";
/** When it was compacted, in ms since the epoch, and the tokens the conversation held before and after; each where it is known. */
export type CompactInfo = { at?: number; before?: number; after?: number };
/** Claude Code sums up the conversation in the turn that runs: `asked` by your `/compact`, else by itself. `tokens`: how many it holds. */
export type Compacting = { asked: boolean; tokens?: number };
/** Whether a message of yours has Claude Code compact the conversation, perhaps with what to keep. */
export const asksToCompact = (text: string): boolean => /^\/compact(\s|$)/.test(text);
export type BashResult = { command: string; output: string; exitCode: number | null; timedOut: boolean };

/** Permission modes a session starts in or switches to; bypassPermissions and dontAsk are left out on purpose. */
export const PERMISSION_MODES = ["default", "acceptEdits", "plan", "auto"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];
/** Why a read-only session refuses a change of mode or a `! <cmd>` run (decision 0050). */
export const READ_ONLY_REASON = "Read-only: a teammate's pull request";
/** Why a coordinator refuses a change of mode (decision 0071). */
export const COORDINATOR_REASON = "A coordinator has no tool to ask you about, so it has no mode.";
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

/** Agent backends MoonVane can run a session on. */
export const PROVIDER_IDS = ["claude", "antigravity"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** What a provider backend supports, advertised on `hello` so the UI gates unavailable features cleanly. */
export type ProviderCapabilities = {
  /** Mid-turn message steering (`steer()`). */
  steer: boolean;
  /** Mid-turn / side questions (`aside()`). */
  aside: boolean;
  /** Forking or rewinding a conversation to an earlier message. */
  rewind: boolean;
  /** Removing a single turn from the conversation. */
  removeTurn: boolean;
  /** Effort level selector in the session menu. */
  effort: boolean;
  /** Context window breakdown meter (`refreshContext()`). */
  contextParts: boolean;
  /** Live subscription rate-limit usage bars. */
  rateLimits: boolean;
  /** Pre/Post compaction lifecycle hooks (`askCompact`). */
  compactHooks: boolean;
  /** Stopping individual subagents (`stopTask()`). */
  perTaskStop: boolean;
  /** Live MCP server inspection/retry/OAuth UI (`agent.mcp`). */
  mcpManagement: boolean;
  /** Adding extra working folders to a live session (`additionalDirectories`). */
  extraFolders: boolean;
  /** Handing the session back to a terminal CLI (`claude --resume`). */
  backToCli: boolean;
};

export const CLAUDE_CAPABILITIES: ProviderCapabilities = {
  steer: true,
  aside: true,
  rewind: true,
  removeTurn: true,
  effort: true,
  contextParts: true,
  rateLimits: true,
  compactHooks: true,
  perTaskStop: true,
  mcpManagement: true,
  extraFolders: true,
  backToCli: true,
};

export const ANTIGRAVITY_CAPABILITIES: ProviderCapabilities = {
  steer: false,
  aside: false,
  rewind: false,
  removeTurn: false,
  effort: false,
  contextParts: false,
  rateLimits: false,
  compactHooks: false,
  perTaskStop: false,
  mcpManagement: false,
  extraFolders: false,
  backToCli: false,
};

export function capabilitiesFor(provider: ProviderId): ProviderCapabilities {
  return provider === "antigravity" ? ANTIGRAVITY_CAPABILITIES : CLAUDE_CAPABILITIES;
}

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value);
}

/** A model the session can switch to, from the SDK's supportedModels(). */
export type ModelOption = {
  value: string;
  displayName: string;
  description: string;
  resolvedModel: string | null;
  efforts: EffortLevel[];
  /** Claude Code keeps it out of its own short list, as it does the models a newer one replaced. */
  older?: true;
};

/** A plan rate-limit window (claude.ai subscription), from the SDK's rate_limit_event. */
export type RateLimit = {
  window: string;
  utilization: number | null;
  resetsAt: number | null;
  status: "allowed" | "allowed_warning" | "rejected";
  /** The window may be used up, and the session goes on with extra usage that is paid for. */
  overage?: true;
};

/**
 * What fills the context window, by Claude Code's own count. `loaded` is there before you write: `id` is Claude Code's
 * name for the part, absent from an older one, `name` its English words, and `about` how many or which they are. The
 * shares of the conversation are estimates that needn't add up to its `tokens`.
 */
export type ContextParts = {
  loaded: { id: string | null; name: string; tokens: number; about: string | null }[];
  conversation: {
    tokens: number;
    claude: number;
    yours: number;
    results: number;
    /** What each tool gave back. */
    tools: { name: string; tokens: number }[];
  };
};

/** Session usage for the top-bar meter. Costs are the SDK's API-price estimates, not a bill. */
export type UsageInfo = {
  model: string | null;
  /**
   * How full the context window is, from getContextUsage. `autoCompact`: the tokens at which Claude Code compacts on its
   * own, or null when auto-compact is off or the CLI doesn't say. `parts` says why when the latest reading failed; the
   * rest is then the one before it.
   */
  context: {
    tokens: number;
    max: number;
    percent: number;
    autoCompact: number | null;
    parts: ContextParts | { error: string };
  } | null;
  costUsd: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  turns: number;
  lastTurnMs: number | null;
  /** Latest reading per window (five_hour, seven_day, ...). */
  rateLimits: RateLimit[];
};

export const EMPTY_USAGE: UsageInfo = {
  model: null,
  context: null,
  costUsd: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  turns: 0,
  lastTurnMs: null,
  rateLimits: [],
};

/** A slash command or skill the session offers, for the composer's `/` menu. */
export type SlashCommandInfo = { name: string; description: string; argumentHint: string };

/** A past Claude Code session from its stored transcript. */
export type StoredSession = {
  sessionId: string;
  title: string;
  /** What it was first told, cut short and on one line; none for a session Claude Code has no prompt of. */
  firstPrompt?: string;
  cwd: string;
  lastModified: number;
  gitBranch: string | null;
  /** Session provider; absent for Claude Code sessions. */
  provider?: ProviderId;
};

/**
 * A folder Claude Code worked in: its path, its last part as the name, when it was last used (ms), and how many of
 * Claude Code's sessions it has.
 */
export type RecentFolder = { path: string; name: string; lastUsed: number; sessions: number };

/** One message of a past session's preview, as plain text. */
export type PreviewLine = {
  role: "user" | "assistant";
  text: string;
  /** Who wrote it, when it stands as the user's but isn't. */
  by?: SaidBy;
};

/** History's preview of a past session: the message it started with, and the last ones after it. */
export type SessionPreview = { first: string | null; recent: PreviewLine[] };

/** What was said in a session around something it asked: your message and Claude's words before it, and Claude's next words. */
export type AskAround = { before: PreviewLine[]; after: PreviewLine[] };

/** A past session whose conversation mentions the searched words, with the words in context. */
export type SessionMatch = { sessionId: string; snippet: string };

/** Shortest query the content search runs for; shorter ones match almost every session. */
export const SEARCH_MIN = 2;

/** What Claude suggests a comment with in a read-only session; the window shows each call as a draft (decision 0052). */
export const SUGGEST_COMMENT_TOOL = "mcp__moonvane_review__suggest_comment";

/** A question on the side with its answer, sent along with the next one so Claude knows what "it" is. */
export type Aside = { question: string; response: string };
