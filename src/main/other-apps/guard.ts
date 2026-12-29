// What guards the user while Claude uses other apps on the computer (plan CU2): which apps a session may use, which none
// may, and what stops Claude. Every look, click and key goes through `use`, so nothing reaches an app past it.

import type { OtherApp } from "@moonvane/core/protocol";

/** Ids, and beginnings of ids that end in a dot. */
const covers = (ids: string[], { id }: OtherApp): boolean =>
  ids.some((one) => {
    const given = id.toLowerCase();
    return one.endsWith(".") ? given.startsWith(one) : given === one;
  });

/** They hold passwords, or decide what an app may do. MoonVane is one: Claude could answer its own cards there. */
const NEVER = [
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
  /** The sessions whose turn has used an app: the stop key is held for as long as there is one. */
  private readonly using = new Map<string, AbortController>();

  constructor(
    private readonly keys: SystemKeys,
    /** MoonVane's own id. */
    private readonly own: string,
    /** The stop key was pressed while this session used an app: its turn ends too, or Claude would just go on. */
    private readonly onKey: (session: string) => void,
  ) {}

  /** Why no session may use `app`; null when the user can allow it. */
  refusal(app: OtherApp): string | null {
    return covers([...NEVER, this.own.toLowerCase()], app)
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

  /**
   * Does `act` in an app the session may use. The stop key is held from here until the turn is over (`rest`), also while
   * Claude thinks between two calls, and `signal` says it was pressed.
   */
  async use<T>(session: string, app: OtherApp, act: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const refusal = this.refusal(app);
    if (refusal) throw new Error(refusal);
    if (!this.allowed.get(session)?.has(app.id))
      throw new Error(`The user hasn't allowed ${app.name} in this session.`);
    if (this.using.size === 0 && !this.keys.register(STOP_KEY, () => this.stopAll())) {
      throw new Error("Another app holds ⌃⌥⎋, the key that stops Claude, so nothing was done.");
    }
    const { signal } = this.using.get(session) ?? this.begin(session);
    signal.throwIfAborted();
    const done = await act(signal);
    signal.throwIfAborted();
    return done;
  }

  /** The user stopped the session's turn: nothing more is done in it. */
  stop(session: string): void {
    this.using.get(session)?.abort(stopped());
  }

  /** The session's turn is over. */
  rest(session: string): void {
    // What a subagent still does goes no further either: nothing would hold the key for it.
    this.stop(session);
    if (this.using.delete(session) && this.using.size === 0) this.keys.unregister(STOP_KEY);
  }

  /** Lets go of each session that is closed: what was allowed in it is no longer. */
  prune(open: ReadonlySet<string>): void {
    for (const session of [...this.allowed.keys()]) {
      if (open.has(session)) continue;
      this.rest(session);
      this.allowed.delete(session);
    }
  }

  private begin(session: string): AbortController {
    const one = new AbortController();
    this.using.set(session, one);
    return one;
  }

  private stopAll(): void {
    for (const session of [...this.using.keys()]) {
      this.stop(session);
      this.onKey(session);
    }
  }
}

const stopped = () => new Error("This was stopped. Some of it may have been done.");
