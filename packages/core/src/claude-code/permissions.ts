// Adapts Claude Code's `CanUseTool` callback onto MoonVane's provider-neutral `CardBroker.decide`.

import type { CanUseTool, PermissionResult, PermissionUpdate } from "@anthropic-ai/claude-agent-sdk";
import { type CardBroker, type PermissionDecision, toolKindOf } from "../cards/cards.js";
import type { SuggestedRule } from "../cards/kinds.js";

/**
 * The allow rules Claude Code suggests; empty when it suggests a mode or folder change too, which rules don't cover.
 * Undefined stays undefined so CardBroker knows Claude Code gave no suggestions at all (e.g. a user hook).
 */
function suggestedRulesOf(suggestions: PermissionUpdate[] | undefined): readonly SuggestedRule[] | undefined {
  if (suggestions === undefined) return undefined;
  return suggestions.every((one) => one.type === "addRules" && one.behavior === "allow")
    ? suggestions.flatMap((one) => (one.type === "addRules" ? one.rules : []))
    : [];
}

function toPermissionResult(decision: PermissionDecision): PermissionResult {
  return decision.allow
    ? { behavior: "allow", updatedInput: decision.updatedInput }
    : { behavior: "deny", message: decision.message };
}

/** Exposes a `CardBroker` as a Claude Agent SDK `CanUseTool` callback. */
export function asClaudeCanUseTool(cards: Pick<CardBroker, "decide">): CanUseTool {
  return async (toolName, input, opts) =>
    toPermissionResult(
      await cards.decide({
        toolCallId: opts.toolUseID,
        tool: toolName,
        kind: toolKindOf(toolName),
        input,
        fromMoonVaneMcp: opts.mcpServer?.source === "sdk",
        agentId: opts.agentID,
        suggestedRules: suggestedRulesOf(opts.suggestions),
        blockedPath: opts.blockedPath,
        decisionReason: opts.decisionReason,
        matchedAskRule: Boolean(opts.matchedAskRule),
        suppressAlways: opts.suppressAlwaysAllowRule === true,
        defaultToNo: opts.defaultToNo === true,
        signal: opts.signal,
      }),
    );
}
