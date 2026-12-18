import { writeStderr, type Clock } from "../cli/lifecycle.js";
import type { ServerMsg } from "../../shared/protocol.js";
import type { Client } from "./hub-types.js";

export const DISCONNECT_GRACE_MS = 30_000;

/** The open browser tabs. When the last one goes, `onLost` runs after a grace period unless a tab comes back. */
export class Tabs {
  private clients = new Set<Client>();
  private grace: unknown = null;

  constructor(
    private clock: Clock,
    private opts: { graceMs?: number; onChanged?: (n: number) => void; onLost: () => void },
  ) {}

  get size(): number {
    return this.clients.size;
  }

  broadcast(msg: ServerMsg): void {
    for (const c of this.clients) {
      try {
        c.send(msg);
      } catch (e) {
        // Klådler's main process is a tab too: losing it in silence takes the session out of Needs you (issue #249).
        writeStderr(`vc: dropped a tab whose ${msg.type} message failed: ${(e as Error).message}\n`);
        this.clients.delete(c);
      }
    }
  }

  /** A tab connected: cancel the grace timer, then send it `hello`. */
  connect(client: Client, hello: ServerMsg): void {
    this.clients.add(client);
    if (this.grace !== null) {
      this.clock.clearTimeout(this.grace);
      this.grace = null;
    }
    client.send(hello);
    this.opts.onChanged?.(this.clients.size);
  }

  disconnect(client: Client): void {
    if (!this.clients.delete(client)) return;
    this.opts.onChanged?.(this.clients.size);
    if (this.clients.size > 0 || this.grace !== null) return;
    this.grace = this.clock.setTimeout(() => {
      this.grace = null;
      if (this.clients.size === 0) this.opts.onLost();
    }, this.opts.graceMs ?? DISCONNECT_GRACE_MS);
  }
}
