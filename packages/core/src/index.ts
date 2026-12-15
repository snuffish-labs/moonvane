// Klådler's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in. Page-safe shapes are also in `@kladler/core/protocol`.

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
export {
  AuthError,
  assertAccount,
  assertSubscription,
  buildSdkEnv,
  DEFAULT_TOKEN_FILE,
  loadToken,
  STRIPPED_CREDENTIALS,
} from "./env.js";
export type {
  ApprovalCard,
  BashResult,
  Card,
  EffortLevel,
  ImageInput,
  ModelOption,
  Question,
  QuestionCard,
  QuestionOption,
  RateLimit,
  SlashCommandInfo,
  SubagentInfo,
  SubagentStatus,
  SubagentStep,
  TrustCard,
  UsageInfo,
} from "./protocol.js";
export { BASH_FLAG, EFFORT_LEVELS, EMPTY_USAGE, NOTICE_FLAG } from "./protocol.js";
export { SubagentTracker } from "./subagents.js";
export { Transcript } from "./transcript.js";
