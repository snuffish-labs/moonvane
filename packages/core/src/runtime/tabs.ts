import { type Clock, writeStderr } from "./lifecycle.js";

export const DISCONNECT_GRACE_MS = 30_000;

export type TabClient<M = unknown> = { send: (msg: M) => void };

export type TabsOptions = {
  graceMs?: number | undefined;
  onChanged?: ((n: number) => void) | undefined;
  onLost: () => void;
};

function msgLabel(msg: unknown): string {
  if (typeof msg === "object" && msg !== null && "type" in msg && typeof msg.type === "string") {
    return msg.type;
  }
  return "unknown";
}

/** The open browser tabs. When the last one goes, `onLost` runs after a grace period unless a tab comes back. */
export class Tabs<M = unknown> {
  private clients = new Set<TabClient<M>>();
  private grace: unknown = null;

  constructor(
    private clock: Clock,
    private opts: TabsOptions,
  ) {}

  get size(): number {
    return this.clients.size;
  }

  broadcast(msg: M): void {
    for (const c of this.clients) {
      try {
        c.send(msg);
      } catch (e) {
        // MoonVane's main process is a tab too: losing it in silence takes the session out of Needs you (issue #249).
        const detail = e instanceof Error ? e.message : String(e);
        writeStderr(`moonvane: dropped a tab whose ${msgLabel(msg)} message failed: ${detail}\n`);
        this.clients.delete(c);
      }
    }
  }

  /** A tab connected: cancel the grace timer, then send it `hello`. */
  connect(client: TabClient<M>, hello: M): void {
    this.clients.add(client);
    if (this.grace !== null) {
      this.clock.clearTimeout(this.grace);
      this.grace = null;
    }
    client.send(hello);
    this.opts.onChanged?.(this.clients.size);
  }

  disconnect(client: TabClient<M>): void {
    if (!this.clients.delete(client)) return;
    this.opts.onChanged?.(this.clients.size);
    if (this.clients.size > 0 || this.grace !== null) return;
    this.grace = this.clock.setTimeout(() => {
      this.grace = null;
      if (this.clients.size === 0) this.opts.onLost();
    }, this.opts.graceMs ?? DISCONNECT_GRACE_MS);
  }
}
