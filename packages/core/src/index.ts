// Klådler's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in. Page-safe shapes are also in `@kladler/core/protocol`. The profile's JSON-file helpers are
// only in `@kladler/core/json-file`, so a module the window also imports doesn't pull this whole index into its bundle.

export {
  Agent,
  type AgentConfig,
  type AgentEvents,
  buildOptions,
  isSubagentMessage,
  modelOptions,
  type QueryFn,
  rateLimitReading,
  settingSourcesFor,
  sumModelUsage,
  type UsageUpdate,
  userContent,
} from "./agent.js";
export { Channel, normalizeResult, STOPPED_CODE, toAgentSdk } from "./agui.js";
export { CardBroker, type CardEvents, MAX_ANSWER } from "./cards.js";
export { findTranscript, PROJECTS_ROOT, sessionCwd, transcriptCwd } from "./cwd.js";
export { claudeSources, type DefaultModelSources, defaultModel, modelName } from "./default-model.js";
export {
  blobLines,
  branchBase,
  cacheRepo,
  type DiffLine,
  diffSince,
  diffTrees,
  type FileDiff,
  type Hunk,
  hasBlob,
  hunkOf,
  revertHunk,
  snapshot,
  storeBlob,
  treeOf,
} from "./diff.js";
export {
  AuthError,
  assertAccount,
  assertSubscription,
  buildSdkEnv,
  DEFAULT_TOKEN_FILE,
  loadToken,
  STRIPPED_CREDENTIALS,
} from "./env.js";
export type { Feature } from "./feature.js";
export type {
  Chapter,
  FirstRead,
  FirstReadAsk,
  FirstReadReply,
  FirstReadRequest,
  PictureProp,
  ReadSignals,
  Scene,
  SuggestedComment,
} from "./first-read.js";
export { pictureOf, signalsOf } from "./first-read.js";
export { folderSettings, trustFingerprint } from "./folder-settings.js";
export type {
  AskRequest,
  Handoff,
  HandoffChecks,
  HandoffOutline,
  HandoffRequest,
  OpenPull,
  TestRun,
} from "./handoff.js";
export {
  askAnswerOf,
  askSessionReadRequest,
  HANDOFF_TIMEOUT_MS,
  handoffMarkdown,
  handoffReadRequest,
  outlineOf,
  readHandoff,
} from "./handoff.js";
export {
  findInTranscript,
  historyMessages,
  historyPreview,
  type InfoFn,
  type ListFn,
  listHistory,
  type MessagesFn,
  promptText,
  recentFolders,
  rewindPoint,
  SESSION_ID,
  type SearchOptions,
  searchHistory,
  sessionTitle,
  storedMessages,
  toUIMessages,
} from "./history.js";
export { askHost, type Host, type HostProcess, WATCHDOG_GRACE_MS } from "./host-ask.js";
export { type Plan, type PlanPhase, readPlan } from "./plan.js";
export type {
  AnswerMsg,
  ApprovalAnswer,
  ApprovalCard,
  BashResult,
  Card,
  CardAnswer,
  EffortLevel,
  FolderSettings,
  HostMsg,
  ImageInput,
  MainMsg,
  ModelOption,
  Question,
  QuestionAnswer,
  QuestionCard,
  QuestionOption,
  RateLimit,
  RecentFolder,
  SessionMatch,
  SlashCommandInfo,
  StoredSession,
  SubagentInfo,
  SubagentStatus,
  SubagentStep,
  TrustAnswer,
  TrustCard,
  UsageInfo,
} from "./protocol.js";
export { BASH_FLAG, EFFORT_LEVELS, EMPTY_USAGE, NOTICE_FLAG, SEARCH_MIN } from "./protocol.js";
export type {
  Answer,
  AskThread,
  PullAskReply,
  PullAskRequest,
  PushRead,
  PushReadAsk,
  QuestionAsk,
  ThreadNote,
  ThreadSuggestion,
  ThreadsAsk,
} from "./pull-ask.js";
export { NEXT_STEPS } from "./pull-ask.js";
export type { ReadOnlyConfig, ReadOnlyReply, ReadOnlyRequest, ReadQuery } from "./read-only.js";
export { readOnlyReplyOf, runReadOnly } from "./read-only.js";
export { SubagentTracker } from "./subagents.js";
export { type LaunchSpec, type NextSession, nextSession, type SwitchFacts, type SwitchTarget } from "./switch.js";
export { Transcript } from "./transcript.js";
