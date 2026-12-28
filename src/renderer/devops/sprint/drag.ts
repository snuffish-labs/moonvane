import type { Sprint, SprintWork } from "@moonvane/azure-devops/protocol";
import { type DragEvent, type HTMLAttributes, useCallback, useEffect, useRef, useState } from "react";
import { type Way, wayTo } from "./drops.js";

/** `height` is the card's, in px: the room it takes where it lands. */
type Dragged = { task: SprintWork; height: number };

/** What a column is to the card that is dragged: where it came from, where it can go, where it would land, or neither. */
type Lit = { as: "from" | "can" | "over" } | { as: "no"; why: string };
/** What a drop target shows, and `on`, what it listens for, while a card is dragged. */
export type Lighted = { lit?: Lit; on?: Pick<HTMLAttributes<HTMLElement>, "onDragOver" | "onDragLeave" | "onDrop"> };

/** The card that is dragged on the board, and the column under it. */
export function useDrag(props: {
  sprint: Sprint;
  onStart: (task: SprintWork) => void;
  onDrop: (task: SprintWork, way: Way) => void;
}) {
  const { sprint, onStart, onDrop } = props;
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const starting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const end = useCallback(() => {
    clearTimeout(starting.current);
    setDragged(null);
    setOver(null);
  }, []);
  const on = dragged !== null;
  // A read can take the card away while it is dragged, and its own dragend never comes: the window's does.
  useEffect(() => {
    if (!on) return;
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [on, end]);
  return {
    dragged,
    over,
    /** What a card spreads on itself. */
    source: (task: SprintWork) => ({
      draggable: true,
      onDragStart: (e: DragEvent<HTMLElement>) => {
        const card = e.currentTarget;
        // No text, so nothing else in the window takes it.
        e.dataTransfer.setData("application/x-moonvane-task", String(task.id));
        e.dataTransfer.effectAllowed = "move";
        // Chromium draws what follows the pointer once this returns, and drops a drag whose source changes before then.
        card.dataset.flying = "";
        const height = card.offsetHeight;
        starting.current = setTimeout(() => {
          delete card.dataset.flying;
          setDragged({ task, height });
          onStart(task);
        }, 0);
      },
      onDragEnd: end,
    }),
    /** What a column, or the strip of those that are done, spreads on itself; the first of `names` that takes it gets it. */
    target: (names: string[]): Lighted => {
      const { task } = dragged ?? {};
      if (!task) return {};
      if (names.includes(task.column ?? "")) return { lit: { as: "from" } };
      const ways = names.map((name) => wayTo(sprint, task, name));
      const way = ways.find((w) => !("why" in w));
      if (!way || "why" in way) {
        const why = ways.find((w) => "why" in w)?.why ?? "";
        return { lit: { as: "no", why } };
      }
      return {
        lit: { as: over === way.name ? "over" : "can" },
        on: {
          onDragOver: (e: DragEvent) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setOver(way.name);
          },
          onDragLeave: (e: DragEvent) => {
            if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(null);
          },
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            end();
            onDrop(task, way);
          },
        },
      };
    },
  };
}
