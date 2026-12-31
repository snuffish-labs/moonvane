// Your groups over the sidebar's workspaces (decision 2811): as main has them, what the window asks of main about
// them, and which one you are naming.

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "../../shared/workspaces.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";

/** What a new group is called until you name it. */
const NEW = "New group";

export interface Groups {
  /** In your order. */
  list: readonly Group[];
  /** The one whose heading is a field for its name. */
  naming: string | null;
  /** Makes one with the session's workspace in it, and asks for its name. */
  make: (session: string) => void;
  onNaming: (id: string | null) => void;
  /** Whether you asked for another workspace in a group, or out of one, that the list hasn't shown yet. */
  asked: RefObject<boolean>;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Whether main has put them in this order. */
  order: (ids: string[]) => Promise<boolean>;
  /** Puts the session's workspace in a group, or in none, and answers whether main did. */
  put: (session: string, id: string | null) => Promise<boolean>;
}

export function useGroups(onError: (message: string) => void): Groups {
  const [list, setList] = useState<readonly Group[]>([]);
  const [naming, onNaming] = useState<string | null>(null);
  useEffect(
    () => bridge().groups.on(setList, (err) => onError(`Couldn't read your groups: ${errorText(err)}`)),
    [onError],
  );
  const told = useCallback(
    (asked: Promise<unknown>, what: string) =>
      asked.then(
        () => true,
        (err: unknown) => {
          onError(`Couldn't ${what}: ${errorText(err)}`);
          return false;
        },
      ),
    [onError],
  );
  const asked = useRef(false);
  const moves = useCallback(
    async (does: Promise<unknown>, what: string) => {
      asked.current = true;
      const done = await told(does, what);
      if (!done) asked.current = false;
      return done;
    },
    [told],
  );
  return useMemo(
    () => ({
      ...{ list, naming, onNaming, asked },
      make: (session) => void moves(bridge().groups.make(NEW, session).then(onNaming), "make a group"),
      rename: (id, name) => void told(bridge().groups.rename(id, name), "rename the group"),
      remove: (id) => void moves(bridge().groups.remove(id), "remove the group"),
      order: (ids) => told(bridge().groups.order(ids), "move the group"),
      put: (session, id) => moves(bridge().groups.put(session, id), "move the workspace"),
    }),
    [list, naming, told, moves],
  );
}
