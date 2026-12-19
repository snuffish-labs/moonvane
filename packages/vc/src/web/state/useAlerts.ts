import { useState } from "react";
import {
  type AlertSettings,
  loadAlerts,
  newAudioContext,
  notificationsSupported,
  playTone,
  saveAlerts,
} from "./attention";

const permission = (): NotificationPermission | "unsupported" =>
  notificationsSupported() ? Notification.permission : "unsupported";

/**
 * The phone ⋯ menu's one alerts toggle, over the alerts settings.
 * Permission is asked on the user's click, never on load.
 */
export function useAlerts() {
  const [alerts, setAlerts] = useState<AlertSettings>(loadAlerts);
  const [perm, setPerm] = useState(permission);
  // The browser's permission prompt takes focus from the page: the menu must not close under it.
  const [asking, setAsking] = useState(false);

  const update = (next: AlertSettings) => {
    setAlerts(next);
    saveAlerts(next);
  };

  const toggleNotify = async (on: boolean) => {
    if (!on || !notificationsSupported()) return update({ ...alerts, notify: false });
    let p = Notification.permission;
    if (p === "default") {
      setAsking(true);
      try {
        p = await Notification.requestPermission();
      } catch {
        p = Notification.permission;
      } finally {
        setAsking(false);
      }
    }
    setPerm(p);
    update({ ...loadAlerts(), notify: p === "granted" });
  };

  const toggleSound = (on: boolean) => {
    update({ ...alerts, sound: on });
    if (!on) return;
    // A sample, so the user knows what to listen for.
    const ctx = newAudioContext();
    if (ctx) {
      playTone(ctx);
      setTimeout(() => void ctx.close?.()?.catch?.(() => undefined), 1000);
    }
  };

  /** Everything on or everything off: the ⋯ menu's one checkbox. Notifications only where the browser allows them. */
  const toggleAll = async (on: boolean) => {
    if (!on) return update({ notify: false, sound: false });
    toggleSound(true);
    if (perm !== "unsupported" && perm !== "denied") await toggleNotify(true);
  };

  return {
    asking,
    on: alerts.notify || alerts.sound,
    /** Reads the browser's permission again (it may have changed in the site settings). */
    refresh: () => setPerm(permission()),
    toggleAll,
  };
}
