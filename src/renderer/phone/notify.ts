// Whether this phone takes notifications (plan PH6), and how it asks you for them.

import { useCallback, useEffect, useRef, useState } from "react";
import { PHONE_PUSH } from "../../shared/phone.js";
import { errorText } from "../error-text.js";

/** You said Not now on this phone. */
const LATER = "phone.notify-later";

/** `ask`: the card on top. `later`: the link at the end. `none`: they're on, or this browser can't, or you refused it. */
type Asking = "ask" | "later" | "none";

export type Notify = { asking: Asking; problem: string | null; turnOn: () => void; notNow: () => void };

/** Only a page on the Home Screen has these on an iPhone, and only there do notifications come. */
const can = () => "PushManager" in window && "Notification" in window && "serviceWorker" in navigator;

function askingNow(): Asking {
  if (!can() || Notification.permission !== "default") return "none";
  return localStorage.getItem(LATER) === null ? "ask" : "later";
}

/** Gets this phone's address for notifications and gives it to MoonVane; the same one while nothing changed. */
async function subscribe(): Promise<void> {
  const reply = await fetch(PHONE_PUSH);
  if (!reply.ok) throw new Error(await reply.text());
  const key = await reply.text();
  await navigator.serviceWorker.register("/phone-push.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  const push = await pushManager.subscribe(options).catch(async (err: unknown) => {
    // Paired with another computer before, its address is tied to that one's key.
    const old = await pushManager.getSubscription();
    if (!old) throw err;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  });
  const kept = await fetch(PHONE_PUSH, { method: "POST", body: JSON.stringify({ push }) });
  if (!kept.ok) throw new Error(await kept.text());
}

/** `paired`: MoonVane answers this phone. An address can change, so it is given anew each time the page is shown. */
export function useNotify(paired: boolean): Notify {
  const [asking, setAsking] = useState(askingNow);
  const [problem, setProblem] = useState<string | null>(null);
  const giving = useRef(false);
  const again = useRef(false);
  /** Goes up each time this phone isn't paired: the address goes with a pairing, so the next one needs it again. */
  const pairing = useRef(0);
  /** The pairing that MoonVane last got the address in. */
  const givenIn = useRef<number | null>(null);
  const give = useCallback(async () => {
    // Turn on and the page being shown again can both ask at once, and two at a time could undo each other's address.
    again.current = giving.current;
    if (giving.current) return;
    giving.current = true;
    const now = pairing.current;
    try {
      // Asked again meanwhile, as when you come back to the page: one that was cut off while it was away gets another go.
      await subscribe().catch((err: unknown) => {
        if (!again.current) throw err;
        return subscribe();
      });
      givenIn.current = now;
      setProblem(null);
      setAsking("none");
    } catch (err) {
      setProblem(`Notifications aren't on. ${errorText(err)}`);
      setAsking("later");
    } finally {
      giving.current = false;
    }
  }, []);
  useEffect(() => {
    const look = () => {
      if (!paired || document.visibilityState !== "visible" || !can()) return;
      if (Notification.permission === "granted") void give();
    };
    if (!paired) pairing.current++;
    // React can run this after the page shows, so Turn on may have given the address already.
    if (givenIn.current !== pairing.current) look();
    // Back from the iPhone's Settings, where you may have allowed them.
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [paired, give]);
  const turnOn = async () => {
    // First of all: iOS asks only as long as the press is fresh.
    if ((await Notification.requestPermission()) === "granted") return give();
    setAsking(askingNow());
    if (Notification.permission === "denied")
      setProblem("Notifications are off. Allow them in the iPhone's Settings, under Notifications › MoonVane.");
  };
  const notNow = () => {
    localStorage.setItem(LATER, "yes");
    setAsking("later");
  };
  return { asking, problem, turnOn: () => void turnOn(), notNow };
}
