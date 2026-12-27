import type { Inbox, Work } from "@moonvane/azure-devops/protocol";
import { useEffect } from "react";
import { onGitHub } from "../devops/host.js";
import { keyOf } from "../pulls/next.js";
import type { useRoute } from "./route.js";

/**
 * Closes what is open once it is no longer there, for good, also while another view shows: a work item of Azure DevOps when
 * who reads them signs out or in anew, and a pull request that a sync dropped, since it was merged or abandoned.
 */
export function useCloses(work: Work, inbox: Inbox, change: ReturnType<typeof useRoute>["change"]): void {
  const anew = work.state === "signed-out" || work.state === "syncing";
  useEffect(() => {
    if (anew) change.devops((was) => (was.open.every(onGitHub) ? was : { ...was, open: [] }));
  }, [anew, change]);
  useEffect(() => {
    // The first sync still has to bring it.
    if (inbox.state === "syncing") return;
    const there = inbox.state === "synced" ? inbox.pulls.map(keyOf) : [];
    change.pulls((was) => (was.open === null || there.includes(was.open.key) ? was : { ...was, open: null }));
  }, [inbox, change]);
}
