// Which turn of the chat shows what of the session's checklist, and which of its items stand without a click.

import type { ChecklistItem, Choice, Noted } from "@moonvane/core/protocol";
import type { Turn } from "./turn.js";

/** What one turn shows of it. */
export interface TurnNoted {
  items: readonly ChecklistItem[];
  choices: readonly Choice[];
}

/**
 * What each turn shows. The newest list stands in the turn Claude last changed it in. An older one stands only where all
 * of it was done: what was left of it went on in a later list. What came after a message that is no longer in the chat,
 * as after a compact, stands in the first turn.
 */
export function notedIn(turns: readonly Turn[], noted: readonly Noted[]): ReadonlyMap<Turn, TurnNoted> {
  const out = new Map<Turn, TurnNoted>();
  const newest = noted.findLast((n) => n.items);
  for (const n of noted) {
    const its = turns.find((t) => t.user?.id === n.message || t.rest.some((m) => m.id === n.message)) ?? turns[0];
    if (!its) break;
    const before = out.get(its) ?? { items: [], choices: [] };
    const stands = n === newest || n.items?.every((i) => i.status === "done");
    const items = (stands && n.items) || before.items;
    out.set(its, { items, choices: [...before.choices, ...n.choices] });
  }
  return out;
}

/**
 * How far the newest list is, "4 of 8", while an item on it is under way. A turn's end leaves none under way, so a list
 * from an earlier turn says nothing of what Claude does now.
 */
export function stepsOf(noted: readonly Noted[]): string | undefined {
  const items = noted.findLast((n) => n.items)?.items;
  if (!items?.some((i) => i.status === "doing")) return undefined;
  return `${items.filter((i) => i.status === "done").length} of ${items.length}`;
}

/** A list up to this long stands whole. */
const WHOLE = 8;
/** How many of a longer one stand after the first that isn't done. */
const NEXT = 4;

/**
 * From and to which item the list stands without a click. Of a long one that is where the work is: what isn't done yet,
 * as far as what is under way, and nowhere once all of it is done. A short one folds when it is all done and the turn is
 * over.
 */
export function standing(items: readonly ChecklistItem[], live: boolean): [from: number, to: number] {
  const all = items.length;
  const next = items.findIndex((i) => i.status !== "done");
  if (all <= WHOLE && (live || next >= 0)) return [0, all];
  if (next < 0) return [all, all];
  const doing = items.findLastIndex((i) => i.status === "doing");
  return [next, Math.min(all, Math.max(next + 1 + NEXT, doing + 1))];
}
