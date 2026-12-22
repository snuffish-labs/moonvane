// The sessions you work on items in, as DevOps' lists show them (plan DO10): S on a row starts one from its
// item, or goes to the one that is open.

import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import { createContext, type KeyboardEvent, type ReactNode, useContext } from "react";
import { StatusRing } from "../../ui/components/StatusRing.js";
import type { SessionEntry } from "../window/Window.js";
import { sessionFor } from "./groups.js";

export type WithClaude = {
  sessions: readonly SessionEntry[];
  onStart: (item: WorkItemKey) => void;
  onSession: (id: string) => void;
};

export const Claude = createContext<WithClaude | null>(null);

export function useClaude(): WithClaude {
  const claude = useContext(Claude);
  if (!claude) throw new Error("DevOps' lists need Claude's sessions around them.");
  return claude;
}

/** What S does on a row: goes to the session that is open for its item, else prepares one. */
export function useStartKey() {
  const { sessions, onStart, onSession } = useClaude();
  return ({ organization, id }: WorkItemKey) =>
    (e: KeyboardEvent) => {
      if (e.key !== "s" || e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      const session = sessionFor({ organization, id }, sessions);
      if (session) onSession(session.id);
      else onStart({ organization, id });
    };
}

/** An item's mark in a list: the ring of the session that is open for it, else `children`, which are read out beside the ring. */
export function ItemMark({ item, children }: { item: WorkItemKey; children: ReactNode }) {
  const session = sessionFor(item, useClaude().sessions);
  if (!session) return children;
  return (
    <>
      <StatusRing state={session.ring} size={14} />
      <span className="kd-sr-only">
        {children} Session: {session.status}
      </span>
    </>
  );
}

/** What an item's session does now, which opens it. */
export function OpenSession({ session }: { session: SessionEntry }) {
  const { onSession } = useClaude();
  return (
    <button type="button" className="kd-work-session" onClick={() => onSession(session.id)}>
      {session.status} in “{session.name}”
    </button>
  );
}
