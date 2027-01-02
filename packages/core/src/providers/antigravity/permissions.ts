// Bridges ACP `session/request_permission` callbacks onto MoonVane's provider-neutral `CardBroker.decide` (plan MP5).
// Enforces MoonVane MCP verification (only tools served by our own LocalMcpBridge qualify as `fromMoonVaneMcp`) and
// send/open-app guards (never selecting `allow_always` inside `agy`, since MoonVane owns Always persistence).

import { type CardBroker, OPENS_REASON, SENDS_REASON, toolKindOf } from "../../cards/cards.js";
import { isWorkspaceEdit } from "../../cards/kinds.js";
import { callSends } from "../../cards/sends.js";
import type { ToolGroup } from "../../feature.js";
import { OPEN_OTHER_APP_TOOL } from "../../protocol.js";
import type { AcpPermissionOption, AcpPermissionRequest, AcpPermissionResponse } from "../acp/protocol.js";
import { normalizeAcpTool } from "../acp/translate.js";

export type AcpPermissionBridgeOptions = {
  cards: Pick<CardBroker, "decide">;
  /** Tool groups actually hosted on this session's `LocalMcpBridge` (the only tools trusted as `fromMoonVaneMcp`). */
  localGroups: readonly ToolGroup[];
  /** True for coordinator-started or scheduled sessions: remote sends must always prompt unless repo Always allows. */
  asksToSend: boolean;
  /** True for scheduled runs with no user present when opening another app. */
  scheduled: boolean;
  /** Read-only session: only Read/Grep/Glob and MoonVane's `suggest_comment` tool may run. */
  readOnly: boolean;
  /** Auto-approve ordinary in-workspace file edits while ACP stays in ask mode for send guards. */
  acceptEdits?: boolean;
  /** Session workspace root used to verify in-workspace edits when `acceptEdits` is enabled. */
  cwd?: string;
  /** Optional allowlist of canonical tool names permitted (e.g. strict read-only queries). */
  allowedTools?: ReadonlySet<string>;
};

function hostedToolNames(groups: readonly ToolGroup[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const group of groups) {
    for (const def of group.tools) {
      names.add(`mcp__${group.name}__${def.name}`);
    }
  }
  return names;
}

function pickOption(options: readonly AcpPermissionOption[], allow: boolean): AcpPermissionResponse {
  if (allow) {
    // Always select `allow_once` in ACP so `agy` never caches a broad bypass around MoonVane's CardBroker.
    const once = options.find((o) => o.kind === "allow_once");
    const fallback = options.find((o) => o.kind.startsWith("allow"));
    const picked = once ?? fallback;
    return picked
      ? { outcome: { outcome: "selected", optionId: picked.optionId } }
      : { outcome: { outcome: "cancelled" } };
  }
  const reject = options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind.startsWith("reject"));
  return reject
    ? { outcome: { outcome: "selected", optionId: reject.optionId } }
    : { outcome: { outcome: "cancelled" } };
}

/** Handles one ACP `session/request_permission` request through MoonVane's `CardBroker` and send guards. */
export async function handleAcpPermission(
  req: AcpPermissionRequest,
  opts: AcpPermissionBridgeOptions,
  signal: AbortSignal,
): Promise<AcpPermissionResponse> {
  const norm = normalizeAcpTool(
    req.toolCall.title,
    req.toolCall.kind,
    req.toolCall.rawInput ?? req.toolCall.args,
    req.toolCall.locations,
    req.toolCall.name,
  );
  const hosted = hostedToolNames(opts.localGroups);
  const fromMoonVaneMcp = hosted.has(norm.name);

  if (opts.allowedTools && !opts.allowedTools.has(norm.name)) {
    return pickOption(req.options, false);
  }
  if (opts.readOnly) {
    const allowed = norm.name === "Read" || norm.name === "Grep" || norm.name === "Glob" || fromMoonVaneMcp;
    return pickOption(req.options, allowed);
  }
  if (opts.acceptEdits && opts.cwd && isWorkspaceEdit(norm.name, norm.input, opts.cwd)) {
    return pickOption(req.options, true);
  }

  const sends = opts.asksToSend && callSends(norm.name, norm.input);
  const opensApp = norm.name === OPEN_OTHER_APP_TOOL;
  const decisionReason = opensApp ? OPENS_REASON : sends ? SENDS_REASON : undefined;

  const decision = await opts.cards.decide({
    toolCallId: req.toolCall.toolCallId,
    tool: norm.name,
    kind: toolKindOf(norm.name),
    input: norm.input,
    fromMoonVaneMcp,
    // ACP has no provider-suggested rules or user PreToolUse hooks; empty array keeps Always wider patterns active.
    suggestedRules: [],
    matchedAskRule: opensApp && opts.scheduled,
    suppressAlways: opensApp && opts.scheduled,
    ...(decisionReason ? { decisionReason } : {}),
    signal,
  });

  return pickOption(req.options, decision.allow);
}
