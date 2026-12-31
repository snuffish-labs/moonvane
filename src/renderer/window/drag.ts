import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Target, Zone } from "../../shared/workspaces.js";

/** How near one of a pane's sides a drop must land to split that way, as a share of the pane (board Workspace · A). */
const EDGE = 0.28;

/** Where a drop at `x`, `y` (each a share of 0 to 1 of the pane) lands: its nearest side when close to one, else its middle. */
export function zoneAt(x: number, y: number): Zone {
  const sides: [Zone, number][] = [
    ["left", x],
    ["right", 1 - x],
    ["top", y],
    ["bottom", 1 - y],
  ];
  const [side, gap] = sides.reduce((near, s) => (s[1] < near[1] ? s : near));
  return gap < EDGE ? side : "centre";
}

/**
 * What is dragged in the window (WS4): a session, as a tab, a row or a slide-out member, onto a pane or "its own row",
 * and a workspace by its row, up or down the list. A row with one session is both. `over` names the drop target under the pointer, so it can show what a drop there does.
 */
export interface SessionDrag {
  session: string | null;
  row: string | null;
  /** Whether anything is dragged. */
  on: boolean;
  over: string | null;
  /** What a drag source spreads on itself: the session a pane would take, and the workspace whose row this is. */
  source(
    session: string | null,
    row?: string,
  ): {
    draggable: true;
    onDragStart: (e: DragEvent) => void;
    onDragEnd: () => void;
  };
  /**
   * What a drop target spreads on itself: `key` names it for `over`, `to` says where the session goes. Only a session
   * dragged in the window is taken, so a dragged folder still reaches what starts a session in it.
   */
  target(
    key: (e: DragEvent<HTMLElement>) => string,
    to: (e: DragEvent<HTMLElement>) => Target,
  ): {
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
  };
}

/** The drag the window shares between the sidebar and the stage; `move` asks main to put the session where it fell. */
export function useSessionDrag(move: (session: string, to: Target) => void): SessionDrag {
  const [drag, setDrag] = useState<{ session: string | null; row: string | null; over: string | null } | null>(null);
  // The timer that shows the drop targets once a drag has begun: a drag that ends before it runs must not start.
  const starting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const end = useCallback(() => {
    clearTimeout(starting.current);
    setDrag(null);
  }, []);
  const dragging = drag !== null;
  const from = useRef<Element | null>(null);
  // A dragged tab or row can leave mid-drag (its session ends), and its own dragend then never comes: the page's does.
  useEffect(() => {
    if (!dragging) return;
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    // Nor does the page's when the row is drawn anew under another heading. The pointer only moves once a drag is over.
    const lost = () => {
      if (from.current?.isConnected === false) end();
    };
    window.addEventListener("mousemove", lost);
    return () => {
      window.removeEventListener("mousemove", lost);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [dragging, end]);
  return useMemo(() => {
    const session = drag?.session ?? null;
    return {
      session,
      row: drag?.row ?? null,
      on: drag !== null,
      over: drag?.over ?? null,
      source: (id, row) => ({
        draggable: true,
        onDragStart: (e) => {
          // A text field takes no drag of this type, so a workspace let go over one leaves no text in it.
          if (id === null) e.dataTransfer.setData("application/x-moonvane-workspace", "");
          else e.dataTransfer.setData("text/plain", id);
          e.dataTransfer.effectAllowed = "move";
          from.current = e.currentTarget;
          // The drop targets show once the drag has begun: drawn inside dragstart over the source, Chromium drops it.
          starting.current = setTimeout(() => setDrag({ session: id, row: row ?? null, over: null }), 0);
        },
        onDragEnd: end,
      }),
      target: (key, to) => ({
        onDragOver: (e) => {
          if (!session) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const k = key(e);
          if (k !== drag?.over) setDrag((d) => d && { ...d, over: k });
        },
        onDragLeave: (e) => {
          if (!session || (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) return;
          setDrag((d) => d && { ...d, over: null });
        },
        onDrop: (e) => {
          if (!session) return;
          e.preventDefault();
          setDrag(null);
          move(session, to(e));
        },
      }),
    };
  }, [drag, end, move]);
}
