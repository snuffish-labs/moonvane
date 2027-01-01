// A session with the desktop's portal, by which Wayland gives a program what the user lets it have: a key that works
// everywhere, or a picture of a window (plan CU5). The desktop asks the user, so an answer can take as long as they do.
// See https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Request.html.

import { once } from "node:events";
import { Bus, type Call, DBusError, type Signal, type Variant } from "./dbus.js";

const PORTAL = "org.freedesktop.portal.Desktop";
const DESKTOP = "/org/freedesktop/portal/desktop";
/** What an older portal says of a method it doesn't have. */
const UNKNOWN = /\.Unknown(Interface|Method|Object)$/;

export type Dict = [string, Variant][];
export const text = (value: string): Variant => ({ type: "s", value });
export const inDict = (dict: Dict, key: string): unknown => dict.find(([its]) => its === key)?.[1].value;

const ownerOf = (program: string): string =>
  `type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='${program}'`;

/** The user said no to what the desktop asked. */
export class SaidNo extends Error {
  constructor() {
    super("you said no to it");
  }
}

/** It failed, and the portal doesn't tell why. */
export class NoReason extends Error {
  constructor() {
    super("it didn't say why");
  }
}

export class PortalSession {
  private asked = 0;
  private session: string | null = null;
  private readonly answers = new Map<string, (answer: unknown[]) => void>();
  /** Aborts when what the portal gave is gone. */
  readonly lost = new AbortController();
  /** Takes what the portal says of this session. */
  heard: ((signal: Signal) => void) | null = null;
  /** Programs beside the portal that are watched, with what to do when one quits. */
  private readonly watched = new Map<string, () => void>();

  private constructor(
    private readonly bus: Bus,
    /** What is asked for, such as `org.freedesktop.portal.ScreenCast`. */
    private readonly portal: string,
    /** The name of a `.desktop` entry that `linux-launcher.ts` writes. The desktop asks the user by the name in there. */
    private readonly appId: string,
  ) {
    bus.heard = (signal) => this.take(signal);
    void bus.gone.then(() => this.lost.abort());
  }

  static async connect(address: string, portal: string, appId: string): Promise<PortalSession> {
    return new PortalSession(await Bus.connect(address), portal, appId);
  }

  private take(signal: Signal): void {
    const { path, name, types, body } = signal;
    if (name === "org.freedesktop.portal.Request.Response" && types === "ua{sv}") this.answers.get(path)?.(body);
    if (name === "org.freedesktop.DBus.NameOwnerChanged") {
      const [program, , owner] = body;
      if (program === PORTAL) this.lost.abort();
      else if (owner === "") this.watched.get(String(program))?.();
    }
    if (body[0] === this.session) this.heard?.(signal);
    if (name === "org.freedesktop.portal.Session.Closed" && path === this.session) {
      // There is nothing left to close.
      this.session = null;
      this.lost.abort();
    }
  }

  private listen(rule: string): Promise<unknown[]> {
    const dbus = { to: "org.freedesktop.DBus", path: "/org/freedesktop/DBus" };
    return this.bus.call({ ...dbus, method: "org.freedesktop.DBus.AddMatch", types: "s", args: [rule] });
  }

  /** Calls `quit` each time the program with this name on the bus quits. */
  async watch(program: string, quit: () => void): Promise<void> {
    this.watched.set(program, quit);
    await this.listen(ownerOf(program));
  }

  /** Asks another program on the same bus. */
  call(call: Call): Promise<unknown[]> {
    return this.bus.call(call);
  }

  /** Asks the portal, and waits for what the user or the desktop answers. */
  async ask(method: string, types: string, args: unknown[], options: Dict, until: AbortSignal): Promise<Dict> {
    const token = `moonvane${++this.asked}`;
    const request = `${DESKTOP}/request/${this.bus.name.slice(1).replaceAll(".", "_")}/${token}`;
    const over = AbortSignal.any([until, this.lost.signal]);
    // Listened for first: the answer can come before the call itself returns.
    const answer = new Promise<unknown[]>((done) => this.answers.set(request, done));
    const end = once(over, "abort");
    over.throwIfAborted();
    await this.bus.call({
      ...{ to: PORTAL, path: DESKTOP, method: `${this.portal}.${method}`, types, gives: "o" },
      args: [...args, [["handle_token", text(token)], ...options]],
    });
    const [code, said] = (await Promise.race([answer, end.then(() => over.throwIfAborted())])) as [number, Dict];
    if (code === 1) throw new SaidNo();
    if (code !== 0) throw new NoReason();
    return said;
  }

  /** Starts the session, as MoonVane, and resolves with where it is. */
  async open(until: AbortSignal): Promise<string> {
    await this.bus.call({
      ...{ to: "org.freedesktop.DBus", path: "/org/freedesktop/DBus" },
      method: "org.freedesktop.DBus.StartServiceByName",
      types: "su",
      args: [PORTAL, 0],
      gives: "u",
    });
    for (const rule of [`type='signal',sender='${PORTAL}'`, ownerOf(PORTAL)]) await this.listen(rule);
    await this.bus
      .call({
        ...{ to: PORTAL, path: DESKTOP, method: "org.freedesktop.host.portal.Registry.Register" },
        ...{ types: "sa{sv}", args: [this.appId, []] },
      })
      .catch((err: unknown) => {
        // An older portal finds out by itself which app asks.
        if (!(err instanceof DBusError && UNKNOWN.test(err.kind))) throw err;
      });
    const made = await this.ask("CreateSession", "a{sv}", [], [["session_handle_token", text("moonvane")]], until);
    const session = inDict(made, "session_handle");
    if (typeof session !== "string") throw new Error("it gave no session");
    this.session = session;
    return session;
  }

  /** Resolves once the desktop has let go of what it gave, and `last` is done. */
  async end(last?: () => Promise<void>): Promise<void> {
    this.bus.heard = null;
    try {
      if (this.session && !this.bus.closed)
        await this.bus.call({ to: PORTAL, path: this.session, method: "org.freedesktop.portal.Session.Close" });
      if (!this.bus.closed) await last?.();
    } finally {
      this.bus.close();
    }
  }
}
