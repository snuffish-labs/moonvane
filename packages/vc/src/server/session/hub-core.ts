import type { HubCore as CoreHubCore } from "@kladler/core/session-runtime";
import type { ServerMsg } from "../../shared/protocol.js";
import type { AgentLike, HubOptions } from "./hub-types.js";

export { AGENT_STOPPED, replyError } from "@kladler/core/session-runtime";

/** What the Hub's controllers (screens, settings, session switching) may read and do on it. */
export type HubCore = CoreHubCore<ServerMsg, HubOptions, AgentLike>;
