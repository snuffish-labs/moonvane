// What guards the user while Claude uses other apps on the computer (plan CU2): which apps a session may use, which none
// may, and what stops Claude. Every look, click and key goes through `use`, so nothing reaches an app past it.

/** An app as the system names it: its bundle id on the Mac. */
export interface OtherApp {
  id: string;
  name: string;
}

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

/** Allowing one of these allows any command, so its card says so. */
const RUNS_COMMANDS = [
  ...["com.apple.terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "net.kovidgoyal.kitty"],
  ...["org.alacritty", "com.github.wez.wezterm", "dev.warp."],
  ...["com.microsoft.vscode", "com.microsoft.vscodeinsiders", "com.jetbrains.", "com.apple.dt.xcode", "dev.zed."],
  ...["com.apple.scripteditor2", "com.apple.automator", "com.apple.shortcuts", "com.apple.finder"],
  ...["com.anthropic.", "com.openai."],
];

export const runsCommands = (app: OtherApp): boolean => covers(RUNS_COMMANDS, app);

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
  private readonly going = new Set<{ session: string; stop: AbortController }>();

  constructor(
    private readonly keys: SystemKeys,
    /** MoonVane's own id. */
    private readonly own: string,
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

  /** Does `act` in an app the session may use. The stop key is held meanwhile, and `signal` says it was pressed. */
  async use<T>(session: string, app: OtherApp, act: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const refusal = this.refusal(app);
    if (refusal) throw new Error(refusal);
    if (!this.allowed.get(session)?.has(app.id))
      throw new Error(`The user hasn't allowed ${app.name} in this session.`);
    if (this.going.size === 0 && !this.keys.register(STOP_KEY, () => this.stopAll())) {
      throw new Error("Another app holds ⌃⌥⎋, the key that stops Claude, so nothing was done.");
    }
    const one = { session, stop: new AbortController() };
    this.going.add(one);
    try {
      const done = await act(one.stop.signal);
      one.stop.signal.throwIfAborted();
      return done;
    } finally {
      this.going.delete(one);
      if (this.going.size === 0) this.keys.unregister(STOP_KEY);
    }
  }

  /** The user stopped one session, by its Stop. */
  stop(session: string): void {
    for (const one of this.going) if (one.session === session) one.stop.abort(stopped());
  }

  /** The session is closed: what was allowed in it is no longer. */
  forget(session: string): void {
    this.stop(session);
    this.allowed.delete(session);
  }

  private stopAll(): void {
    for (const { stop } of this.going) stop.abort(stopped());
  }
}

const stopped = () => new Error("The user stopped this. Some of it may have been done.");
