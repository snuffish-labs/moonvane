// Klådler's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in. Page-safe shapes are also in `@kladler/core/protocol`.

export { Channel, normalizeResult, STOPPED_CODE, toAgentSdk } from "./agui.js";
export { CardBroker, type CardEvents, MAX_ANSWER } from "./cards.js";
export type {
  ApprovalCard,
  BashResult,
  Card,
  ImageInput,
  Question,
  QuestionCard,
  QuestionOption,
  SubagentInfo,
  SubagentStatus,
  SubagentStep,
  TrustCard,
} from "./protocol.js";
export { BASH_FLAG, NOTICE_FLAG } from "./protocol.js";
export { SubagentTracker } from "./subagents.js";
export { Transcript } from "./transcript.js";
