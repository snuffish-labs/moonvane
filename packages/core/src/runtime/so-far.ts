// What a session told MoonVane that still holds: the next MoonVane that comes to a running session starts from this.

import type { Card, HostMsg, MainMsg, WaitingSurface } from "../protocol.js";

/** What holds until the session says the same kind of thing again. */
const LASTS = [
  ...["session", "mode", "effort", "background", "doing", "asked", "queued"],
  // What Claude drew of a template while no MoonVane was there to keep it in the draft.
  ...["template-draft", "template-examples"],
] as const;

/** What Claude reads when MoonVane left in the middle of a call: the new one knows nothing of it. */
const LEFT = "MoonVane closed while it did this. Some of it may be done, so look before you try again.";

const isLast = (msg: HostMsg): boolean => (LASTS as readonly string[]).includes(msg.type);

const isProposal = (msg: HostMsg): boolean => msg.type === "coordinate" && msg.call.tool === "start_sessions";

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
  /** What it asked MoonVane that has no answer yet, by the kind of the answer and the ask. */
  private readonly asks = new Map<string, HostMsg>();
  /** Those that you pressed Start for: their worktrees are there, and asked again they would be in the way. */
  private readonly begun = new Set<HostMsg>();

  heard(msg: HostMsg): void {
    if (isLast(msg)) this.last.set(msg.type, msg);
    this.hearsWaiting(msg);
    this.hearsAsk(msg);
    if (msg.type === "ready") this.ready = true;
    if (msg.type === "started" && msg.claude) {
      this.claude = [msg];
      this.gone = [];
    }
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

  /** MoonVane told the session `data`: the answer to something it asked, or anything else. */
  told(data: unknown): void {
    const { type, ask } = (data ?? {}) as { type?: unknown; ask?: unknown };
    this.asks.delete(`${type} ${ask}`);
    if (type === "started") for (const msg of this.asks.values()) if (isProposal(msg)) this.begun.add(msg);
  }

  /**
   * MoonVane leaves: what the next one is asked `again`, since nothing came of it yet, and how each other call is
   * answered, `broken` off.
   */
  leaves(): { again: HostMsg[]; broken: MainMsg[] } {
    const again: HostMsg[] = [];
    const broken: MainMsg[] = [];
    for (const msg of this.asks.values()) {
      if (msg.type === "app") broken.push({ type: "app-answered", ask: msg.ask, error: LEFT });
      else if (msg.type === "coordinate" && (!isProposal(msg) || this.begun.has(msg)))
        broken.push({ type: "coordinated", ask: msg.ask, error: LEFT });
      else again.push(msg);
    }
    for (const { ask, type } of broken as { ask: unknown; type: string }[]) this.asks.delete(`${type} ${ask}`);
    return { again, broken };
  }

  private hearsAsk(msg: HostMsg): void {
    if (msg.type === "phase-done" && msg.ask !== undefined) this.asks.set(`phase-done-reply ${msg.ask}`, msg);
    if (msg.type === "coordinate") this.asks.set(`coordinated ${msg.ask}`, msg);
    if (msg.type === "app") this.asks.set(`app-answered ${msg.ask}`, msg);
    // Nobody waits for those any more.
    if (msg.type === "app-stop") for (const [key, { type }] of this.asks) if (type === "app") this.asks.delete(key);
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
