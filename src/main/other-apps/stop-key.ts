// The key that stops Claude from any program (plan CU2). A Mac and X11 give a key to the program that asks. Wayland gives
// none: there the desktop's portal asks the user the first time, and answers later. MoonVane asks the portal itself, as
// Electron's `globalShortcut` says yes before the desktop has (decision 2559). See
// https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html.

import { type Dict, inDict, NoReason, PortalSession, text } from "./portal.js";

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

const SHORTCUTS = "org.freedesktop.portal.GlobalShortcuts";
const ID = "stop-claude";
/**
 * An entry for this key alone. GNOME keeps one list of keys per app and writes over it at each ask, so under MoonVane's own
 * name this key and the one Electron holds would take each other's place.
 */
const APP_ID = "moonvane-stop-key";
/** What answers for GNOME's portal. GNOME 50's can crash as it gives a key it gave before, and starts again when asked. */
const HELPER = "org.gnome.Settings.GlobalShortcutsProvider";
/** On Snuffish's PC it crashed too early to answer in half of the asks. */
const TRIES = 5;

class HelperQuit extends Error {
  constructor() {
    super("its settings program for shortcuts quit before it answered");
  }
}

/** Whether the desktop has given the stop key a key: one that it knows of without a key does nothing. */
const hasKey = (shortcuts: unknown): boolean =>
  ((shortcuts ?? []) as [string, Dict][]).some(([id, its]) => id === ID && Boolean(inDict(its, "trigger_description")));

async function bind(portal: PortalSession, pressed: () => void, until: AbortSignal): Promise<void> {
  portal.heard = ({ name, types, body }) => {
    if (name === `${SHORTCUTS}.Activated` && body[1] === ID) pressed();
    if (name === `${SHORTCUTS}.ShortcutsChanged` && types === "oa(sa{sv})" && !hasKey(body[1])) portal.lost.abort();
  };
  const session = await portal.open(until);
  let quit = false;
  await portal.watch(HELPER, () => {
    quit = true;
  });
  const key: Dict = [
    ["description", text("Stop Claude while it uses another app")],
    ["preferred_trigger", text(LINUX.trigger)],
  ];
  const asked = portal.ask("BindShortcuts", "oa(sa{sv})sa{sv}", [session, [[ID, key]], ""], [], until);
  const bound = await asked.catch((err: unknown) => {
    // Cancel in GNOME's window gives the same answer, but leaves the helper running: that is not asked again.
    throw err instanceof NoReason && quit ? new HelperQuit() : err;
  });
  if (!hasKey(inDict(bound, "shortcuts"))) throw new Error("it gave MoonVane no key");
}

async function connectAndBind(
  address: string,
  pressed: () => void,
  until: AbortSignal,
  onError: (err: unknown) => void,
): Promise<PortalSession> {
  for (let tries = 1; ; tries++) {
    const portal = await PortalSession.connect(address, SHORTCUTS, APP_ID);
    try {
      await bind(portal, pressed, until);
      return portal;
    } catch (err) {
      await portal.end().catch(onError);
      if (!(err instanceof HelperQuit) || tries === TRIES) throw err;
    }
  }
}

/** The key on a Wayland desktop. */
export function portalKey(
  address: string,
  /** Writes the entry the desktop knows `APP_ID` by. */
  writeEntry: () => Promise<void>,
  onError: (err: unknown) => void,
): StopKey {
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
      let hold: PortalSession | null = null;
      const end = () => void (hold?.end() ?? Promise.resolve()).catch(onError).then(ended);
      try {
        await before;
        until.throwIfAborted();
        await writeEntry();
        hold = await connectAndBind(address, pressed, until, onError);
        hold.lost.signal.throwIfAborted();
        until.throwIfAborted();
      } catch (err) {
        end();
        until.throwIfAborted();
        const why = err instanceof Error ? err.message : String(err);
        const advice =
          err instanceof HelperQuit
            ? "The user may have allowed it already. Try once more; if that fails too, tell the user what happened."
            : "Tell the user to allow the shortcut when the desktop asks. If it never asks, the desktop may be too old: GNOME can since version 48.";
        throw new Error(
          `The desktop didn't give MoonVane ${chip}, the key that stops Claude, so nothing was done: ${why}. ${advice}`,
        );
      }
      hold.lost.signal.addEventListener("abort", () => !until.aborted && lost(), { once: true });
      until.addEventListener("abort", end, { once: true });
    },
  };
}
