// What guards the user while Claude uses other apps on the computer (plan CU2): which apps a session may use, which none
// may, and what stops Claude. Every look, click and key goes through `use`, so nothing reaches an app past it.

import type { OtherApp } from "@moonvane/core/protocol";

/** Ids, and beginnings of ids that end in a dot. */
const covers = (ids: string[], { id }: OtherApp): boolean =>
  ids.some((one) => {
    const given = id.toLowerCase();
    return one.endsWith(".") ? given.startsWith(one) : given === one;
  });

/**
 * They hold passwords, or decide what an app may do. MoonVane is one, installed or run from the repository: Claude could
 * answer its own cards there.
 */
const NEVER = [
  ...["com.snuffish.moonvane", "com.github.electron"],
  ...["com.1password.", "com.agilebits.", "com.bitwarden.", "com.lastpass.", "com.dashlane.", "me.proton.pass."],
  ...["org.keepassxc.keepassxc", "com.apple.passwords", "com.apple.keychainaccess"],
  ...["com.apple.systempreferences", "com.apple.securityagent", "com.apple.loginwindow"],
  ...["com.apple.localauthentication.", "com.apple.usernotificationcenter", "com.apple.coreservices.uiagent"],
];

/** ⌃⌥⎋: Esc alone and other apps' own keys stay as they are (picked by Snuffish on 2026-12-29). */
const STOP_KEY = "Control+Alt+Escape";

/** A key the whole system answers to, as Electron's `globalShortcut` holds it. */
interface SystemKeys {
  register: (accelerator: string, pressed: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

export class AppGuard {
  /** The apps each session may use, by id. */
  private readonly allowed = new Map<string, Set<string>>();
  /** The turn that runs in each session, and whether it has used an app. */
  private readonly turns = new Map<string, { stop: AbortController; uses: boolean }>();
  /** MoonVane has the stop key: for as long as a turn has used an app. */
  private held = false;

  constructor(
    private readonly keys: SystemKeys,
    /** The user stopped this session while it used an app: its turn has to end too, or Claude would just go on. */
    private readonly onStop: (session: string) => void,
  ) {}

  /** Why no session may use `app`; null when the user can allow it. */
  refusal(app: OtherApp): string | null {
    return covers(NEVER, app)
      ? `MoonVane never lets Claude use ${app.name}: it holds passwords or decides what is allowed.`
      : null;
  }

  /** The user allowed `app` on its card, for as long as the session is open. */
  allow(session: string, app: OtherApp): void {
    const refusal = this.refusal(app);
    if (refusal) throw new Error(refusal);
    const apps = this.allowed.get(session) ?? new Set();
    this.allowed.set(session, apps.add(app.id));
  }

  /** A turn of the session's begins. False when it is the one that runs already. */
  begin(session: string): boolean {
    const now = this.turns.get(session);
    if (now && !now.stop.signal.aborted) return false;
    this.turns.set(session, { stop: new AbortController(), uses: false });
    this.letGo();
    return true;
  }

  /**
   * Does `act` in an app the session may use. The stop key is held from here until the turn is over (`rest`), also while
   * Claude thinks between two calls, and `signal` says it was pressed. A subagent that goes on after the turn can use no
   * app: nothing would hold the key for it.
   */
  async use<T>(session: string, app: OtherApp, act: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const refusal = this.refusal(app);
    if (refusal) throw new Error(refusal);
    if (!this.allowed.get(session)?.has(app.id))
      throw new Error(`The user hasn't allowed ${app.name} in this session.`);
    const turn = this.turns.get(session);
    if (!turn) throw new Error("Other apps can be used only during a turn, while the user can stop it.");
    const { signal } = turn.stop;
    signal.throwIfAborted();
    if (!this.held && !this.keys.register(STOP_KEY, () => this.stopAll())) {
      throw new Error("Another app holds ⌃⌥⎋, the key that stops Claude, so nothing was done.");
    }
    this.held = true;
    turn.uses = true;
    const done = await act(signal);
    signal.throwIfAborted();
    return done;
  }

  /** Says when the turn that runs now is stopped. A call takes it as it comes: a later turn isn't its own. */
  turnOf(session: string): AbortSignal {
    const turn = this.turns.get(session);
    if (!turn) throw new Error("Other apps can be used only during a turn, while the user can stop it.");
    return turn.stop.signal;
  }

  /** The user stopped the session's turn: nothing more is done in it. */
  stop(session: string): void {
    this.turns.get(session)?.stop.abort(stopped());
  }

  /** The user pressed Stop beside the app: as the key, for this session alone. */
  end(session: string): void {
    this.stop(session);
    this.onStop(session);
  }

  /** The session's turn is over. */
  rest(session: string): void {
    this.stop(session);
    this.turns.delete(session);
    this.letGo();
  }

  /** Lets go of each session that is closed: what was allowed in it is no longer. */
  prune(open: ReadonlySet<string>): void {
    for (const session of new Set([...this.allowed.keys(), ...this.turns.keys()])) {
      if (open.has(session)) continue;
      this.rest(session);
      this.allowed.delete(session);
    }
  }

  private letGo(): void {
    if (!this.held || [...this.turns.values()].some((turn) => turn.uses)) return;
    this.keys.unregister(STOP_KEY);
    this.held = false;
  }

  private stopAll(): void {
    for (const [session, { uses }] of [...this.turns]) if (uses) this.end(session);
  }
}

const stopped = () => new Error("This was stopped. Some of it may have been done.");
