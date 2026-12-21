// SurfaceController: connects SurfaceBroker to a session HubCore, AG-UI chunks, and main's HostMsg port.

import type { StreamChunk } from "@tanstack/ai";
import {
  type HostMsg,
  type SurfaceActionMsg,
  type SurfaceReplyMsg,
  surfaceActionMsgOf,
  surfaceReplyMsgOf,
} from "../protocol.js";
import { AGENT_STOPPED, type HubCore, replyError, type SessionClient } from "../session/hub-core.js";
import { type SurfaceSnapshotItem, surfaceSnapshotChunk } from "./agui-events.js";
import { SurfaceBroker } from "./broker.js";

import type { SurfaceHistoryRecord } from "./history-store.js";

export type SurfaceHubMsg = { type: "chunk"; chunk: StreamChunk } | { type: "error"; message: string };

export type SurfaceControllerOpts = {
  hub: HubCore<SurfaceHubMsg>;
  /** Forwards lightweight blocking-surface HostMsgs to Electron main (for Needs you). */
  onHostMsg?: (msg: HostMsg) => void;
  /** Persists surface snapshots/outcomes to the session's surface history log. */
  onRecord?: (record: Omit<SurfaceHistoryRecord, "sessionId">) => void;
  now?: () => number;
};

function formatLiveActionMessage(id: string, action: string, payload: unknown, ui?: Record<string, unknown>): string {
  const parts = [`action "${action}"`];
  if (payload !== undefined) parts.push(`payload=${JSON.stringify(payload)}`);
  if (ui && Object.keys(ui).length > 0) parts.push(`ui=${JSON.stringify(ui)}`);
  return `surface-event "${id}" { ${parts.join(" ")} }`;
}

/**
 * Coordinates a session's `SurfaceBroker` with connected renderer tabs (via AG-UI `StreamChunk`s)
 * and Electron main (via `HostMsg` for Needs you).
 */
export class SurfaceController {
  readonly broker: SurfaceBroker;

  constructor(private opts: SurfaceControllerOpts) {
    this.broker = new SurfaceBroker(
      {
        onChunk: (chunk) => this.opts.hub.broadcast({ type: "chunk", chunk }),
        onWaiting: (surface) => this.opts.onHostMsg?.({ type: "surface", surface }),
        onWaitingClosed: (id, outcome) => this.opts.onHostMsg?.({ type: "surface-closed", id, outcome }),
        onDetachedReply: (_id, _reply, replyDsl) => this.submitIfLive(replyDsl),
        onLiveAction: (id, action, payload, ui) => {
          this.submitIfLive(formatLiveActionMessage(id, action, payload, ui));
        },
        ...(opts.onRecord ? { onRecord: opts.onRecord } : {}),
      },
      opts.now,
    );
  }

  private canSubmit(): boolean {
    const agent = this.opts.hub.agent();
    return !this.opts.hub.stopped() && agent !== null && !agent.isClosed;
  }

  private submitIfLive(text: string): void {
    if (!this.canSubmit()) return;
    this.opts.hub.submit(text);
  }

  /** Sends a snapshot of all currently open surfaces to a newly attached renderer tab. */
  syncTab(client: SessionClient<SurfaceHubMsg>): void {
    const items: SurfaceSnapshotItem[] = this.broker.snapshot();
    if (items.length === 0) return;
    client.send({ type: "chunk", chunk: surfaceSnapshotChunk(items, this.opts.now?.() ?? Date.now()) });
  }

  /** Sends all currently waiting surfaces to main on host connect/reconnect. */
  syncHost(): void {
    this.opts.onHostMsg?.({ type: "surfaces", surfaces: this.broker.waitingSurfaces() });
  }

  /** Handles an inbound `surface-reply` or `surface-action` message from a tab or main; returns true if handled. */
  handleMessage(raw: unknown, client?: SessionClient<SurfaceHubMsg>): boolean {
    const replyMsg: SurfaceReplyMsg | null = surfaceReplyMsgOf(raw);
    if (replyMsg) {
      const res = this.broker.reply(replyMsg.id, replyMsg.reply);
      if (!res.ok && client) replyError(client, res.error);
      return true;
    }
    const actionMsg: SurfaceActionMsg | null = surfaceActionMsgOf(raw);
    if (actionMsg) {
      if (!this.canSubmit()) {
        if (client) replyError(client, AGENT_STOPPED);
        return true;
      }
      const ok = this.broker.action(actionMsg.id, actionMsg.action, actionMsg.payload, actionMsg.ui);
      if (!ok && client) replyError(client, `No open surface '${actionMsg.id}'`);
      return true;
    }
    return false;
  }
}
