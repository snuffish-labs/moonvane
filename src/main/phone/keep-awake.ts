// Keeps the computer awake while your phone may need it (plan PH7). No Electron import.

import type { Settings } from "../../shared/settings.js";
import type { SessionInfo } from "../sessions/sessions.js";

/** Electron's `powerSaveBlocker`. `prevent-app-suspension` lets the screen turn off, and a closed lid still sleeps. */
type Blocker = { start(type: "prevent-app-suspension"): number; stop(id: number): void };

type Sources = {
  settings: () => Pick<Settings, "phone" | "phoneAwake">;
  sessions: () => readonly Pick<SessionInfo, "id" | "state">[];
  working: (id: string) => boolean;
  /** Something in a session waits for you. */
  waiting: () => boolean;
};

export class KeepAwake {
  private held: number | null = null;

  constructor(
    private readonly blocker: Blocker,
    private readonly now: Sources,
  ) {}

  /** Call when a session, a card or the settings changed. */
  look(): void {
    const needed = this.needed();
    if (needed && this.held === null) this.held = this.blocker.start("prevent-app-suspension");
    else if (!needed && this.held !== null) {
      this.blocker.stop(this.held);
      this.held = null;
    }
  }

  private needed(): boolean {
    const { settings, sessions, working, waiting } = this.now;
    const { phone, phoneAwake } = settings();
    // One whose process ended mid-turn may still count as working.
    return phone && phoneAwake && (waiting() || sessions().some((s) => s.state === "running" && working(s.id)));
  }
}
