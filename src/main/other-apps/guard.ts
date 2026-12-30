// What guards the user while Claude uses other apps on the computer (plan CU2): which apps a session may use, which none
// may, and what stops Claude. Every look, click and key goes through `use`, so nothing reaches an app past it.

import type { OtherApp } from "@moonvane/core/protocol";
import type { StopKey } from "./stop-key.js";

/** An app, and on Linux the program it runs: an entry with a name of its own can open the desktop's settings. */
type Asked = OtherApp & { program?: string };

/** Whether one of `names` is the app's id or its program's name, or begins it: `org.keepassxc` and `bitwarden-2026.1.AppImage`. */
const covers = (names: string[], { id, program = "" }: Pick<Asked, "id" | "program">): boolean =>
  // A program without an id goes by its path, and a snap's id holds its name twice (`bitwarden_bitwarden`).
  [id, program]
    .map((its) => its.slice(its.lastIndexOf("/") + 1).toLowerCase())
    .flatMap((its) => [its, ...its.split("_")])
    .some((its) =>
      names.some((name) => its === name || (its.startsWith(name) && /[-_.]/.test(its.charAt(name.length)))),
    );

/**
 * They hold passwords, or decide what an app may do. MoonVane is one, installed or run from the repository: Claude could
 * answer its own cards there.
 */
const NEVER = [
  ...["com.snuffish.moonvane", "com.github.electron"],
  ...["com.1password", "com.agilebits", "com.bitwarden", "com.lastpass", "com.dashlane", "me.proton.pass"],
  ...["org.keepassxc.keepassxc", "com.apple.passwords", "com.apple.keychainaccess"],
  ...["com.apple.systempreferences", "com.apple.securityagent", "com.apple.loginwindow"],
  ...["com.apple.localauthentication", "com.apple.usernotificationcenter", "com.apple.coreservices.uiagent"],
  // Linux: the id of an app's entry, or its program's name.
  ...["moonvane"],
  ...["1password", "com.onepassword", "bitwarden", "me.proton.pass", "proton-pass", "enpass"],
  ...["keepassxc", "keepass", "keepass2", "org.keepassxc", "org.gnome.world.secrets", "secrets", "gnome-secrets"],
  ...["org.gnome.seahorse", "seahorse", "org.kde.kwalletmanager", "org.kde.kwalletmanager5", "kwalletmanager"],
  ...["kwalletmanager5", "kwalletd5", "kwalletd6", "com.belmoussaoui.authenticator", "nm-connection-editor"],
  ...["org.gnome.settings", "gnome-control-center", "ca.desrt.dconf-editor", "dconf-editor"],
  ...[
    "systemsettings",
    "systemsettings5",
    "kcmshell5",
    "kcmshell6",
    "kdesystemsettings",
    "org.kde.systemsettings",
    "cinnamon-settings",
  ],
  ...["xfce4-settings-manager", "mate-control-center", "lxqt-config"],
  // The desktops themselves, and the windows where they ask you something.
  ...["org.gnome.shell", "gnome-shell", "plasmashell", "org.kde.plasmashell", "kwin_wayland"],
  ...["kwin_x11", "cinnamon", "xdg-desktop-portal", "org.freedesktop.impl.portal"],
  ...["gcr-prompter", "gcr4-ssh-askpass", "gnome-keyring", "pinentry", "ksshaskpass", "polkit"],
  ...["lxqt-policykit-agent", "org.kde.polkit-kde-authentication-agent-1"],
];

/** Whether no session may ever use the app. */
export const isNever = (app: Pick<Asked, "id" | "program">): boolean => covers(NEVER, app);

export class AppGuard {
  /** The apps each session may use, by id. */
  private readonly allowed = new Map<string, Set<string>>();
  /** The turn that runs in each session, and whether it has used an app. */
  private readonly turns = new Map<string, { stop: AbortController; uses: boolean }>();
  /** MoonVane has the stop key, or has asked for it: for as long as a turn uses an app. */
  private held: { ready: Promise<void>; off: AbortController } | null = null;

  constructor(
    private readonly key: StopKey,
    /** The user stopped this session while it used an app: its turn has to end too, or Claude would just go on. */
    private readonly onStop: (session: string) => void,
  ) {}

  /** Why no session may use `app`; null when the user can allow it. */
  refusal(app: Asked): string | null {
    return isNever(app)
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
    turn.uses = true;
    this.held ??= this.hold();
    await unlessStopped(this.held.ready, signal);
    signal.throwIfAborted();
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

  private hold() {
    const off = new AbortController();
    const over = () => {
      off.abort();
      if (this.held === held) this.held = null;
    };
    const lost = () => {
      over();
      this.stopAll();
    };
    const held = { off, ready: this.key.hold({ pressed: () => this.stopAll(), lost }, off.signal) };
    // The next use asks for it again. What waits for this one says why it failed, and has used nothing.
    held.ready.catch(() => {
      if (this.held !== held) return;
      over();
      for (const turn of this.turns.values()) turn.uses = false;
    });
    return held;
  }

  private letGo(): void {
    if (!this.held || [...this.turns.values()].some((turn) => turn.uses)) return;
    this.held.off.abort();
    this.held = null;
  }

  private stopAll(): void {
    for (const [session, { uses }] of [...this.turns]) if (uses) this.end(session);
  }
}

/** The desktop can ask the user for the key, who may answer much later or stop Claude instead. */
async function unlessStopped(ready: Promise<void>, signal: AbortSignal): Promise<void> {
  const over = new AbortController();
  const stop = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), { signal: over.signal }),
  );
  try {
    await Promise.race([ready, stop]);
  } finally {
    over.abort();
  }
}

const stopped = () => new Error("This was stopped. Some of it may have been done.");
