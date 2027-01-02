// MoonVane's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in. Page-safe shapes are also in `@moonvane/core/protocol`. The profile's JSON-file helpers are
// only in `@moonvane/core/json-file`, so a module the window also imports doesn't pull this whole index into its bundle.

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
  type UsageUpdate,
  userContent,
} from "./agent/agent.js";
export { Channel, normalizeResult, STOPPED_CODE, toAgentSdk } from "./agent/agui.js";
export { SubagentTracker } from "./agent/subagents.js";
export { CardBroker, type CardEvents, MAX_ANSWER } from "./cards/cards.js";
export { claudeSources, type DefaultModelSources, defaultModel, modelName } from "./claude-code/default-model.js";
export {
  AuthError,
  assertAccount,
  assertSubscription,
  buildSdkEnv,
  DEFAULT_TOKEN_FILE,
  loadToken,
  promptWithSubscription,
  STRIPPED_CREDENTIALS,
  type SubscriptionPromptOpts,
} from "./claude-code/env.js";
export type { ClaudeFeature } from "./claude-code/feature.js";
export { folderSettings, trustFingerprint } from "./claude-code/folder-settings.js";
export { findTranscript, PROJECTS_ROOT, sessionCwd, transcriptCwd } from "./conversation/cwd.js";
export {
  findInTranscript,
  historyAround,
  historyMessages,
  historyPreview,
  type InfoFn,
  isHistorySessionId,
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
} from "./conversation/history.js";
export { sumModelUsage } from "./conversation/stored-usage.js";
export { Transcript } from "./conversation/transcript.js";
export type { SessionFeature, ToolDef, ToolGroup, ToolResult } from "./feature.js";
export { type LocalMcpBridge, type McpHttpServerConfig, startLocalMcpBridge } from "./mcp/local-bridge.js";
export type {
  AskRequest,
  Handoff,
  HandoffChecks,
  HandoffOutline,
  HandoffRequest,
  OpenPull,
  TestRun,
} from "./plans/handoff.js";
export {
  askAnswerOf,
  askSessionReadRequest,
  editedOutlineOf,
  HANDOFF_TIMEOUT_MS,
  handoffMarkdown,
  handoffReadRequest,
  outlineOf,
  readHandoff,
} from "./plans/handoff.js";
export { type Plan, type PlanPhase, readPlan } from "./plans/plan.js";
export type {
  AnswerMsg,
  ApprovalAnswer,
  ApprovalCard,
  ApprovalChange,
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
  SurfaceActionMsg,
  SurfaceOutcome,
  SurfaceReplyMsg,
  TrustAnswer,
  TrustCard,
  UsageInfo,
  WaitingSurface,
} from "./protocol.js";
export {
  ANTIGRAVITY_CAPABILITIES,
  BASH_FLAG,
  CLAUDE_CAPABILITIES,
  capabilitiesFor,
  EFFORT_LEVELS,
  EMPTY_USAGE,
  isProviderId,
  NOTICE_FLAG,
  PROVIDER_IDS,
  type ProviderCapabilities,
  type ProviderId,
  SEARCH_MIN,
  STEERED_FLAG,
  surfaceActionMsgOf,
  surfaceReplyMsgOf,
} from "./protocol.js";
export { type AgyStatus, agyPath, checkAgyStatus } from "./providers/antigravity/env.js";
export {
  antigravityFolderSettings,
  antigravityTrustFingerprint,
} from "./providers/antigravity/folder-settings.js";
export {
  antigravityHistoryDir,
  listAntigravityHistory,
  recordAntigravitySession,
} from "./providers/antigravity/history.js";
export {
  type AntigravityProviderDeps,
  createAntigravityProvider,
} from "./providers/antigravity/provider.js";
export { type AntigravityReadOnlyConfig, runAntigravityReadOnly } from "./providers/antigravity/read-only.js";
export { type ClaudeProviderDeps, createClaudeProvider } from "./providers/claude.js";
export type { ProviderLaunchConfig, ProviderSessionAgent, SessionProvider } from "./providers/provider.js";
export { askHost, type Host, type HostProcess, WATCHDOG_GRACE_MS } from "./read-only/host-ask.js";
export type { OpenedFile, ReadOnlyConfig, ReadOnlyReply, ReadOnlyRequest, ReadQuery } from "./read-only/read-only.js";
export { readOnlyReplyOf, runReadOnly, wrongForm } from "./read-only/read-only.js";
export {
  blobBase64,
  blobLines,
  branchBase,
  cacheRepo,
  type DiffLine,
  diffSince,
  diffTrees,
  editLines,
  type FileDiff,
  type Hunk,
  hunkOf,
  missingBlobs,
  revertHunk,
  snapshot,
  storeBlob,
  treeOf,
} from "./review/diff.js";
export { connectHostPort, connectTab, rememberedTrustOf } from "./session/host-port.js";
export {
  type AuthState,
  MOONVANE_AUTO_ALLOWED_TOOLS,
  PHASE_DONE_TOOL,
  type SessionAgentLike,
  type SessionContext,
  SessionHub,
  type SessionHubOptions,
  type SessionServerMsg,
} from "./session/hub.js";
export {
  type LaunchSpec,
  type NextSession,
  nextSession,
  type SwitchFacts,
  type SwitchTarget,
} from "./session/switch.js";
export {
  isSurfaceChunk,
  SURFACE_EVENT,
  type SurfaceClosePayload,
  type SurfaceCloseStatus,
  type SurfaceCustomChunk,
  type SurfaceOpenPayload,
  type SurfacePatchPayload,
  type SurfaceSnapshotItem,
  type SurfaceSnapshotPayload,
  surfaceCloseChunk,
  surfaceOpenChunk,
  surfacePatchChunk,
  surfaceSnapshotChunk,
  surfaceStateDeltaChunk,
} from "./surfaces/agui-events.js";
export {
  formatLiveAction,
  SurfaceBroker,
  type SurfaceBrokerEvents,
  type SurfaceOpenInput,
  type SurfaceOpenResult,
  type SurfacePatchResult,
} from "./surfaces/broker.js";
export {
  SurfaceController,
  type SurfaceControllerOpts,
  type SurfaceHubMsg,
} from "./surfaces/controller.js";
export type { DecisionDetails, DecisionOption, DecisionRecommendation } from "./surfaces/decision-details.js";
export {
  createSurfaceFeature,
  formatSurfaceDiagnostics,
  SURFACE_MCP_TOOLS,
  SURFACE_SERVER_NAME,
  type SurfaceFeatureOptions,
} from "./surfaces/feature.js";
export {
  appendSurfaceRecord,
  defaultSurfaceHistoryDir,
  readSurfaceRecords,
  type StoredSurfaceDecision,
  type StoredSurfaceScreen,
  type SurfaceHistoryRecord,
  type SurfaceHistorySummary,
  type SurfaceRecordStatus,
  summarizeSurfaceHistory,
} from "./surfaces/history-store.js";
export { CODE_DRAWING_PROMPT, SURFACE_PROMPT } from "./surfaces/prompt.js";
