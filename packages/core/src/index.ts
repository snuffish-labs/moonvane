// Klådler's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in.
export { Channel, normalizeResult, STOPPED_CODE, toAgentSdk } from "./agui.js";
export { type SubagentInfo, type SubagentStatus, type SubagentStep, SubagentTracker } from "./subagents.js";
