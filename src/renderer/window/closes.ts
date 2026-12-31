import type { Inbox, Work } from "@moonvane/azure-devops/protocol";
import { type RefObject, useEffect } from "react";
import { onGitHub } from "../devops/host.js";
import { keyOf } from "../pulls/next.js";
import type { useRoute } from "./route.js";
import type { Mover } from "./trail.js";

/** Whether an open pull request is still there, by its key. The first sync still has to bring it. */
export const hasOpen = (inbox: Inbox, key: string): boolean =>
  inbox.state === "syncing" || (inbox.state === "synced" && inbox.pulls.some((p) => keyOf(p) === key));

/** Whether who reads Azure DevOps's work items signs out or in anew, so an open one of those closes. */
export const closesItems = ({ state }: Work): boolean => state === "signed-out" || state === "syncing";

/**
 * Closes what is open once it is no longer there, for good, also while another view shows: a work item of Azure DevOps when
 * who reads them signs out or in anew, and a pull request that a sync dropped, since it was merged or abandoned. Back and
 * Forward hear from `mover` that you didn't close it.
 */
export function useCloses(
  work: Work,
  inbox: Inbox,
  change: ReturnType<typeof useRoute>["change"],
  mover: RefObject<Mover>,
): void {
  const anew = closesItems(work);
  useEffect(() => {
    if (!anew) return;
    change.devops((was) => {
      if (was.open.every(onGitHub)) return was;
      mover.current = "app";
      return { ...was, open: [] };
    });
  }, [anew, change, mover]);
  useEffect(() => {
    change.pulls((was) => {
      if (was.open === null || hasOpen(inbox, was.open.key)) return was;
      mover.current = "app";
      return { ...was, open: null };
    });
  }, [inbox, change, mover]);
}
