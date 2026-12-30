// The key that stops Claude from any program (plan CU2). A Mac and X11 give a key to the program that asks. Wayland gives
// none: there the desktop's portal asks the user the first time, and answers later. MoonVane asks the portal itself, as
// Electron's `globalShortcut` says yes before the desktop has (decision 2559). See
// https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html.

import { once } from "node:events";
import { Bus, DBusError, type Signal, type Variant } from "./dbus.js";

export interface StopKey {
  /** Resolves once the key works, and rejects when it can't. It is held until `until` aborts. */
  hold: (on: { pressed: () => void; lost: () => void }, until: AbortSignal) => Promise<void>;
}

/** Keys the whole system answers to, as Electron's `globalShortcut` holds them. */
interface SystemKeys {
  register: (accelerator: string, pressed: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

/** ⌃⌥⎋ was picked by Snuffish on 2026-12-29, and Ctrl+Alt+. on 2026-12-30: GNOME uses Ctrl+Alt+Esc itself. */
const MAC = { chip: "⌃⌥⎋", accelerator: "Control+Alt+Escape" };
const LINUX = { chip: "Ctrl+Alt+.", accelerator: "Control+Alt+.", trigger: "CTRL+ALT+period" };

/** The key on a Mac or on X11, where the system says at once whether MoonVane got it. */
export function systemKey(keys: SystemKeys, platform: NodeJS.Platform): StopKey {
  const { chip, accelerator } = platform === "darwin" ? MAC : LINUX;
  return {
    hold: async ({ pressed }, until) => {
      if (!keys.register(accelerator, pressed))
        throw new Error(`Another app holds ${chip}, the key that stops Claude, so nothing was done.`);
      until.addEventListener("abort", () => keys.unregister(accelerator), { once: true });
    },
  };
}

const PORTAL = "org.freedesktop.portal.Desktop";
const DESKTOP = "/org/freedesktop/portal/desktop";
const SHORTCUTS = "org.freedesktop.portal.GlobalShortcuts";
/** The name of its `.desktop` entry, which `linux-launcher.ts` writes. The desktop asks the user by the name in there. */
const APP_ID = "moonvane";
const ID = "stop-claude";
/** What an older portal says of a method it doesn't have. */
const UNKNOWN = /\.Unknown(Interface|Method|Object)$/;

const text = (value: string): Variant => ({ type: "s", value });
type Dict = [string, Variant][];
const inDict = (dict: Dict, key: string): unknown => dict.find(([its]) => its === key)?.[1].value;

/** Whether the desktop has given the stop key a key: one that it knows of without a key does nothing. */
const hasKey = (shortcuts: unknown): boolean =>
  ((shortcuts ?? []) as [string, Dict][]).some(([id, its]) => id === ID && Boolean(inDict(its, "trigger_description")));

/** One hold of the key: a connection to the portal and its session there. */
class PortalHold {
  private asked = 0;
  private session: string | null = null;
  private readonly answers = new Map<string, (answer: unknown[]) => void>();
  readonly lost = new AbortController();

  constructor(
    private readonly bus: Bus,
    private readonly pressed: () => void,
  ) {
    bus.heard = (signal) => this.take(signal);
    void bus.gone.then(() => this.lost.abort());
  }

  private take({ path, name, types, body }: Signal): void {
    if (name === "org.freedesktop.portal.Request.Response" && types === "ua{sv}") this.answers.get(path)?.(body);
    if (name === "org.freedesktop.DBus.NameOwnerChanged" && body[0] === PORTAL) this.lost.abort();
    if (name === "org.freedesktop.portal.Session.Closed" && path === this.session) this.lost.abort();
    if (body[0] !== this.session) return;
    if (name === `${SHORTCUTS}.Activated` && body[1] === ID) this.pressed();
    if (name === `${SHORTCUTS}.ShortcutsChanged` && types === "oa(sa{sv})" && !hasKey(body[1])) this.lost.abort();
  }

  /** Asks the portal, and waits for what the user or the desktop answers. */
  private async ask(method: string, types: string, args: unknown[], options: Dict, until: AbortSignal): Promise<Dict> {
    const token = `moonvane${++this.asked}`;
    const request = `${DESKTOP}/request/${this.bus.name.slice(1).replaceAll(".", "_")}/${token}`;
    const over = AbortSignal.any([until, this.lost.signal]);
    // Listened for first: the answer can come before the call itself returns.
    const answer = new Promise<unknown[]>((done) => this.answers.set(request, done));
    const end = once(over, "abort");
    over.throwIfAborted();
    await this.bus.call({
      ...{ to: PORTAL, path: DESKTOP, method: `${SHORTCUTS}.${method}`, types, gives: "o" },
      args: [...args, [["handle_token", text(token)], ...options]],
    });
    const [code, said] = (await Promise.race([answer, end.then(() => over.throwIfAborted())])) as [number, Dict];
    if (code !== 0) throw new Error(code === 1 ? "you said no to it" : "it didn't say why");
    return said;
  }

  async bind(until: AbortSignal): Promise<void> {
    const match = `type='signal',sender='${PORTAL}'`;
    const owner = `type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='${PORTAL}'`;
    const dbus = { to: "org.freedesktop.DBus", path: "/org/freedesktop/DBus" };
    await this.bus.call({
      ...dbus,
      method: "org.freedesktop.DBus.StartServiceByName",
      types: "su",
      args: [PORTAL, 0],
      gives: "u",
    });
    for (const rule of [match, owner])
      await this.bus.call({ ...dbus, method: "org.freedesktop.DBus.AddMatch", types: "s", args: [rule] });
    await this.bus
      .call({
        ...{ to: PORTAL, path: DESKTOP, method: "org.freedesktop.host.portal.Registry.Register" },
        ...{ types: "sa{sv}", args: [APP_ID, []] },
      })
      .catch((err: unknown) => {
        // An older portal finds out by itself which app asks.
        if (!(err instanceof DBusError && UNKNOWN.test(err.kind))) throw err;
      });
    const made = await this.ask("CreateSession", "a{sv}", [], [["session_handle_token", text("moonvane")]], until);
    const session = inDict(made, "session_handle");
    if (typeof session !== "string") throw new Error("it gave no session");
    this.session = session;
    const key: Dict = [
      ["description", text("Stop Claude while it uses another app")],
      ["preferred_trigger", text(LINUX.trigger)],
    ];
    const bound = await this.ask("BindShortcuts", "oa(sa{sv})sa{sv}", [session, [[ID, key]], ""], [], until);
    if (!hasKey(inDict(bound, "shortcuts"))) throw new Error("it gave MoonVane no key");
  }

  /** Resolves once the desktop has let go of the key, or the next hold could find it taken. */
  async end(): Promise<void> {
    this.bus.heard = null;
    try {
      if (this.session && !this.bus.closed)
        await this.bus.call({ to: PORTAL, path: this.session, method: "org.freedesktop.portal.Session.Close" });
    } finally {
      this.bus.close();
    }
  }
}

/** The key on a Wayland desktop. */
export function portalKey(address: string, onError: (err: unknown) => void): StopKey {
  const { chip } = LINUX;
  /** The hold before this one is wholly over: the desktop could find the key taken by it. */
  let over: Promise<void> = Promise.resolve();
  return {
    hold: async ({ pressed, lost }, until) => {
      const before = over;
      let ended: () => void = () => undefined;
      over = new Promise((resolve) => {
        ended = resolve;
      });
      let hold: PortalHold | null = null;
      const end = () => void (hold?.end() ?? Promise.resolve()).catch(onError).then(ended);
      try {
        await before;
        until.throwIfAborted();
        hold = new PortalHold(await Bus.connect(address), pressed);
        await hold.bind(until);
        hold.lost.signal.throwIfAborted();
        until.throwIfAborted();
      } catch (err) {
        end();
        until.throwIfAborted();
        const why = err instanceof Error ? err.message : String(err);
        throw new Error(
          `The desktop didn't give MoonVane ${chip}, the key that stops Claude, so nothing was done: ${why}. Tell the user to allow the shortcut when the desktop asks. If it doesn't ask, it is under MoonVane in the desktop's settings; GNOME has it since version 48.`,
        );
      }
      hold.lost.signal.addEventListener("abort", () => !until.aborted && lost(), { once: true });
      until.addEventListener("abort", end, { once: true });
    },
  };
}
