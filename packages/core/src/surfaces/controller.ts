// SurfaceController: connects SurfaceBroker to a session HubCore, AG-UI chunks, and main's HostMsg port.

import type { StreamChunk } from "@tanstack/ai";
import {
  type HostMsg,
  type SurfaceActionMsg,
  type SurfaceReplyMsg,
  surfaceActionMsgOf,
  surfaceRefreshMsgOf,
  surfaceReplyMsgOf,
} from "../protocol.js";
import { AGENT_STOPPED, type HubCore, replyError, type SessionClient } from "../session/hub-core.js";
import { type SurfaceSnapshotItem, surfaceSnapshotChunk } from "./agui-events.js";
import { formatLiveAction, SurfaceBroker } from "./broker.js";
import { type ReadFeed, SurfaceFeeds } from "./feeds.js";
import type { SurfaceHistoryRecord } from "./history-store.js";

export type SurfaceHubMsg = { type: "chunk"; chunk: StreamChunk } | { type: "error"; message: string };

export type SurfaceControllerOpts = {
  hub: HubCore<SurfaceHubMsg>;
  /** Forwards lightweight blocking-surface HostMsgs to Electron main (for Needs you). */
  onHostMsg?: (msg: HostMsg) => void;
  /** Persists surface snapshots/outcomes to the session's surface history log. */
  onRecord?: (record: Omit<SurfaceHistoryRecord, "sessionId">) => void;
  /** Reads a feed's value for the surfaces that show it. */
  readFeed: ReadFeed;
  now?: () => number;
};

/**
 * Coordinates a session's `SurfaceBroker` with connected renderer tabs (via AG-UI `StreamChunk`s)
 * and Electron main (via `HostMsg` for Needs you).
 */
export class SurfaceController {
  readonly broker: SurfaceBroker;
  private feeds: SurfaceFeeds;

  constructor(private opts: SurfaceControllerOpts) {
    this.feeds = new SurfaceFeeds({
      read: opts.readFeed,
      push: (id, name, value) => this.broker.feed(id, name, value),
      clock: opts.hub.clock,
    });
    this.broker = new SurfaceBroker(
      {
        onChunk: (chunk) => this.opts.hub.broadcast({ type: "chunk", chunk }),
        onWaiting: (surface) => this.opts.onHostMsg?.({ type: "surface", surface }),
        onWaitingClosed: (id, outcome) => this.opts.onHostMsg?.({ type: "surface-closed", id, outcome }),
        onDetachedReply: (_id, _reply, replyDsl) => this.submitIfLive(replyDsl),
        onLiveAction: (id, action, payload, ui) => {
          this.submitIfLive(formatLiveAction(id, action, payload, ui));
        },
        onFeeds: (id, names) => this.feeds.watch(id, names),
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

  /** What stops a live action, or null once the broker has it. */
  private runAction(msg: SurfaceActionMsg): string | null {
    if (!this.canSubmit()) return AGENT_STOPPED;
    const ok = this.broker.action(msg.id, msg.action, msg.payload, msg.ui);
    return ok ? null : `No open surface '${msg.id}'`;
  }

  /** Handles an inbound surface reply, action or refresh from a tab or main; returns true if handled. */
  handleMessage(raw: unknown, client?: SessionClient<SurfaceHubMsg>): boolean {
    const replyMsg: SurfaceReplyMsg | null = surfaceReplyMsgOf(raw);
    if (replyMsg) {
      const res = this.broker.reply(replyMsg.id, replyMsg.reply);
      if (!res.ok && client) replyError(client, res.error);
      return true;
    }
    const actionMsg = surfaceActionMsgOf(raw);
    if (actionMsg) {
      const error = this.runAction(actionMsg);
      if (error && client) replyError(client, error);
      return true;
    }
    const refreshMsg = surfaceRefreshMsgOf(raw);
    if (refreshMsg) {
      if (!this.feeds.refresh(refreshMsg.id) && client)
        replyError(client, `No live data on surface '${refreshMsg.id}'`);
      return true;
    }
    return false;
  }
}
