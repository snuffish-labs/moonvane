// Keeps the computer awake while your phone may need it (plan PH7). No Electron import.

import { asksYou } from "../../shared/cards.js";
import type { Settings } from "../../shared/settings.js";
import type { SessionInfo } from "../sessions/sessions.js";

/** Electron's `powerSaveBlocker`. `prevent-app-suspension` lets the screen turn off, and a closed lid still sleeps. */
type Blocker = { start(type: "prevent-app-suspension"): number; stop(id: number): void };

type Sources = {
  settings: () => Pick<Settings, "phone" | "phoneAwake">;
  sessions: () => readonly SessionInfo[];
  /** How many sessions are in a turn, have background work or a card that waits. */
  busy: () => number;
};

/** How long it stays awake after the last work: a coordinator is woken by it a minute later (`WAKE_MS`). */
export const LINGER_MS = 120_000;

export class KeepAwake {
  private held: number | null = null;
  private letGo: NodeJS.Timeout | undefined;

  constructor(
    private readonly blocker: Blocker,
    private readonly now: Sources,
  ) {}

  /** Call when a session, a card or the settings changed. */
  look(): void {
    const { phone, phoneAwake } = this.now.settings();
    if (!phone || !phoneAwake) this.release();
    else if (this.needed()) {
      clearTimeout(this.letGo);
      this.letGo = undefined;
      this.held ??= this.blocker.start("prevent-app-suspension");
    } else if (this.held !== null) this.letGo ??= setTimeout(() => this.release(), LINGER_MS);
  }

  private needed(): boolean {
    const { busy, sessions } = this.now;
    return busy() > 0 || sessions().some((s) => s.state === "starting" || s.readingPush || asksYou(s));
  }

  private release(): void {
    clearTimeout(this.letGo);
    this.letGo = undefined;
    if (this.held !== null) this.blocker.stop(this.held);
    this.held = null;
  }
}
