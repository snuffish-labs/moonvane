import type { Inbox } from "@moonvane/azure-devops/protocol";
import { useEffect } from "react";

/** Syncs as soon as the network is back after a sync without one; the next one on the timer is minutes away. */
export function useSyncOnline(inbox: Inbox, syncNow: () => void): void {
  const offline = "offline" in inbox && inbox.offline === true;
  useEffect(() => {
    if (!offline) return;
    window.addEventListener("online", syncNow);
    return () => window.removeEventListener("online", syncNow);
  }, [offline, syncNow]);
}
