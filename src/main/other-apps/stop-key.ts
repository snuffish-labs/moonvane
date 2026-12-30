// The key that stops Claude from any program (plan CU2). A Mac and X11 give a key to the program that asks. Wayland gives
// none: there the desktop's portal asks the user the first time, and answers later. MoonVane asks the portal itself, as
// Electron's `globalShortcut` says yes before the desktop has (decision 2559). See
// https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html.

import { type Dict, inDict, PortalSession, text } from "./portal.js";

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

/** Whether the desktop has given the stop key a key: one that it knows of without a key does nothing. */
const hasKey = (shortcuts: unknown): boolean =>
  ((shortcuts ?? []) as [string, Dict][]).some(([id, its]) => id === ID && Boolean(inDict(its, "trigger_description")));

async function bind(portal: PortalSession, pressed: () => void, until: AbortSignal): Promise<void> {
  portal.heard = ({ name, types, body }) => {
    if (name === `${SHORTCUTS}.Activated` && body[1] === ID) pressed();
    if (name === `${SHORTCUTS}.ShortcutsChanged` && types === "oa(sa{sv})" && !hasKey(body[1])) portal.lost.abort();
  };
  const session = await portal.open(until);
  const key: Dict = [
    ["description", text("Stop Claude while it uses another app")],
    ["preferred_trigger", text(LINUX.trigger)],
  ];
  const bound = await portal.ask("BindShortcuts", "oa(sa{sv})sa{sv}", [session, [[ID, key]], ""], [], until);
  if (!hasKey(inDict(bound, "shortcuts"))) throw new Error("it gave MoonVane no key");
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
      let hold: PortalSession | null = null;
      const end = () => void (hold?.end() ?? Promise.resolve()).catch(onError).then(ended);
      try {
        await before;
        until.throwIfAborted();
        hold = await PortalSession.connect(address, SHORTCUTS);
        await bind(hold, pressed, until);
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
