// What a session told MoonVane that still holds: a new build that comes to a running session starts from this.

import type { Card, HostMsg, WaitingSurface } from "../protocol.js";

/** What holds until the session says the same kind of thing again. */
const LASTS = ["session", "mode", "background", "doing", "asked", "queued"] as const;

const isLast = (msg: HostMsg): boolean => (LASTS as readonly string[]).includes(msg.type);

export class SoFar {
  private readonly last = new Map<HostMsg["type"], HostMsg>();
  private readonly cards = new Map<string, Card>();
  private readonly surfaces = new Map<string, WaitingSurface>();
  /** Its turn, and that it is Claude's; Claude's word that the work is done comes after its turn. */
  private turn: HostMsg[] = [];
  private done: HostMsg[] = [];
  /** That Claude Code ended in it: nothing runs there any more. */
  private gone: HostMsg[] = [];
  private claude: HostMsg[] = [];
  private ready = false;

  heard(msg: HostMsg): void {
    if (isLast(msg)) this.last.set(msg.type, msg);
    this.hearsWaiting(msg);
    if (msg.type === "ready") this.ready = true;
    if (msg.type === "started" && msg.claude) this.claude = [msg];
    if (msg.type === "turn") this.turn = [msg];
    if (msg.type === "work") {
      this.turn = [...this.turn.filter(({ type }) => type !== "work"), msg];
      this.done = [];
    }
    if (msg.type === "idle") this.turn = [];
    if (msg.type === "work-done") this.done = [msg];
    if (msg.type === "failed" && msg.gone) this.gone = [msg];
  }

  /** The messages to start from, in an order in which the session could have said them. */
  said(): HostMsg[] {
    if (!this.ready) return [];
    return [
      { type: "cards", cards: [...this.cards.values()] },
      { type: "surfaces", surfaces: [...this.surfaces.values()] },
      { type: "ready" },
      ...this.last.values(),
      ...this.claude,
      ...this.turn,
      ...this.done,
      ...this.gone,
    ];
  }

  private hearsWaiting(msg: HostMsg): void {
    if (msg.type === "cards") {
      this.cards.clear();
      for (const card of msg.cards) this.cards.set(card.id, card);
    } else if (msg.type === "card") this.cards.set(msg.card.id, msg.card);
    else if (msg.type === "card-closed") this.cards.delete(msg.id);
    else if (msg.type === "surfaces") {
      this.surfaces.clear();
      for (const surface of msg.surfaces) this.surfaces.set(surface.id, surface);
    } else if (msg.type === "surface") this.surfaces.set(msg.surface.id, msg.surface);
    else if (msg.type === "surface-closed") this.surfaces.delete(msg.id);
  }
}
