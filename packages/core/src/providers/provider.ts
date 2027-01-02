// Provider-neutral session provider contract (plan MP3).
// Each provider (Claude Code, Antigravity / ACP) wraps its own CLI/SDK transport behind `SessionProvider` and
// exposes a `ProviderSessionAgent` whose chunks, cards, and settings flow through the shared `SessionHub`.

import type { AgentEvents } from "../agent/agent.js";
import type { CardBroker } from "../cards/cards.js";
import type { SessionFeature } from "../feature.js";
import type { EffortLevel, PermissionMode, ProviderCapabilities, ProviderId, SubagentInfo } from "../protocol.js";
import type { SessionAgent } from "../session/hub-core.js";

/** A running provider-backed session agent managed by `SessionHost`. */
export type ProviderSessionAgent = SessionAgent & {
  start: () => Promise<void>;
  /** Current permission mode reported by the agent, if tracked. */
  readonly mode?: string | null;
  /** Updates additional working directories on providers that support `extraFolders`. */
  setFolders?: (folders: readonly string[]) => Promise<void>;
};

/** Provider-neutral configuration passed by `SessionHost` when launching an agent instance. */
export type ProviderLaunchConfig = {
  cwd: string;
  forkOf: string | null;
  resumeAt?: string | null | undefined;
  resume?: { id: string; fork: boolean } | null | undefined;
  title?: string | null | undefined;
  trusted: boolean;
  readOnly: boolean;
  coordinator: boolean;
  permissionMode?: PermissionMode | null | undefined;
  model?: string | null | undefined;
  effort?: EffortLevel | null | undefined;
  cards: Pick<CardBroker, "decide">;
  subagents?: readonly SubagentInfo[] | undefined;
  threadId: string;
  disallowedTools?: string[] | undefined;
  feature: SessionFeature | null;
};

/** A backend provider capable of running interactive MoonVane sessions. */
export type SessionProvider = {
  readonly id: ProviderId;
  readonly capabilities: ProviderCapabilities;
  createAgent(config: ProviderLaunchConfig, events: AgentEvents): ProviderSessionAgent;
};
