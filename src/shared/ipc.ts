// MoonVane: what the preload gives the page (`window.moonvane`). Types only: the sandboxed preload is CommonJS and can
// import nothing at run time, so the channel names are written in preload.cts and main.ts alike.

import type {
  Builds,
  CriteriaCheck,
  Definitions,
  DevOpsSignIn,
  DevOpsState,
  Discussions,
  Drop,
  Dropped,
  Edit,
  FixState,
  Follow,
  FoundItem,
  Give,
  Inbox,
  InboxRepo,
  ItemHistory,
  Kept,
  KnownItem,
  KnownSprint,
  LinkAsk,
  Linkable,
  Linked,
  Made,
  MergeAsk,
  MergeState,
  Move,
  Moved,
  NewComment,
  NewTasks,
  PostAt,
  PostComment,
  PostOutcome,
  PostReply,
  PostSettle,
  PostVote,
  Pull,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
  ReplyDraft,
  ReplyTo,
  SearchRead,
  Sent,
  SentReview,
  SetAside,
  SprintChoice,
  SprintRead,
  SprintSize,
  StandUp,
  StateChoice,
  Summary,
  TaskSuggestion,
  Team,
  TeamChoices,
  Teammate,
  ThreadSuggestion,
  Unsent,
  ViewedFile,
  Waits,
  Work,
  WorkItemDetails,
  WorkItemKey,
  WorkItemRow,
  WorkSearch,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff, HandoffOutline, Hunk, StoredSurfaceDecision } from "@moonvane/core";
import type { Asked } from "@moonvane/core/host-line";
import type { PlanDraft } from "@moonvane/core/plan";
import type { PlanChange } from "@moonvane/core/plan-draft";
import type {
  AnswerMsg,
  AppSize,
  AskAround,
  EffortLevel,
  ImageInput,
  Kind,
  Noted,
  PermissionMode,
  ProviderId,
  RecentFolder,
  SessionMatch,
  SessionPreview,
  StoredSession,
  SurfaceReplyMsg,
} from "@moonvane/core/protocol";
import type { DslNode, JsonObject } from "@moonvane/dsl";
import type {
  FoundIssues,
  GitHubMergeAsk,
  GitHubMergeState,
  GitHubState,
  Repositories,
  Repository,
  Verdict,
} from "@moonvane/github/protocol";
import type {
  BuildCause,
  PipelineRun,
  PipelineRunAsk,
  RunDetails,
  RunKey,
  RunLog,
  RunnablePipeline,
  TriggeredRun,
} from "@moonvane/pulls/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { AppError } from "../main/app/error-banner.js";
import type { HomeAnswer, HomeAsk } from "../main/cloud/cloud-home.js";
import type { CloudRow } from "../main/cloud/cloud-sessions.js";
import type { CloudWork } from "../main/cloud/cloud-watch.js";
import type { Apart, WorktreeBase, WorktreeEnd } from "../main/coordinator/worktrees.js";

export type { WorktreeBase };

import type { FeedbackReport, FeedbackSent } from "../main/feedback/feedback.js";
import type { PhaseNext, WrittenHandoff } from "../main/plans/handoffs.js";
import type { PhaseDone } from "../main/plans/phase-checks.js";
import type { OpenPlan, PastPlan, PlanView, StopPhaseResult } from "../main/plans/plans.js";
import type { PhaseEnding } from "../main/plans/saved-plans.js";
import type { FollowAnswer, ItemFollow } from "../main/pulls/follows.js";
import type { SessionPull, SessionPullOpened } from "../main/pulls/session-pull.js";
import type { PageAsk, ServerState } from "../main/server/server-sessions.js";
import type { FolderFiles } from "../main/sessions/folder-files.js";
import type { AskedScope, ChangedFile } from "../main/sessions/review.js";
import type { SessionFolder, WorksIn } from "../main/sessions/session-folder.js";
import type { SessionInfo, SessionItem } from "../main/sessions/sessions.js";
import type { SetupCheck } from "../main/sessions/setup-checks.js";
import type { DaySpend } from "../main/sessions/spend.js";
import type { ClaudeDefaults, ProjectOverrides, RuleList } from "../main/settings/claude-settings.js";
import type { ClaudeAccountState } from "../main/settings/claude-token.js";
import type { SetupTool, SetupTools } from "../main/setup/tools.js";
import type { AppPage, AppPlace, AppServers } from "./app-pane.js";
import type { Entry, PastAsk, Sending } from "./cards.js";
import type { PullText } from "./cloud-pull-text.js";
import type { AtWork, DecidedBy, ItsTurn } from "./decided.js";
import type { ShortcutId } from "./default-keys.js";
import type { EarlyAsk, EarlyStart } from "./early-start.js";
import type { ReviewReports } from "./findings.js";
import type { KeyMap, VimKeys } from "./key-map.js";
import type { Landing, Shown } from "./landing.js";
import type { Limits } from "./limits.js";
import type { NewerBuild } from "./newer-build.js";
import type { FolderNotes } from "./notes.js";
import type { OtherAppShown } from "./other-app.js";
import type { ServerScope } from "./pasted-server.js";
import type { PerformanceBridge } from "./performance.js";
import type { PhoneState } from "./phone.js";
import type { Place } from "./place.js";
import type { QuitBridge } from "./quitting.js";
import type { ReviewSkill, ReviewSkills } from "./review-skills.js";
import type { FilesSince } from "./rewind-files.js";
import type { Rules } from "./rules.js";
import type { ScheduleAsk, Schedules, TrustAsk } from "./schedule.js";
import type { SentComment } from "./sent-comments.js";
import type { CodeLook, OpenAt, QueueOrder, Settings, SprintLook, WorkingSpinner, Zoom } from "./settings.js";
import type { Switch } from "./switches.js";
import type { DraftDrawn, SaveAs, ShelfRef, Shelves, TemplateDraft, TemplateRef } from "./templates.js";
import type { Terminal, TerminalSize, ViewWord } from "./terminal.js";
import type { TourMarks } from "./tour-marks.js";
import type { Group, Target, Workspace } from "./workspaces.js";

/** How a drawing with code came to its end without the user or Claude ending it. */
export type DrawingEnd = "memory" | "busy" | "slow" | "frame" | "crashed" | { left: string };

/** A step through where the window has been. */
export type Way = "back" | "forward";

/** The Needs you queue across sessions (plan step 4), for the window's queue view and ⌘J. */
export type NeedsYouBridge = {
  /**
   * Calls `fn` now, then after each change, until the returned function is called: all that waits on you, in Needs
   * you's order, the answered cards in the outbox, and Settings' selected queue order.
   */
  onQueue(fn: (waiting: Entry[], sending: Sending[], order?: QueueOrder) => void): () => void;
  /** Answers a card or blocking surface in its session now; false when already gone. */
  answer(sessionId: string, msg: AnswerMsg | SurfaceReplyMsg): Promise<boolean>;
  /**
   * Puts an answer or surface reply in main's outbox for Settings' Undo window and says how long it waits, in ms
   * (0: it left at once); null when it no longer waits.
   */
  hold(sessionId: string, msg: AnswerMsg | SurfaceReplyMsg): Promise<number | null>;
  /** Takes an answer back out of the outbox; false when it has left already. */
  undo(cardId: string): Promise<boolean>;
  /** Sends a held answer now instead of when the Undo window ends; nothing when it isn't held any more. */
  send(sessionId: string, cardId: string): Promise<void>;
  /**
   * Calls `fn` once main has brought the window forward from another app: on ⌥⌘J (`null`), or to open one card or
   * review session by its id (from the menu bar, or a notification that can't answer). Returns its unsubscribe.
   */
  onJump(fn: (id: string | null) => void): () => void;
  /** Calls `fn` when a card starts waiting and Settings' Sound asks for a chime. Returns its unsubscribe. */
  onChime(fn: () => void): () => void;
  /** From the menu-bar panel: brings the window forward on Needs you, or on the card or review session `id`. */
  open(id: string | null): Promise<void>;
  /** Calls `fn` now, then after each change, with the asks that left the queue, newest first (the Earlier list). */
  onEarlier(fn: (asks: PastAsk[]) => void): () => void;
};

/** Who edited a file in a folder that sessions share: this session, and the names of the others. Nobody: a command, or you. */
export type Editors = { self: boolean; others: string[] };

/** A file a session's Review shows, with who edited it where other sessions work in its folder too (SS7). */
export type SessionDiff = FileDiff & { editors?: Editors };

/** What Claude changed in a session, for the Review tab (plan step 6). */
export type ReviewBridge = {
  /** The session's changes in `scope`; rejects with git's message, for a folder outside git say. */
  diff(sessionId: string, scope: AskedScope): Promise<SessionDiff[]>;
  /** The files the session has changed since it started, for a mockup's Review changes; rejects as `diff` does. */
  changed(sessionId: string): Promise<ChangedFile[]>;
  /** How many files have changed since `diff` last read the session's folder. */
  newer(sessionId: string): Promise<number>;
  /**
   * The user sent a review: Since my review starts from the folder as it is now, and the session keeps the comments
   * changes were asked for with, for Claude's answers. None when they approved.
   */
  reviewed(sessionId: string, sent: SentComment[]): Promise<void>;
  /** The user is done with comment `n` of theirs. */
  settle(sessionId: string, n: number): Promise<void>;
  /** The review skills a session on the same folder has, the one used last there first (RV6); none for one that changes nothing. */
  skills(sessionId: string): Promise<ReviewSkill[]>;
  /** Starts a review skill on the session's changes, as a session beside it, and answers with that one's id. */
  startSkill(sessionId: string, name: string): Promise<string>;
  /** Ticks or unticks the `n`th finding of skill `by`, from 0: whether Claude is to fix it. `text` is what it
   * is told then, where you changed that. */
  tick(sessionId: string, by: string, n: number, ticked: boolean, text?: string): Promise<void>;
  /** The user sent or discarded what skill `by` found. */
  over(sessionId: string, by: string): Promise<void>;
  /** The blob id of each file as `diff` last read the folder, by its path from the repository's root; null for one not there. */
  blobs(sessionId: string, paths: string[]): Promise<(string | null)[]>;
  /** A file's lines by its blob id (`FileDiff.blob`), for "show more lines". */
  lines(sessionId: string, blob: string): Promise<string[]>;
  /** A changed picture's bytes in base64, by its blob id now or before (`FileDiff.blob`, `oldBlob`). */
  image(sessionId: string, blob: string): Promise<string>;
  /** Takes one hunk of the session's changes back out of `path`; rejects when the file no longer matches it. */
  revert(sessionId: string, path: string, hunk: Hunk): Promise<void>;
  /**
   * Writes the user's own edit into `path`: in `hunk` the lines as the user read them are `del` and theirs are `add`.
   * Rejects when the file isn't what they read any more.
   */
  edit(sessionId: string, path: string, hunk: Hunk): Promise<void>;
  /**
   * The files that changed since the user's message `messageId`, for Rewind; null when MoonVane doesn't have them from
   * then. Rejects as `diff` does.
   */
  sinceMessage(sessionId: string, messageId: string): Promise<FilesSince | null>;
  /**
   * Puts `paths` back as they were at that message, a renamed file by both of its names. Rejects, and changes nothing,
   * when one of them changed since `seen` was read.
   */
  putBack(sessionId: string, messageId: string, paths: string[], seen: string): Promise<void>;
  /** Opens `path` in the session's folder in Antigravity, at `line` (null: the top); rejects for a path outside it. */
  open(sessionId: string, path: string, line: number | null): Promise<void>;
  /** The same for a path as Review's changes and Claude's answers have it: from the repository's root. */
  openChange(sessionId: string, path: string, line: number | null): Promise<void>;
  /** Your drafts changed: writes the page's storage to disk, which else comes seconds later, after a crash too late. */
  draftsKept(): Promise<void>;
};

/** Handoffs between phases (plan M4). */
export type HandoffBridge = {
  /**
   * Writes a handoff from a session: a read-only fork of it fills the outline, main adds its checks and saves the file
   * in the repository's `docs/handoffs/`. Resolves with the handoff as saved; rejects with why when the fork fails.
   */
  write(sessionId: string): Promise<WrittenHandoff>;
  /** Saves the sheet's edits over the outline of a handoff `write` made; its checks stay MoonVane's. */
  save(file: string, outline: HandoffOutline): Promise<WrittenHandoff>;
  /**
   * Start (HO1d): a fresh session in the folder of the session that wrote the handoff `file`, in `mode` and on `model`
   * or the user's own, linked to the handoff. Resolves with its id and the first message to send it.
   */
  start(file: string, mode?: PermissionMode, model?: string): Promise<{ id: string; message: string }>;
  /** A session's banner's Open (HO1d) or Edit (PL15): a handoff main wrote or started from; `live` refreshes uncommitted count. */
  read(file: string, live?: boolean): Promise<WrittenHandoff>;
  /**
   * Ask phase N (HO3c): asks a fork of the Claude Code session `from` one question, leaving that session as it was;
   * resolves with its answer. The folder is read from the session's own transcript.
   */
  ask(from: string, question: string): Promise<string>;
};

/**
 * A past session in History: Claude Code's record of it, how many screens and decisions it has, the root of the
 * repository its folder is in (`repositoryOf`) and the place that is in, null when nobody knows. `review` is on a
 * review session: `where` is `repository @ branch` of its pull request, or why there is none.
 */
export type PastSession = StoredSession & {
  screens: number;
  decisions: number;
  repository: string;
  place: Place | null;
  review?: { where: string };
};

/** What was said in a session, and the checklist Claude kept in it. `problem` is why part of that can't be shown. */
export type PastConversation = { messages: UIMessage[]; checklist: Noted[]; problem: string | null };

/** An image Claude names in a session: where it is, what is in it as a data URL, and when it was last changed (ms). */
export type NamedImage = { file: string; src: string; changedAt: number };

/** A screen or DSL surface shown in a past session: its name/title, timestamp (ms), and optional replay snapshot. */
export type PastScreen = {
  sessionId: string;
  file: string;
  at: number;
  surfaceId?: string;
  status?: string;
  dsl?: string;
  surface?: DslNode;
  data?: JsonObject;
  picks?: string[];
  replyDsl?: string;
};

/** A surface a past session's user answered: what was decided, when (YYYY-MM-DD), and the surface to replay. */
export type PastDecision = StoredSurfaceDecision;

/**
 * Your template drafts (plan LB11): templates that are still being made, kept in the profile and on no shelf. A draft
 * is named by its id. Each call but `list` rejects for an id that names no draft.
 */
export type TemplateDraftsBridge = {
  /** Your drafts, the one changed last first. One whose file can't be read lists with why, so it can be deleted. */
  list(): Promise<TemplateDraft[]>;
  /**
   * Starts a draft from what you want the template to show, and resolves with its id. With nothing said yet it is a
   * blank one, which needs its session: that waits for your first message, which the draft then keeps as `asked`, and a
   * draft that is still blank goes when its session is archived.
   */
  start(asked: string): Promise<string>;
  /**
   * The draft that changes the template `at`, by its id: the one there is, else a new one with the template's source,
   * the example data in it included. It follows the template when MoonVane renames or moves that. Rejects as
   * `templates.read` does.
   */
  edit(at: TemplateRef): Promise<string>;
  /** What is drawn so far, and the data to try it with. */
  read(id: string): Promise<DraftDrawn>;
  /**
   * Keeps `dsl` as what is drawn in the draft, in place of what was. It needn't be a surface that can be shown: the
   * list then says what is wrong with it.
   */
  write(id: string, dsl: string): Promise<void>;
  /** Moves a draft's file to the system's trash. */
  remove(id: string): Promise<void>;
  /**
   * Names and saves a draft as a template, as `saveTemplate` does with `as`: on your own shelf, or on the project's in
   * `cwd`, a folder main handed out, which counts only for that shelf. Resolves with the template's path. The draft is
   * removed once the template is written; a save that is refused leaves the draft as it was.
   */
  save(id: string, cwd: string | null, as: SaveAs): Promise<string>;
  /**
   * Saves a draft in place of the template it changes: what that held goes to the system's trash, and the draft is
   * removed. Resolves with null then. When someone changed the template's file since the draft was made (or since
   * `over`, when you chose to keep yours over that version), nothing is saved, and it resolves with what the file holds
   * now. Rejects, and leaves both as they are, for source with a mistake, with its line, and for a template that is
   * gone or whose shelf isn't read.
   */
  saveOver(id: string, over?: string): Promise<string | null>;
  /**
   * The session in which you and Claude make the draft, by its id: the open one, started again if it stopped, else one
   * that goes on with the draft's talk in the folder it had. A draft without a talk gets one in `cwd`, a folder main
   * handed out, which begins with `asks`, or without it with what you asked for: a change to a template needs it. What
   * is drawn already goes along in that message. Main keeps what Claude draws there in the draft.
   */
  talk(id: string, cwd: string, asks?: string): Promise<string>;
  /** Calls `fn` when a draft was started, written, saved or deleted. Returns an unsubscribe. */
  onChange(fn: () => void): () => void;
};

/** Your shelves of surface templates (plan LB3): each project's kit and your own. */
export type TemplatesBridge = {
  /**
   * Your own shelf, and the shelf of each project you worked in, newest first. Main hands those folders out, so a
   * template there can be named afterwards. A project whose kit you haven't trusted for good lists with `trusted: false`
   * and nothing of it. For a session in a worktree MoonVane made, `cwd` adds the worktree's own shelf.
   */
  list(cwd?: string): Promise<Shelves>;
  /**
   * One template's source. This and every change below reject for a file that isn't a template there (a kit's
   * `tokens.kdl` and `macros.kdl` are none), or is gone, for a folder main didn't hand out, and for a project's shelf
   * that isn't read. With `alone`, a project's template comes with its kit's macros turned into primitives, for a
   * session or a picture that hasn't the kit.
   */
  read(at: TemplateRef, alone?: boolean): Promise<string>;
  /**
   * Gives a template another name: in the line its file begins with, and as its file's name. Resolves with the file's
   * name now. A taken file name gets a number.
   */
  rename(at: TemplateRef, name: string): Promise<string>;
  /** Says what a template is for, in the lines its file begins with, or with null no longer. */
  describe(at: TemplateRef, when: string | null): Promise<void>;
  /** Copies a template to a new one on the same shelf, called `name`. Resolves with the new one's file name. */
  duplicate(at: TemplateRef, name: string): Promise<string>;
  /**
   * Moves a template to the other shelf, or to another project's, in a folder main handed out. Resolves with its
   * file's name there: a taken one gets a number. Your choice of whether Claude is told of it goes along.
   */
  move(at: TemplateRef, to: ShelfRef): Promise<string>;
  /** Moves a template's file to the system's trash. */
  remove(at: TemplateRef): Promise<void>;
  /** Has Claude told of a template in new sessions, or not: kept in `untoldTemplates`, not in the file. */
  tell(at: TemplateRef, told: boolean): Promise<void>;
  /**
   * Records that a template was used now, to start a surface or a session. Kept in the profile, not in the template's
   * file; a rename and a move keep it, and a delete drops it.
   */
  used(at: TemplateRef): Promise<void>;
  /**
   * Calls `fn` after the files of a listed shelf changed, in MoonVane or outside it: list again then. A shelf whose
   * folder wasn't there at the last list isn't followed yet. Returns its unsubscribe.
   */
  onChange(fn: () => void): () => void;
};

/** History (⌘H, plan M2): Claude Code's past sessions in every project. */
export type HistoryBridge = {
  /** Every project's sessions, newest first. */
  list(): Promise<PastSession[]>;
  /** Every screen shown in a past session, newest first. */
  screens(): Promise<PastScreen[]>;
  /** Every surface answered in a past session, in every repository, newest first. */
  decisions(): Promise<PastDecision[]>;
  /** The sessions among `ids` whose transcript holds `query`, each with a snippet around the match. */
  search(query: string, ids: string[]): Promise<SessionMatch[]>;
  /** The past sessions archived in History, by id; History hides them until restored. */
  archived(): Promise<string[]>;
  /** Archives a past session in History, or restores it; resolves with the archived ids after the change. */
  archive(sessionId: string, archived: boolean): Promise<string[]>;
  /** A past session's preview: the message it started with and its last few, as plain text. */
  preview(sessionId: string): Promise<SessionPreview>;
  /** What was said in a past session around an ask that waited from `since` to `at`, in ms since the epoch. */
  around(sessionId: string, since: number, at: number): Promise<AskAround>;
  /** Goes on with a past session in its folder, in the window's session already resuming it if there is one; resolves
   * with that session's id once it runs. */
  reopen(sessionId: string): Promise<string>;
  /** Starts a new session in a past session's folder from a copy of its conversation, leaving that one as it was;
   * resolves with the new session's id once it runs. */
  continueFrom(sessionId: string): Promise<string>;
  /** Puts back the worktree a past session ran in, if archiving it removed that, for a terminal to go on in. */
  bringBack(sessionId: string): Promise<void>;
  /** Switches the repository's main checkout folder to the branch a past session worked on. */
  checkoutBranch(sessionId: string): Promise<{ folder: string; branch: string }>;
  /** Why each worktree that MoonVane made is still there with no session in it, by the last session that worked there. */
  kept(): Promise<Record<string, string>>;
  /** Every plan run as phases, newest first, with each phase's session and tokens (plan HO3b). */
  plans(): Promise<PastPlan[]>;
};

/** What Settings shows: MoonVane's own settings, and Claude Code's defaults or why they can't be read. */
export type SettingsSnapshot = Settings & {
  claude: ClaudeDefaults | { error: string };
  /** Where MoonVane's settings.json is, with the home folder as `~`, for each section's "Saved as you change". */
  file: string;
  /** Whether the system opens MoonVane at login; the system keeps it, not settings.json (Settings › General). */
  launchAtLogin: boolean;
  /** The key map from `keys.json` (Settings › Vim), and where the file is, with the home folder as `~`. */
  keyMap: KeyMap;
  keysFile: string;
  /** The folder your own surface templates are kept in, with the home folder as `~` (Settings › Surfaces). */
  libraryFolder: string;
  /** What the user pressed Always for on approval cards, by the repository it counts in (Settings › Permissions). */
  always: Record<string, Kind[]>;
};
/** A folder Claude Code worked in, with the model and mode it sets for itself (Settings › Projects). */
export type Project = RecentFolder & {
  overrides: ProjectOverrides | { error: string };
  /** Where an Always in it counts, a key of `always` in the settings; null in a clone made for a pull request. */
  place: string | null;
  /** Whether its new sessions start in a new worktree unless you pick another place; absent outside git. */
  newWorktree?: boolean;
};
/**
 * The model new sessions start on, in words, the effort kept for it (as the file has it; null: Claude Code's own) and
 * those it takes. `forced` is the one `CLAUDE_CODE_EFFORT_LEVEL` puts over it, if set.
 */
export type DefaultEffort = { model: string; level: string | null; levels: EffortLevel[]; forced?: string };
/** Availability and sign-in status of an AI session provider (Claude Code, Antigravity). */
export type ProviderStatus = {
  id: ProviderId;
  name: string;
  installed: boolean;
  signedIn: boolean;
  version?: string;
  error?: string;
};

/** Provider installation and sign-in status checks for Settings › Accounts, Guided start and New session. */
export type ProvidersBridge = {
  /** Checks each known AI provider's CLI availability and sign-in status. */
  status(): Promise<ProviderStatus[]>;
};

export type SettingKey =
  | "theme"
  | "textSize"
  | "dockIcon"
  | "workingSpinner"
  | "reduceMotion"
  | "density"
  | "codeFont"
  | "diffLayout"
  | "codeSize"
  | "tabWidth"
  | "accent"
  | "openAt"
  | "dockBounce"
  | "launchAtLogin"
  | "defaultProvider"
  | Switch
  | "model"
  | "effort"
  | "defaultMode"
  | "usageWarning"
  | "undoWindow"
  | "phaseEnd"
  | "handoffAt"
  | "coordinatorSessions"
  | "coordinatorTurns"
  | "coordinatorDollars"
  | "coordinatorShare"
  | "queueOrder"
  | "templatesTold"
  | "templatesToldMost"
  | "sound"
  | "quietHours"
  | "hintLetters"
  | "leaveField"
  | "leaderPause"
  | "hlPanes";

/** The settings, for Settings (plan M2); main answers only the main window's page (decision 1666). */
export type SettingsBridge = {
  /** Calls `fn` with the settings now, then after each change, until the returned function is called. */
  onChange(fn: (settings: SettingsSnapshot) => void): () => void;
  /** Calls `fn` each time the application menu asks for Settings, until the returned function is called. */
  onOpen(fn: () => void): () => void;
  /**
   * Saves one setting where it lives (MoonVane's settings.json or Claude Code's); null removes a Claude Code default.
   * Rejects when main doesn't know the setting or its value.
   */
  set(key: SettingKey | "serverAddress", value: string | null): Promise<void>;
  /** Steps the text size, which is every window's zoom, by 10 points, or puts it back to 100%. */
  zoom(zoom: Zoom): Promise<void>;
  /** The default model's effort; asking takes a moment, as only Claude Code knows which model an alias is today. */
  effort(): Promise<DefaultEffort>;
  /** Takes one rule out of Claude Code's user permissions; rejects when it is no longer there. */
  removeRule(list: RuleList, rule: string): Promise<void>;
  /** Asks again for a kind of call that Always allowed in `repository`; rejects when it no longer is. */
  removeAlways(repository: string, key: string): Promise<void>;
  /**
   * Always allows the commands `pattern` covers, such as `gh pr *`, in a repository the settings list; with `was` in place
   * of the one with that key. Rejects when it isn't a pattern.
   */
  putAlways(repository: string, pattern: string, was?: string): Promise<void>;
  /** Forgets a folder the trust card remembered: its next session asks again. */
  forgetFolder(cwd: string): Promise<void>;
  /** The repositories of the pull requests in the inbox, for Accounts' Per-repo opt out; none until a sync. */
  repos(): Promise<InboxRepo[]>;
  /** Opts a repository out: Claude no longer reads its pull requests. Rejects for one not in the inbox. */
  neverRead(key: string): Promise<void>;
  /** Takes a repository off the opt out again. */
  readAgain(key: string): Promise<void>;
  /** Follows a team's sprint, in place of the one followed before (plan DO3). */
  follow(team: Team): Promise<void>;
  /** Opens the system folder picker to set the local checkout folder for repository `key`; null when canceled. */
  pickRepoCheckout(key: string): Promise<string | null>;
  /** Removes the local checkout folder set for repository `key`. */
  clearRepoCheckout(key: string): Promise<void>;
  /** Opens `keys.json` in the system's editor for it, writing the keys as they are first if there is no file yet. */
  openKeyMap(): Promise<void>;
  /** Shows the folder your own surface templates are kept in, in the system's file manager; makes it when there is none yet. */
  openLibraryFolder(): Promise<void>;
  /** Gives a shortcut another key in `keys.json`, or with null its own back. Rejects with why when it can't have it. */
  bindKey(id: ShortcutId, key: string | null): Promise<void>;
  /** While on, every key comes to the page, also the menu's and the one that works from any app. */
  listenForKey(on: boolean): Promise<void>;
  /** Puts every shortcut back on its own key. */
  resetKeyMap(): Promise<void>;
  /** Shows main's log file in the system's file manager. */
  revealLogs(): Promise<void>;
  /** Opens the system's About panel for MoonVane: its name, version and icon. */
  about(): Promise<void>;
  /** Puts the versions, the sessions and the end of main's log on the clipboard; rejects when the log can't be read. */
  copyDiagnostics(): Promise<void>;
  /** The folders Claude Code worked in, newest first, each read afresh with its own Claude Code settings. */
  projects(): Promise<Project[]>;
  /**
   * Sets or, with null, removes a project's own model or mode in its `.claude/settings.local.json`, then lists the
   * projects again. Rejects for a folder that isn't one of the projects.
   */
  setProject(path: string, key: "model" | "defaultMode" | "newWorktree", value: string | null): Promise<Project[]>;
  servers: ServersBridge;
  plugins: PluginsBridge;
  claude: ClaudeAccountBridge;
  devOps: DevOpsBridge;
  gitHub: GitHubBridge;
  phone: PhoneBridge;
  ownServer: OwnServerBridge;
};

/** An MCP server in Claude Code's files: `folder` is null for one in every folder. Its keys stay in main. */
export type KeptServer = { name: string; scope: ServerScope; folder: string | null; runs: string };
/** `folder`: the one you worked in last, where a server for one folder goes. `problems`: files that can't be read. */
export type KeptServers = {
  servers: KeptServer[];
  problems: string[];
  folder: { path: string; name: string } | null;
};

/** Settings › Servers and plugins (plan LD12). Each change gives the servers as they are after it. */
export type ServersBridge = {
  list(): Promise<KeptServers>;
  /** Adds the server a pasted address, command, `claude mcp add` line or JSON block names. Rejects with why Claude Code didn't. */
  add(server: { text: string; scope: ServerScope; folder: string | null }): Promise<KeptServers>;
  remove(server: Pick<KeptServer, "name" | "scope" | "folder">): Promise<KeptServers>;
};

/** A plugin Claude Code has: `folder` is null for one in every folder. `has`: what is in it, such as `3 commands`. */
export type KeptPlugin = { id: string; scope: string; folder: string | null; on: boolean; has: string[] };
/** `available`: how many more plugins the marketplaces have. */
export type KeptPlugins = { plugins: KeptPlugin[]; marketplaces: string[]; available: number };
/** A plugin you don't have in every folder yet. `installs` is as its marketplace counts them, if it does. */
export type FoundPlugin = { id: string; about: string; installs: number | null };

/** Settings › Servers and plugins, its plugins. Each change gives the plugins as they are after it. */
export type PluginsBridge = {
  list(): Promise<KeptPlugins>;
  /** The best few for some words, those most people have first. */
  find(words: string): Promise<FoundPlugin[]>;
  /** Installs one that was found, in every folder. Rejects with why Claude Code didn't. */
  add(id: string): Promise<KeptPlugins>;
  turn(plugin: Pick<KeptPlugin, "id" | "scope" | "folder">, on: boolean): Promise<KeptPlugins>;
  remove(plugin: Pick<KeptPlugin, "id" | "scope" | "folder">): Promise<KeptPlugins>;
  /** Adds a marketplace: `owner/repo`, an address or a folder here. */
  addMarketplace(source: string): Promise<KeptPlugins>;
};

/** Settings › Phone (decision 1651); main answers only the main window's page. */
export type PhoneBridge = {
  /** Calls `fn` with the steps, the code and the paired phones now, then after each change, until the returned function is called. */
  onChange(fn: (state: PhoneState) => void): () => void;
  /** Looks at Tailscale and the address again. */
  look(): Promise<void>;
  /** Shows a new code that pairs one phone; rejects while the address doesn't work. */
  offer(): Promise<void>;
  /** Ends the code that is shown. */
  withdraw(): Promise<void>;
  /** Forgets a phone, whose next request is refused. */
  remove(id: string): Promise<void>;
  /** Opens Tailscale's page for the step that is missing: its download, or turning on HTTPS for your devices. */
  openTailscale(): Promise<void>;
};

/** Your own server (plan SV6), for Settings and Home; main answers only the main window's page. */
export type OwnServerBridge = {
  /** Calls `fn` with how the server is, null while you have none, now and after each change, until the returned function is called. */
  onChange(fn: (state: ServerState | null) => void): () => void;
  /** Tries to reach it at once, when it waits to. */
  tryNow(): Promise<void>;
  /** Has it do something, or say how it is. Rejects with why it doesn't. */
  ask(ask: PageAsk): Promise<Asked>;
  /**
   * Opens the server's own view in a terminal of `SERVER_VIEW`, on `word` when given one, and resolves with its id. With
   * one open that stays: without a word, and while it gets a newer MoonVane.
   */
  view(size: TerminalSize, word: ViewWord | null): Promise<string>;
  /**
   * Starts a session on `task` there, in the server's own clone of the repository `cwd` is in. Resolves with its id, or
   * rejects with why there is none.
   */
  start(
    cwd: string,
    task: string,
    mode: PermissionMode | null,
    model: string | null,
    provider?: ProviderId | null,
  ): Promise<string>;
  /**
   * Has session `id` there go on here, with its branch, what isn't committed and its conversation; Claude is stopped for
   * it. Resolves with the session it is then. Rejects with why it can't, and then it is still on the server.
   */
  home(id: string): Promise<string>;
};

/** Settings › Accounts' Claude sign-ins; main answers only the main window's page and never returns the token. */
export type ClaudeAccountBridge = {
  /** Who the active subscription token (keychain or fallback file) signs in as, asked of Claude Code. */
  account(): Promise<ClaudeAccountState>;
  /** Verifies a pasted `claude setup-token` live with Claude Code, then encrypts and keeps it in the profile. */
  setToken(token: string): Promise<ClaudeAccountState>;
  /** Removes the kept keychain token, falling back to `~/.claude/settings.api-key.json` if present. */
  clearToken(): Promise<ClaudeAccountState>;
  /** Asks Claude Code whether its own login pays for a session; rejects with why not. */
  checkLogin(): Promise<void>;
  /** How many claude.ai connectors come with that login. */
  connectors(): Promise<number>;
};

/** Settings › Accounts' Azure DevOps sign-in; main answers only the main window's page. */
export type DevOpsBridge = {
  /** Who the kept sign-in is now, asked of Azure DevOps. */
  account(): Promise<DevOpsState>;
  /** Checks the sign-in with Azure DevOps, then keeps it in place of any other; rejects, keeping nothing, if refused. */
  signIn(signIn: DevOpsSignIn): Promise<DevOpsState>;
  /** Gives how many changes you approved still wait to go out, which stops it unless `drops` is that many; 0 once you are signed out. */
  signOut(drops: number): Promise<number>;
  /** The teams you can follow, yours first in each organization. */
  teams(): Promise<TeamChoices>;
};

/** Settings › Accounts' GitHub (plan GH2); main answers only the main window's page. */
export type GitHubBridge = {
  /** Calls `fn` with how reading GitHub goes now, then after each change, until the returned function is called. */
  onChange(fn: (state: GitHubState) => void): () => void;
  /** Uses the GitHub CLI's sign-in from now on, and reads anew; rejects with what to do when it can't. */
  use(): Promise<void>;
  /** Stops using it, and forgets what was read. The repositories you track stay for when you use it again. */
  stop(): Promise<void>;
  /** The repositories you can choose to track, the last pushed to first. */
  repositories(): Promise<Repositories>;
  track(repository: Pick<Repository, "id" | "name">): Promise<void>;
  stopTracking(id: string): Promise<void>;
};

/** Send feedback (plan step 8): Help › Send feedback… (⇧⌘F) freezes the window, and the page marks it up. */
export type FeedbackBridge = {
  /**
   * Calls `fn` each time the user asks to send feedback, with the window as a PNG data URL, the folder feedback is
   * saved in (home as `~`) and the repository it is filed in, until the returned function is called.
   */
  onOpen(fn: (shot: string, folder: string, repo: string) => void): () => void;
  /**
   * Saves the report as a folder, then files it as a GitHub issue; resolves with the folder and the issue or why it
   * wasn't filed, or rejects with why nothing was saved.
   */
  send(report: FeedbackReport): Promise<FeedbackSent>;
  /** Asks main for what Help › Send feedback… does: `onOpen`'s listeners get the frozen window (Space f). */
  ask(): void;
};

/** Plans run as phases (plan M4, HO2b). */
export type PlanBridge = {
  /** The folder's plans with a phase left to do, for home's Run as phases. */
  open(cwd: string): Promise<OpenPlan[]>;
  /**
   * Run as phases: starts a session in `cwd` on the plan's first phase not done (`docs/plan.md`, else `plan.md`, else
   * a file the user picks). Resolves with the session and the first message to send it; null when the user cancels.
   * `file`: the plan to run, one `open` listed; null asks the user for one.
   */
  run(
    cwd: string,
    mode?: PermissionMode,
    model?: string,
    item?: SessionItem,
    file?: string | null,
    commitEachPhase?: boolean,
    folders?: string[],
    worktree?: boolean,
    provider?: ProviderId,
  ): Promise<{ id: string; message: string } | null>;
  /**
   * Run a phase: has open session `session` run the next phase of the plan `file`, or of one the user picks when it is
   * null, in its own folder. Resolves with the message to send it; null when the user cancels.
   */
  runIn(
    session: string,
    file: string | null,
    commitEachPhase?: boolean,
  ): Promise<{ id: string; message: string } | null>;
  /**
   * Saves a plan written by hand as a new file in `cwd`'s `docs/plans/`, which git doesn't see, or over `file`, one this
   * saved before; resolves with the file, for `run`.
   */
  save(cwd: string, draft: PlanDraft, file: string | null): Promise<string>;
  /** What follows a phase of a plan in `cwd`: Settings' At the end of a phase, and whether git can keep a handoff. */
  ending(cwd: string): Promise<PhaseEnding>;
  /**
   * Has Claude read `cwd`, read-only, and split `goal` into a plan, which is no file yet. Null when it was cancelled, or
   * when a newer draft took its place: the window has one at a time.
   */
  draft(cwd: string, goal: string): Promise<PlanDraft | null>;
  /**
   * Has Claude change `draft` as `asked`, read-only: the whole plan after it, and what Claude says it did. Null as
   * `draft` is; it shares the window's one place.
   */
  change(cwd: string, draft: PlanDraft, asked: string): Promise<PlanChange | null>;
  /** Stops the draft or change under way, which then resolves with null; does nothing without one. */
  cancelDraft(): Promise<void>;
  /** Calls `fn` with session `id`'s plan now, null when it runs none, then after each edit to the plan file. */
  watch(id: string, fn: (view: PlanView | null) => void): () => void;
  /**
   * Calls `fn` with the last phase session `id` ended and MoonVane's checks of it, null before any, then each time
   * another ends (HO2c: the plan file ticks the session's phase), and with null once the session runs another phase.
   */
  onPhaseDone(id: string, fn: (done: PhaseDone | null) => void): () => void;
  /**
   * Calls `fn` each time what follows a phase's end is decided (HO4b, Settings' At the end of a phase): open the
   * handoff sheet, the next phase started on its own, or why that failed; until the returned function is called.
   */
  onPhaseNext(fn: (next: PhaseNext) => void): () => void;
  /** Stop on the banner of a phase started on its own: pauses for keep-or-revert if files changed, else archives (PL15). */
  stop(id: string, action?: "keep" | "revert"): Promise<StopPhaseResult>;
  /** Writes the handoff from a relaunch-paused phase and starts the next phase in one press (PL4). */
  continuePaused(id: string): Promise<{ id: string; message: string }>;
  /** Dismisses the paused-on-relaunch prompt for session `id` for this launch (PL4). */
  leavePaused(id: string): Promise<void>;
  /** The user deleted message `text` from session `id`'s queue: it may have been a phase's, which never reaches Claude. */
  unqueued(id: string, text: string): Promise<void>;
};

/** What the Tour marks features by (plan TR15). Main keeps it in the profile and sends it nowhere. */
/** The guided start on a new computer (plan GS). */
export interface SetupBridge {
  /** Whether the window opens on it: a new user who hasn't finished or skipped it. */
  welcome(): Promise<boolean>;
  /** The user finished or skipped it. */
  done(): Promise<void>;
  /** Where Claude Code, the GitHub CLI and the Azure CLI are, looked for again each time. */
  tools(): Promise<SetupTools>;
  /** Opens a terminal that signs in with `tool`; rejects with why it can't. */
  signIn(tool: SetupTool): Promise<void>;
}

/** A session's running app (plan LD3): its servers, and its page in a view of its own over the window. */
export interface AppBridge {
  servers(session: string): Promise<AppServers>;
  /** Calls `fn` with a session's id after each change of its servers, until the returned function is called. */
  onServers(fn: (session: string) => void): () => void;
  /**
   * You pressed Start. Resolves once it answers, with its page open when the session had none, or once it ended or was
   * stopped; rejects with why it can't start.
   */
  start(session: string, name: string): Promise<void>;
  stop(session: string, name: string): Promise<void>;
  /** What a server wrote last. */
  output(session: string, name: string): Promise<string>;
  /** Calls `fn` with the session's page, null while it has none, then after each change. */
  page(session: string, fn: (page: AppPage | null) => void): () => void;
  /** Goes to an address on this computer; rejects any other. */
  go(session: string, address: string): Promise<void>;
  step(session: string, how: "back" | "reload"): Promise<void>;
  /** Lays the page out as on a screen of this size; `fit` follows its place. */
  screen(session: string, size: AppSize): Promise<void>;
  /** Where the page shows in the window; null takes it out of sight, and it goes on. */
  place(session: string, place: AppPlace | null): Promise<void>;
  /** Gives the page the keyboard, for someone who came to it by the keyboard. */
  focus(session: string): Promise<void>;
  /** The page as a picture, to stand in for it while something of the window's lies over it. */
  picture(session: string): Promise<string | null>;
  close(session: string): Promise<void>;
}

/** The app of the computer's that Claude uses in a session (plan CU). */
export interface OtherAppBridge {
  /** Calls `fn` with what shows of it, null while there is none, then after each change. */
  shown(session: string, fn: (shown: OtherAppShown | null) => void): () => void;
  /** Ends Claude's turn, as the stop key does. */
  stop(session: string): Promise<void>;
  /** Closes what shows, and not the app; rejects while Claude uses it. */
  close(session: string): Promise<void>;
  /** On Linux: has the desktop ask which window to share, and rejects when that isn't surely the one Claude uses. */
  share(session: string): Promise<void>;
}

/** The terminals of a session (plan LD6). Each is the user's own shell, in the session's folder. */
export interface TerminalBridge {
  /** Calls `fn` with the session's terminals now, then after each change, until the returned function is called. */
  list(session: string, fn: (list: Terminal[]) => void): () => void;
  /** Opens one, and resolves with its id. */
  start(session: string, size: TerminalSize): Promise<string>;
  /**
   * Calls `fn` with what a terminal wrote last, then with each piece it writes, until the returned function is called.
   * `owed` is what to give `read` once the piece is drawn: a terminal waits for a window that can't keep up.
   */
  show(id: string, fn: (text: string, owed: number) => void, onError: (err: Error) => void): () => void;
  /** You typed or pasted this. */
  write(id: string, text: string): Promise<void>;
  read(id: string, chars: number): Promise<void>;
  resize(id: string, size: TerminalSize): Promise<void>;
  /** Ends it with what runs in it. */
  end(id: string): Promise<void>;
}

interface TourBridge {
  /**
   * Calls `fn` with the features you have used and those the Tour has shown, null while Settings has the marks off, then
   * after each change, until the returned function is called.
   */
  marks(fn: (marks: TourMarks | null) => void, onError: (err: Error) => void): () => void;
  /** You used the feature with this id for real. */
  tried(id: string): Promise<void>;
  /** You closed the Tour, whose list held the features with these ids. */
  closed(ids: string[]): Promise<void>;
  /** Settings' Forget: removes the file. */
  forget(): Promise<void>;
}

interface NewerBuildBridge {
  /** Calls `fn` with the newer build to tell of, or null, then after each change, until the returned function is called. */
  on(fn: (build: NewerBuild | null) => void, onError: (err: Error) => void): () => void;
  /** Not this one: nothing is said until there is a release after `tag`'s. */
  notThis(tag: string): Promise<void>;
}

/** The sessions that start on a schedule while MoonVane is open (plan LD9). */
interface SchedulesBridge {
  /** Calls `fn` with them, then after each change and each run, until the returned function is called. */
  on(fn: (schedules: Schedules) => void, onError: (err: Error) => void): () => void;
  /**
   * Resolves with null once it is scheduled, else with what to ask first about the folder's own settings: nothing is
   * scheduled then, and the answer goes with the next ask as `trusted`.
   * Rejects for a time that has passed, a folder main didn't hand out, and one that holds a teammate's pull request.
   */
  add(ask: ScheduleAsk): Promise<TrustAsk | null>;
  remove(id: string): Promise<void>;
  /** Starts it now; rejects while its last run is at work or waits for the user. */
  run(id: string): Promise<void>;
}

/** The cloud sessions MoonVane opened on claude.ai (decision 1546). */
interface CloudBridge {
  /**
   * Calls `fn` with the cloud sessions' rows now, newest first, then after each change and each read of GitHub, until
   * the returned function is called; `onError` hears when the first read fails.
   */
  on(fn: (rows: CloudRow[]) => void, onError?: (err: Error) => void): () => void;
  /**
   * Run in cloud: saves a row for `task` on the repository of `cwd`, then opens claude.ai in the browser with the task,
   * its brief and the repository filled in, for the user to send there. Resolves to the row's id; rejects with why the
   * folder or the task can't go to the cloud, and then no row is left.
   */
  start(cwd: string, task: string): Promise<string>;
  /** Opens claude.ai with the session's task filled in again, for a task that was never sent. */
  show(id: string): Promise<void>;
  /** Takes the row away; the session on claude.ai and its branch stay. */
  remove(id: string): Promise<void>;
  /** Reads GitHub for every row now, and resolves when it has; a read that fails is on its row. */
  check(): Promise<void>;
  /**
   * Asks in the system's folder picker where the session's folder is now, moves every row of that folder there and
   * reads them. Does nothing when you cancel; rejects when the folder doesn't hold the session's repository.
   */
  findFolder(id: string): Promise<void>;
  /**
   * The files and commits the session's branch has that the branch it started from lacks, as the last read of GitHub
   * left them in the folder's clone; null before the first push and where the start branch isn't known.
   */
  work(id: string): Promise<CloudWork | null>;
  /** Opens the session's pull request on GitHub in the browser; rejects before it has one. */
  pull(id: string): Promise<void>;
  /**
   * Has Claude write the title and description of a pull request of the session's branch, from the folder's clone; with
   * `change`, the ones you have now changed as `asked` says. Nothing is sent to the repository.
   */
  draftPull(id: string, change: (PullText & { asked: string }) | null): Promise<PullText>;
  /**
   * Opens a draft pull request on Azure DevOps from the session's branch into the one it started from, as you, with
   * these words. Rejects with why, also when the branch has one already, with nothing sent, and when it is open but
   * couldn't be saved on the row.
   */
  openPull(id: string, text: PullText): Promise<void>;
  /**
   * What Review shows of the session: its branch against where it left the branch it started from, from the folder's
   * clone. Rejects before the first push and where the start branch isn't known.
   */
  diff(id: string): Promise<FileDiff[]>;
  /** A file's lines in the session's repository by its blob id, for "show more lines". */
  lines(id: string, blob: string): Promise<string[]>;
  /** A changed picture's bytes in base64, by its blob id now or before. */
  image(id: string, blob: string): Promise<string>;
  /**
   * Bring home: makes a worktree on the session's branch in the profile and starts a session in it. Resolves with that
   * session, which main tells what the cloud session did; with the one that is in the worktree already when there is
   * one. Where the cloud session isn't simply done, or your side and the repository's both moved on, it does nothing
   * before you gave an `answer`, and resolves with what to ask. Rejects with why when the branch can't be brought home.
   */
  home(id: string, answer: HomeAnswer | null): Promise<{ session: string } | { asks: HomeAsk }>;
  /**
   * Gets what the session's branch got after it was brought home into the worktree there. Where both sides moved on it
   * does nothing without `merge` and resolves with what each has; with it, main has the session there merge them:
   * `into` when that is one that asked, else one that runs. Rejects while Claude works in the worktree, and when no session is open there.
   */
  get(id: string, merge: boolean, into: string | null): Promise<Apart | null>;
  /** Leaves that on GitHub: the session there says no more of it until the branch gets another commit. */
  leave(id: string): Promise<void>;
}

/** The sidebar's workspaces: each row a layout of panes and tabs (plan M8, decision 0026). */
export type WorkspacesBridge = {
  /**
   * Calls `fn` with the workspaces now, then after each change, until the returned function is called; `onError`
   * when asking for them now fails.
   */
  on(fn: (rows: Workspace[]) => void, onError: (err: Error) => void): () => void;
  /** Moves a session onto a pane's side or middle, along a whole side of a workspace, or into a row of its own. */
  move(session: string, to: Target): Promise<void>;
  /** Shows a session in its pane and focuses it in its workspace. */
  activate(session: string): Promise<void>;
  /** Pins a session's workspace, or takes its pin off. */
  pin(session: string, on: boolean): Promise<void>;
  /** Puts the workspaces in the order of `rows`, their ids, and the pinned ones' pins too. */
  order(rows: string[]): Promise<void>;
  /** Sets a divider: the split's first side takes `ratio` of the space. */
  resize(split: string, ratio: number): Promise<void>;
  /** Gives every split in a workspace an even share. */
  even(row: string): Promise<void>;
};

/** Your groups in the sidebar: headings you make over workspaces you put under them. */
export type GroupsBridge = {
  /** Calls `fn` with the groups now, in their order, then after each change, until the returned function is called. */
  on(fn: (groups: Group[]) => void, onError: (err: Error) => void): () => void;
  /** Makes a group with a session's workspace in it, and answers with its id. */
  make(name: string, session: string): Promise<string>;
  rename(id: string, name: string): Promise<void>;
  /** Takes a group away. The workspaces in it stay, in none. */
  remove(id: string): Promise<void>;
  /** Puts the groups in the order of `ids`. */
  order(ids: string[]): Promise<void>;
  /** Puts a session's workspace in a group, or in none. */
  put(session: string, id: string | null): Promise<void>;
};

/** Non-modal runtime error banners pushed from main, buffered until the window mounts. */
export type ErrorsBridge = {
  /** Calls `fn` with the active runtime errors now, then after each change, until unsubscribed. */
  onChange(fn: (errors: AppError[]) => void): () => void;
  /** Dismisses one error banner by id. */
  dismiss(id: string): Promise<void>;
};

/** Window chrome actions sent by MoonVane's own traffic-light controls off macOS. */
export type WindowControlAction = "close" | "minimize" | "maximize";

/** A message you wrote to a session that it hasn't been sent. `goes`: you sent it, and it waits for Claude's turn to end. */
export type UnsentMessage = { text: string; images: ImageInput[]; goes?: true };

export type MoonVaneBridge = {
  /** Tells main that the window shows what it opened on, so what only fills it in can be read now. */
  drawn(): void;
  /** Asks main for a port to a session; it arrives as a window message (`moonvane:session-port`). */
  connect(id: string): void;
  /** Calls `fn` with the sessions now, then after each change, until the returned function is called (plan step 2a). */
  sessions(fn: (list: SessionInfo[]) => void, onError?: (err: Error) => void): () => void;
  /**
   * Starts a session in a folder, in `mode` and on `model` or the user's own, from `item` if any; resolves with its id
   * once it is ready. With `coordinate` it is the coordinator of the folder's repository, the one it has or a new one,
   * and the sessions it starts from now on start in that mode and on that model. With `worktree`, its first message, it starts in a new worktree
   * of the folder, on a branch named after that; rejects with why when there can't be one, and then nothing started.
   * It works in `folders` too, each one main handed out; a coordinator takes none.
   */
  start(
    cwd: string,
    mode?: PermissionMode,
    model?: string,
    item?: SessionItem,
    coordinate?: boolean,
    worktree?: string,
    folders?: string[],
    worktreeBase?: WorktreeBase,
    provider?: ProviderId,
  ): Promise<string>;
  /** Availability and sign-in status of AI session providers (Claude Code, Antigravity). */
  providers: ProvidersBridge;
  /** Claude Code started for the session you are about to start, which `start` then takes over (decision 2711). */
  earlyStart: {
    /** Has one start for this session, or sets on the running one what changed; null ends it. */
    set(ask: EarlyAsk | null): Promise<void>;
    /** Calls `fn` as it starts, is ready or is no more, until the returned function is called. */
    onChange(fn: (now: EarlyStart | null) => void): () => void;
  };
  /** Where a file or folder dropped on the page is on disk; empty for one with no path, such as a web page's. */
  pathOf(file: File): string;
  /** Where a file attached to a message is on disk; empty for one with no path. Unlike `pathOf`, tells main nothing. */
  filePath(file: File): string;
  /** Ends a session's process; it stays listed as stopped. */
  stop(id: string): Promise<void>;
  /**
   * Stops a session if it runs and starts it again in the same folder, under the same id. Answers whether main tells it
   * its first message then, which it never got.
   */
  restart(id: string): Promise<boolean>;
  /** What a session that can't start was about, as it was kept: its process, which would tell, never ran. */
  conversationOf(id: string): Promise<PastConversation>;
  /**
   * All that the tool call `call` gave back in session `id`, which its message holds only the start and end of when it
   * is long. Null where Claude Code has no result of it.
   */
  outputOf(id: string, call: string): Promise<string | null>;
  /**
   * The image at `path`, which Claude names in session `id`: anywhere on this computer for an absolute path, else in the
   * session's folder. Rejects with why it can't be shown.
   */
  imageOf(id: string, path: string): Promise<NamedImage>;
  /** The messages that session `id` hadn't been sent when MoonVane last closed, or the window's page did. */
  unsentOf(id: string): Promise<UnsentMessage[]>;
  /** Keeps the messages that session `id` hasn't been sent, all of them, so that a quit or a crash can't lose them. */
  keepUnsent(id: string, messages: readonly UnsentMessage[]): Promise<void>;
  /** Makes the folder of a session again that was removed outside MoonVane, from its branch, and starts the session there. */
  makeFolder(id: string): Promise<void>;
  /** Names a session (⌘R); a blank name gives back the name it has without one. Main keeps the name across launches. */
  rename(id: string, title: string): Promise<void>;
  /**
   * Ends a session and takes it out of the list (⌘⌫); History can still reopen its conversation. Resolves with what
   * became of the worktree MoonVane made for it, and null for any other folder. With `goesOn` the conversation goes on in
   * a terminal, so the folder is left alone.
   */
  archive(id: string, goesOn?: boolean): Promise<WorktreeEnd | null>;
  /** Mark done (⌘D) and Mark not done; main keeps the mark across launches. */
  markDone(id: string, done: boolean): Promise<void>;
  /**
   * The session the window shows while it has the focus; null when it shows none, or isn't in front. A push that waited
   * in it for you no longer does.
   */
  look(id: string | null): Promise<void>;
  /**
   * Says where the work on `branch`, the session's, lands (Lands on): on `to`, or null when it isn't merged anywhere. Main
   * keeps it for the branch. Rejects when the folder left `branch`, or there is no branch `to`.
   */
  landOn(id: string, branch: string, to: string | null): Promise<void>;
  /** Every branch a session's work can land on, the one with the newest commit first. */
  targetsOf(id: string): Promise<string[]>;
  /** Where a coordinator works, for the strip over its view: in each of its folders the branch and what `origin` is, or why not. */
  worksIn(id: string): Promise<WorksIn[]>;
  /**
   * Opens the system's folder picker, and has coordinator `id` work in the repository of the folder you pick too.
   * Rejects with why it can't. Only you can: no coordinator has a tool for it.
   */
  addFolder(id: string): Promise<void>;
  /** Calls `fn` with the limits coordinators' sessions are held to, then after each change, until the returned function is called. */
  limits(fn: (limits: Limits) => void, onError: (err: Error) => void): () => void;
  /** Lets coordinators' sessions start up to 90% of the 5-hour window until midnight: only you can. Rejects when that lets none start. */
  raiseForToday(): Promise<void>;
  /** Calls `fn` with what every coordinator decided without you, then after each change, until the returned function is called. */
  decided(fn: (by: DecidedBy) => void, onError: (err: Error) => void): () => void;
  /**
   * Takes a decision back, by its id: only you can. Without `turn` it takes back nothing while its session works with
   * that message, and resolves with what it does: ask, and call again with the answer. It does so again when another turn
   * runs by then. Rejects with why when there is none.
   */
  takeBack(decision: string, turn?: ItsTurn): Promise<AtWork | null>;
  /** What a coordinator, by its session's id, may decide without you, and the standing rules only you add and remove. */
  rules: {
    /** Calls `fn` with them, then after each change, until the returned function is called. */
    on(id: string, fn: (rules: Rules) => void, onError: (err: Error) => void): () => void;
    /** Adds a standing rule for the repository of `folder`, one of its; rejects with why it can't be one. */
    add(id: string, folder: string, text: string): Promise<void>;
    remove(id: string, folder: string, rule: string): Promise<void>;
  };
  /** The orders a coordinator's sessions, by its session's id, land in, and the push that only you start. */
  landing: {
    /** Calls `fn` with the order of each of its folders, then after each change, until the returned function is called. */
    on(id: string, fn: (landings: Landing[]) => void, onError: (err: Error) => void): () => void;
    /** Moves `session` one place later (1) or earlier (-1), which makes the order yours; rejects with why it isn't kept. */
    move(id: string, session: string, by: 1 | -1): Promise<void>;
    /** Leaves `session` out of every push until it is put back (`out` false); rejects with why that isn't kept. */
    leaveOut(id: string, session: string, out: boolean): Promise<void>;
    /**
     * You pressed Landing's button at the order of one folder, as `shown`: pushes the branch of each of its sessions to
     * `origin`, in order, and none of another folder's. Resolves once all are pushed or one failed, which its row says;
     * rejects with why when nothing may be pushed.
     */
    push(id: string, shown: Shown): Promise<void>;
    /**
     * You pressed Commit on the row of `session`, which said that `files` aren't committed: commits them on its branch,
     * and pushes nothing. Rejects with why it didn't.
     */
    commit(id: string, session: string, files: number): Promise<void>;
  };
  /** The notes on each of a coordinator's repositories, by its session's id, and what you write, reword and remove there. */
  notes: {
    /** Calls `fn` with them, then after each change of MoonVane's, until the returned function is called. */
    on(id: string, fn: (notes: FolderNotes[]) => void, onError: (err: Error) => void): () => void;
    /** Rejects with why it can't be one, as `edit` does. */
    add(id: string, folder: string, subject: string, text: string): Promise<void>;
    /** The id the note then has. */
    edit(id: string, folder: string, note: string, text: string): Promise<string>;
    remove(id: string, folder: string, note: string): Promise<void>;
  };
  /** What an empty session shows of its folder: branch, uncommitted files and earlier sessions; rejects with why. */
  folderOf(id: string): Promise<SessionFolder>;
  /** The same of `cwd`, a folder main handed out, for home before there is a session in it. */
  folderAt(cwd: string): Promise<SessionFolder>;
  /**
   * Session `id` works in `folders` beside its own from now on, in place of those before; Claude gets their files, not
   * their settings. Rejects for a coordinator, a review, and a folder main didn't hand out.
   */
  setFolders(id: string, folders: string[]): Promise<void>;
  /** The files `@` finds in a session's folder, then in each other folder it works in; rejects with why. */
  filesOf(id: string): Promise<FolderFiles[]>;
  /** The same of `cwd`, a folder main handed out, for home. */
  filesAt(cwd: string): Promise<FolderFiles[]>;
  /** The cloud sessions opened on claude.ai (decision 1546), whose rows main keeps across launches. */
  cloud: CloudBridge;
  setup: SetupBridge;
  app: AppBridge;
  otherApp: OtherAppBridge;
  terminal: TerminalBridge;
  tour: TourBridge;
  newerBuild: NewerBuildBridge;
  schedules: SchedulesBridge;
  /** The sidebar's workspaces (plan M8), kept by main across launches. */
  workspaces: WorkspacesBridge;
  groups: GroupsBridge;
  /** The system's folder picker; the chosen folder, or null when the user cancels (plan step 5). */
  pickFolder(): Promise<string | null>;
  /** Folders Claude Code worked in that are still there, newest first, at most eight. */
  recentFolders(): Promise<RecentFolder[]>;
  /**
   * Home's setup checks (board *First run*): Claude Code found and signed in, host built, how alerts arrive.
   * Calls `fn` now, then again when sign-in or alert settings change, until the returned function is called.
   */
  onSetupChecks(fn: (checks: SetupCheck[]) => void, onError?: (err: Error) => void): () => void;
  /** Settings › General's Open at launch, read once as the window opens. */
  openAt(): Promise<OpenAt>;
  /** The title bar's switch: the other of Mocha and Latte from the one showing, kept as Settings' Theme. */
  toggleTheme(): Promise<void>;
  /** Closes, minimises or toggles maximise on the main window (for platforms where MoonVane draws the traffic lights). */
  controlWindow(action: WindowControlAction): Promise<void>;
  /** Calls `fn` for each press of the mouse's side buttons over the window. Returns its unsubscribe. */
  onSideButton(fn: (way: Way) => void): () => void;
  /**
   * The mode Claude Code starts a session in `cwd` with (its project's settings, then the user's), or null when none
   * sets one; without `cwd`, only the user's: what the session menu's Reset goes back to.
   */
  claudeDefaultMode(cwd?: string): Promise<string | null>;
  /**
   * The model and effort a session started without either runs on, from the folder's and user's Claude Code settings,
   * in words (`Opus 5.5 · high`); null when Claude Code couldn't say (main logs why).
   */
  claudeDefaultModel(cwd?: string): Promise<string | null>;
  needsYou: NeedsYouBridge;
  history: HistoryBridge;
  performance: PerformanceBridge;
  /**
   * Saves a surface's source as a new template. Without `as`: in the kit of `cwd`, a folder main handed out, named
   * after the surface's title. With `as`: under that name, with what it is for, on that shelf, where `cwd` counts only
   * for the project's. Resolves with its path: in the folder for a project's shelf, whole for your own. Never writes
   * over a file.
   */
  saveTemplate(cwd: string, dsl: string, as?: SaveAs): Promise<string>;
  templates: TemplatesBridge;
  templateDrafts: TemplateDraftsBridge;
  /**
   * Calls `fn` when a drawing with code ended by itself, or main ended it for what it used: the host of its address, and
   * why. Returns an unsubscribe.
   */
  onDrawingEnded(fn: (host: string, why: DrawingEnd) => void): () => void;
  /** Calls `fn` each time the application menu asks for the Tour, until the returned function is called. */
  onOpenTour(fn: () => void): () => void;
  review: ReviewBridge;
  handoff: HandoffBridge;
  plan: PlanBridge;
  /** The usage popover's spend per day, for the last week, newest first; only days with spend. */
  spendByDay(): Promise<DaySpend[]>;
  /** Calls `fn` with the usage warning (Settings, Needs you & alerts) now and after each change; returns an unsubscribe. */
  onUsageWarning(fn: (percent: number | null) => void, onError: (err: Error) => void): () => void;
  /**
   * Calls `fn` with Settings › Sessions' Suggest a handoff at (percent of the context), then after each change (HO4c);
   * `onError` gets a first read that failed.
   */
  onHandoffAt(fn: (percent: number) => void, onError: (err: Error) => void): () => void;
  /** Calls `fn` with the working spinner (Settings, Appearance) now and after each change; returns an unsubscribe. */
  onWorkingSpinner(fn: (spinner: WorkingSpinner) => void, onError: (err: Error) => void): () => void;
  /** Calls `fn` with Settings › Code and diffs now and after each change; returns an unsubscribe. */
  onCodeLook(fn: (look: CodeLook) => void, onError: (err: Error) => void): () => void;
  /** Calls `fn` with Settings › Vim's settings now and after each change; returns an unsubscribe. */
  onVimKeys(fn: (vim: VimKeys) => void, onError: (err: Error) => void): () => void;
  errors: ErrorsBridge;
  quit: QuitBridge;
  /** Puts a view that couldn't be drawn in main's log, with its error's text; resolves with the id it has there. */
  viewFailed(view: string, text: string): Promise<string>;
  settings: SettingsBridge;
  pulls: PullsBridge;
  sprint: SprintBridge;
  pipelines: PipelinesBridge;
  work: WorkBridge;
  discussions: DiscussionsBridge;
  builds: BuildsBridge;
  items: ItemsBridge;
  follows: FollowsBridge;
  outbox: OutboxBridge;
  search: SearchBridge;
  feedback: FeedbackBridge;
};

/** The sprint of the team you follow, for the main window (plan DO3); main answers only MoonVane's page. */
export type SprintBridge = {
  /** Calls `fn` with the team you follow now and after another is picked, here or in Settings; returns an unsubscribe. */
  onTeam(fn: (team: Team | null) => void, onError: (err: Error) => void): () => void;
  /** Asks Azure DevOps for a sprint of the followed team, by its id; null for the current one. */
  read(id: string | null): Promise<SprintRead>;
  /** How many items these sprints of the followed team have, by their ids. */
  sizes(ids: string[]): Promise<Record<string, SprintSize>>;
  /** Moves a task to the column of the board you dropped it in, at once and as you: only your own drop, or its Undo, may. */
  drop(item: WorkItemKey, drop: Drop): Promise<Dropped | Waits>;
  /** The followed team's current sprint as it was last read, to show at once; null when it wasn't. */
  known(): Promise<KnownSprint | null>;
  /** The teams you can follow, yours first in each organization. */
  teams(): Promise<TeamChoices>;
  /** Follows a team, as Settings › Accounts' Your team does. */
  follow(team: Team): Promise<void>;
  /** Calls `fn` with how each team's sprints show now and after each change; returns an unsubscribe. */
  onLooks(fn: (looks: Settings["sprintLooks"]) => void, onError: (err: Error) => void): () => void;
  /** Remembers how the sprints of a team show, by its "organization/team id"; `onLooks` gives it back. */
  look(team: string, look: SprintLook): Promise<void>;
};

/** What pipelines ran in each place. */
export type BothRuns = { azure: Kept<PipelineRun>; gitHub: Kept<PipelineRun> };

/** The runs of your pipelines for the main window (plan PI), all of them reads; main answers only MoonVane's page. */
export type PipelinesBridge = {
  /** Asks both places for the last runs now, whoever started them. */
  runs(): Promise<BothRuns>;
  /** A run's jobs and their steps, and whether Claude may read their logs. */
  jobs(run: RunKey): Promise<RunDetails>;
  /** The log of a step, or of its job for null. */
  log(run: RunKey, job: string, step: string | null): Promise<RunLog>;
  /** Has Claude say why it failed, from that log alone. */
  explain(run: RunKey, job: string, step: string | null): Promise<BuildCause>;
  /** Re-runs failed jobs or stages of a run (plan PA2). */
  rerun(run: RunKey): Promise<void>;
  /** Cancels a queued or running run (plan PA2). */
  cancel(run: RunKey): Promise<void>;
  /** Lists runnable pipeline definitions and GitHub workflows across signed-in hosts (plan PA2). */
  definitions(): Promise<RunnablePipeline[]>;
  /** Triggers a manual run on a chosen branch with optional inputs (plan PA2). */
  run(ask: PipelineRunAsk): Promise<TriggeredRun>;
};

/** Your open work items for the main window (plan DO2); main answers only MoonVane's page. */
export type WorkBridge = {
  /** Asks Claude for your stand-up since the last working day, or a chosen YYYY-MM-DD day (plan DO20). */
  standUp(since?: string): Promise<StandUp>;
  /** Calls `fn` with them now and after each read, `onError` if main can't be asked; returns an unsubscribe. */
  onChange(fn: (work: Work) => void, onError: (err: Error) => void): () => void;
  /** Reads them now, unless a read is on its way; `onChange` gives the answer. */
  readNow(): Promise<void>;
  /** Calls `fn` with the old items you kept now and after each change; returns an unsubscribe. */
  onKept(fn: (kept: Settings["keptItems"]) => void, onError: (err: Error) => void): () => void;
  /** An old item is still yours, until it changes (plan DO21): kept in the profile only; `onKept` gives it back. */
  keep(item: Pick<WorkItemRow, "organization" | "id" | "changed">): Promise<void>;
};

/** What you approved for work items while offline, for the main window (plan DO14); main answers only MoonVane's page. */
export type OutboxBridge = {
  /** Calls `fn` with what waits, in the order it goes out, now and after each change; returns an unsubscribe. */
  onChange(fn: (waiting: readonly Unsent[]) => void, onError: (err: Error) => void): () => void;
  /** Drops one that waits, by its key. */
  drop(key: string): Promise<void>;
  /** Sends one that was held since someone changed its item, now that you were told of that. */
  send(key: string): Promise<void>;
};

/** The discussions that concern you for the main window (plan DO8); main answers only MoonVane's page. */
export type DiscussionsBridge = {
  /** Calls `fn` with them now and after each read, `onError` if main can't be asked; returns an unsubscribe. */
  onChange(fn: (discussions: Discussions) => void, onError: (err: Error) => void): () => void;
  /** Reads them now, unless a read is on its way; `onChange` gives the answer. */
  readNow(): Promise<void>;
  /** Not now to a mention, or that taken back, kept in the profile only; `onChange` gives what waits then. */
  setAside(what: SetAside): Promise<void>;
};

/** The failed builds on your branches (plan DO17). */
export type BuildsBridge = {
  /** Calls `fn` with them now and after each read or cause found, `onError` if main can't be asked; returns an unsubscribe. */
  onChange(fn: (builds: Builds) => void, onError: (err: Error) => void): () => void;
};

/** One work item's page in the main window (plan DO4). */
export type ItemsBridge = {
  /** The item as it was last read, maybe before this launch, and when, to show at once; null when it wasn't. */
  known(item: WorkItemKey): Promise<KnownItem | null>;
  /** The item read now; rejects with why it couldn't be. */
  read(item: WorkItemKey): Promise<WorkItemDetails>;
  /** Has Claude hold the criteria, by their words, against an open pull request the item links; rejects with why not. */
  check(item: WorkItemKey, ask: { pull: number; criteria: string[] }): Promise<CriteriaCheck>;
  /** Has Claude suggest the tasks the item breaks into (plan DO19); creates nothing. Rejects with why it couldn't. */
  split(item: WorkItemKey): Promise<TaskSuggestion>;
  /** The item's last changes, or those `before` the first one that is known. */
  history(item: WorkItemKey, before: number | null): Promise<ItemHistory>;
  /** Has Claude draft your reply to the discussion of an item read before; rejects with why not. Nothing is sent. */
  draft(item: WorkItemKey, anyway?: boolean): Promise<ReplyDraft>;
  /** Has Claude sum up its discussion, up to and with the comment `upTo`; null when Settings has it read none. */
  sumUp(item: WorkItemKey, upTo: number): Promise<Summary | null>;
  /** A picture in an item's text as a data URL; rejects for one that isn't an attachment in its organization. */
  picture(organization: string, src: string): Promise<string>;
  /** The organizations the sign-in reaches, where an item with a number may be. */
  organizations(): Promise<string[]>;
  /** What a session from an item of the project starts with, or from a build of one of its repositories. */
  start(
    at: Pick<SessionItem, "organization" | "project"> & { repositoryId?: string; repository?: string },
  ): Promise<ItemStart>;
  /**
   * Adds the comment to the discussion of an item read before, as you: only Send on the sheet that shows it may. Rejects
   * when nothing was sent. Without network it waits, and goes out once there is one.
   */
  comment(item: WorkItemKey, reply: ReplyTo): Promise<Sent | Waits>;
  /** The states an item read before can go to, and the one it is in, in the process's order. */
  states(item: WorkItemKey): Promise<StateChoice[]>;
  /**
   * The sprint after the current one, or the current one, and the backlog, for an item of the followed team's project.
   * For an issue, the open milestones of its repository.
   */
  sprints(item: WorkItemKey): Promise<SprintChoice[]>;
  /**
   * Moves an item read before to another state or sprint, or gives an issue to other people, as you: only Send on the
   * sheet that shows it may.
   */
  move(item: WorkItemKey, move: Move | Give): Promise<Moved | Waits>;
  /**
   * The people in the team you follow, who can get an item's tasks; none for an item of another project. For an issue,
   * all who can have one in its repository.
   */
  teammates(item: WorkItemKey): Promise<Teammate[]>;
  /** The people a comment on an item can name: the team you follow, or its project's own team in another project. */
  people(item: WorkItemKey): Promise<Teammate[]>;
  /** What a comment on an item can link (plan DV12): by its number, or by words in the item's project. */
  linkables(item: WorkItemKey, ask: LinkAsk): Promise<Linkable[]>;
  /** Makes tasks under an item read before, as you, in order until one isn't made; only from the sheet that shows them. */
  createTasks(item: WorkItemKey, tasks: NewTasks): Promise<Made>;
  /** Changes the title or a text of an item read before, as you: only Send on the sheet that shows it may. */
  edit(item: WorkItemKey, edit: Edit): Promise<Moved | Waits>;
  /** Links a pull request to an item read before, as you: only Send on the card that shows it may. */
  link(item: WorkItemKey, pull: Follow["pull"]): Promise<Linked>;
};

/** What a session offers to do to its work item when its pull request opens or is merged (plan DO16). */
export type FollowsBridge = {
  /** Calls `fn` with the offers now and after each change; returns an unsubscribe. */
  onChange(fn: (offers: ItemFollow[]) => void): () => void;
  /** An offer you sent or said Not now to: it isn't made again. */
  answer(answer: FollowAnswer): Promise<void>;
};

/**
 * `folder`: for a build, its repository's local checkout in Settings; for an item, where a session was last started from
 * one of the same project. Null when there is none, or it is gone. `discussions`: Settings' say on whether Claude reads what people wrote under an item.
 */
export type ItemStart = {
  folder: string | null;
  discussions: boolean;
  /** Azure DevOps MCP servers configured in the user's own Claude Code setup, when any. */
  adoTools?: string[];
};

/** All items of the project of the team you follow, for the main window (plan DO9). */
export type SearchBridge = {
  /**
   * The items it asks for, those with its words in their title or number whether open or done; null until you follow a
   * team, and why when Azure DevOps refuses the sign-in. The next call ends the one before, which rejects.
   */
  find(search: WorkSearch): Promise<SearchRead>;
  /**
   * A page of the issues found in the GitHub repositories you track, or `within` one of them by its full name, after
   * where the one before ended; null without GitHub, or for one you don't track.
   */
  issues(search: WorkSearch, after: string | null, within: string | null): Promise<FoundIssues | null>;
  /** The items with these numbers of a search's `rest`, at most 200. */
  more(project: Pick<Team, "organization" | "projectId">, ids: readonly number[]): Promise<FoundItem[]>;
};

/** Teammates' pull requests for the main window (plan M3, R3); main answers only MoonVane's page. */
export type PullsBridge = {
  /** Calls `fn` with the inbox now and after each change, `onError` if main can't be asked; returns an unsubscribe. */
  onChange(fn: (inbox: Inbox) => void, onError: (err: Error) => void): () => void;
  /** Syncs now, or once more after the sync on its way; `onChange` gives the answer. */
  syncNow(): Promise<void>;
  /**
   * A pull request in the inbox as the review view's files, read from Azure DevOps (R4): all its changes, or with
   * `range` what changed from one push to another (IT3); rejects with why.
   */
  diff(pull: Pick<Pull, "organization" | "repositoryId" | "id">, range?: PushRange): Promise<FileDiff[]>;
  /** A file's lines by the blob id one of those diffs gave, for "show more lines". */
  lines(blob: string): Promise<string[]>;
  /** A changed picture's bytes in base64, by a blob id one of those diffs gave. */
  image(blob: string): Promise<string>;
  /**
   * Where `name`, read in the file at `path`, may be declared in a pull request's code (RX18): searched in MoonVane's
   * clone at the pull request's commit, without running or fetching anything. A new search rejects the one before.
   */
  definitions(
    pull: Pick<Pull, "organization" | "repositoryId" | "id">,
    name: string,
    path: string,
  ): Promise<Definitions>;
  /**
   * Opening your own pull request: the id of the session that works on it (decision 0054), a new one or the one it has,
   * which may still be starting. It runs in a worktree of MoonVane's clone on a local branch, with no remote. Null when
   * Settings has Claude read no code in the repository; rejects for a pull request that isn't yours.
   */
  own(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<string | null>;
  /**
   * Start review of a teammate's pull request: the id of its read-only session (decision 0050), a new one or the one it
   * has, which may still be starting. Null when Settings has Claude read no code in the repository.
   */
  review(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<string | null>;
  /**
   * The fix branch of your own pull request against its branch on Azure DevOps, fetched afresh (plan M6, YP4): the
   * commits to push and how many it lacks; null when no fix has started.
   */
  fixState(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<FixState | null>;
  /**
   * Push (YP4): sends the fix branch up to `head`, the commit `fixState` told of, to the PR's branch, never forced;
   * rejects when that branch moved since, or when the fix branch no longer has `head`.
   */
  push(pull: Pick<Pull, "organization" | "repositoryId" | "id">, head: string): Promise<void>;
  /**
   * Sets the tag Waiting for Reviewer on your own pull request, a label on GitHub, or takes it off (`on` false); sent
   * only when you press for it. Rejects with whether it went out.
   */
  setWaiting(pull: Pick<Pull, "organization" | "repositoryId" | "id">, on: boolean): Promise<void>;
  /**
   * Marks your own draft ready for review, which asks its reviewers; sent only when you press for it. Rejects with
   * whether it went out.
   */
  markReady(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /**
   * Merges your own pull request at the commit you saw, in the words of its host (plans PL12 and GH7, decision 0061), or
   * puts it in GitHub's merge queue (`queued`); sent only when you press the button of its dialog. `merging` when the
   * host is still at it, which on GitHub the row then says until main knows how it went; rejects with why it wasn't merged, or that it may have been.
   */
  merge(
    pull: Pick<Pull, "organization" | "repositoryId" | "id">,
    ask: MergeAsk | GitHubMergeAsk,
  ): Promise<MergeState | GitHubMergeState>;
  /**
   * Claude's next step for each reviewer's open thread on your own pull request (plan M6, YP5): fix, one-line, answer or
   * push back, why, and a draft reply. Read-only; rejects when Settings has Claude read no code there.
   */
  suggest(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<ThreadSuggestion[]>;
  /**
   * Calls `fn` with the new reviewer comments on your own pull requests now and after each sync or open (plan M6,
   * YP8), `onError` if main can't be asked; returns an unsubscribe.
   */
  onComments(fn: (comments: NewComment[]) => void, onError: (err: Error) => void): () => void;
  /** What review skills found in the pull requests you review (RV2), now and whenever a session hands in more. */
  onFindings(fn: (reports: ReviewReports) => void, onError: (err: Error) => void): () => void;
  /** The review skills in your folder of a pull request's repository, and your own (RV3). */
  skills(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<ReviewSkills>;
  /**
   * Starts a review skill on a pull request as a session in that folder, with `more` after its number, and answers with
   * the session's id. Rejects once the folder has no such skill, or the pull request left the list.
   */
  startSkill(pull: Pick<Pull, "organization" | "repositoryId" | "id">, name: string, more: string): Promise<string>;
  /** You opened your own pull request: its comments so far are seen, and Needs you stops listing them. */
  seen(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /**
   * You opened the review of your own pull request (issue 584): Claude's first read of it, with its chapters, comes
   * next, as the inbox shows; nothing is read when Settings has Claude read no code there. Rejects for a teammate's.
   */
  read(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /** Claude's first read of the pull request again, next in line, after one that failed. */
  readAgain(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /** You show the review of a teammate's pull request again: Claude's first read of it comes next when it is in line. */
  readNext(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /**
   * Readies your own pull request's branch for its session to merge the target into (PL7): fetches the target, whose
   * ref it resolves with, and brings in commits pushed from elsewhere. Rejects when the target is merged there already.
   */
  target(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<string>;
  /** Brings commits pushed to the PR's branch from elsewhere into the fix branch; rejects, undone, on a conflict. */
  bringIn(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<void>;
  /**
   * Your reply in a reviewer's thread on your own pull request (plan M6, YP2), resolving the thread if asked; sent to
   * Azure DevOps only on your Reply. Rejects with what went out when it fails.
   */
  reply(pull: Pick<Pull, "organization" | "repositoryId" | "id">, reply: PostReply): Promise<void>;
  /** The comment threads people wrote on a pull request in the inbox (slice 3, T1); rejects with why. */
  threads(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<PullThread[]>;
  /** The picture an `avatar` in the inbox or a thread names, as a data URL; rejects when Azure DevOps gives none. */
  avatar(avatar: string): Promise<string>;
  /** The pushes to a pull request in the inbox, oldest first, with the one you reviewed marked (IT1). */
  iterations(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<PullIteration[]>;
  /**
   * Claude's read of one push against an earlier one (PC3): what it changed and whether it answers each open thread.
   * Read-only, asked once per range while MoonVane runs; rejects with why, or when Settings has Claude read no code.
   */
  pushRead(pull: Pick<Pull, "organization" | "repositoryId" | "id">, range: PushRange): Promise<PushRead>;
  /**
   * Posts your review of a pull request in the inbox (slice 3, T3): each comment as a thread on its line, then the
   * threads you resolved or marked won't fix (TT2), then the vote; on GitHub the comments on lines and the verdict as
   * one review, then the rest (GH5). Resolves with how many comments and states went out
   * and why it stopped if it did; rejects when nothing was tried. `at.read` is the push the window shows. When there is
   * a newer one, nothing goes out and the outcome tells of it (`newer`), until `at.seen` names that one.
   */
  post(
    pull: Pick<Pull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: PostVote | Verdict,
    at: PostAt,
  ): Promise<PostOutcome>;
  /**
   * Posts your drafts on a review whose pull request is open and no longer asks you (issue 1868), as comments and never
   * with a vote. Resolves as `post` does; `seen` names the newer push the window showed. Rejects when nothing was tried:
   * the pull request was completed or abandoned meanwhile, or the sign-in isn't who the review began as.
   */
  postLeft(
    pull: Pick<Pull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    seen: string | undefined,
  ): Promise<PostOutcome>;
  /** The threads on such a pull request, which your replies and thread states there need. */
  leftThreads(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<PullThread[]>;
  /**
   * What of the reviews you posted is sent while the window may still have it as drafts: a quit or a crash
   * came before it had the answer. Asked before the window first shows.
   */
  posted(): Promise<SentReview[]>;
  /** Your drafts are kept without what went out, so main may forget it. */
  postedPutAway(): Promise<void>;
  /** The files you marked viewed in a pull request in the inbox, each with the version you saw (PL8). */
  viewed(pull: Pick<Pull, "organization" | "repositoryId" | "id">): Promise<ViewedFile[]>;
  /** Marks files of it viewed, or not any more; rejects when that couldn't be kept for the next launch. */
  markViewed(
    pull: Pick<Pull, "organization" | "repositoryId" | "id">,
    files: readonly ViewedFile[],
    on: boolean,
  ): Promise<void>;
  /**
   * Opens `path` inside the local checkout configured for `repoKey` ("organization/repository id") in Antigravity, at
   * `line` (null: the top). Rejects when no checkout is configured or the path leads outside it.
   */
  openFile(repoKey: string, path: string, line: number | null): Promise<void>;
  /**
   * Calls `fn` with the configured repository checkouts ("organization/repository id" -> folder) now and after each
   * change, `onError` if main can't be asked; returns an unsubscribe.
   */
  onRepoCheckouts(fn: (checkouts: Record<string, string>) => void, onError: (err: Error) => void): () => void;
  /** Your open pull request from a local session's branch, or the pushed branch it can open a draft from; null for neither. */
  sessionPull(sessionId: string): Promise<SessionPull | null>;
  /**
   * Opens a draft pull request on GitHub or in Azure DevOps from a local session's pushed branch, as you. `ready`: not
   * as a draft, once it said that the repository allows none.
   */
  openSessionPull(sessionId: string, text: PullText & { ready?: true }): Promise<SessionPullOpened>;
};
