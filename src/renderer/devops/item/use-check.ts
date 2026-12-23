import type { CriteriaCheck, CriterionCheck, KnownItem, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { useEffect, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { errorText } from "../../window/actions.js";
import { listOf, wordsOf } from "./RichText.js";

/** How an item's acceptance criteria stand against its pull request, as its page says it. */
export type Checked = {
  /** The open pull request a check would read, the newest one; null without one. */
  pull: number | null;
  /** What Claude found when it last read; `old` says why that may no longer hold. */
  found: (CriteriaCheck & { old: string | null }) | null;
  /** The pull request Claude is reading now. */
  running: number | null;
  /** Why the last try failed. */
  error: string | null;
  /** Has Claude check them; null when there is nothing to ask. */
  ask: (() => void) | null;
};

/** What Claude found of a criterion, while its words are the same. */
export const foundOf = (check: CriteriaCheck | null, words: string): CriterionCheck | undefined =>
  check?.criteria.find((c) => c.criterion === words);

/** Why what Claude found may no longer hold; null while it does. `pulls` stand newest first. */
function oldness(
  check: CriteriaCheck,
  criteria: string[],
  pulls: { id: number; status: string; head: string | null }[],
) {
  const same = criteria.every((words) => foundOf(check, words));
  if (!same || check.criteria.some((c) => !criteria.includes(c.criterion))) return "The criteria changed since.";
  const read = pulls.find((p) => p.id === check.pull);
  if (read?.head && read.head !== check.head) return `!${read.id} has new commits since.`;
  const open = pulls.find((p) => p.status === "active");
  if (!open || open.id === check.pull) return null;
  return open.id > check.pull ? `!${open.id} is newer.` : `!${check.pull} is closed, and !${open.id} is open.`;
}

/** A check on its way, or why it failed. */
type Asked = { pull: number; check: Promise<CriteriaCheck> } | { error: string };

/** The last one asked for, by item, until it answers: a page opened again shows what became of it. */
const asks = new Map<string, Asked>();

/** Null for an item without a list of criteria, or with nothing found and no open pull request to read. */
export function useCheck(
  { organization, id }: WorkItemKey,
  known: KnownItem | null,
  items: Pick<ItemsBridge, "check">,
  onFound: (check: CriteriaCheck) => void,
): Checked | null {
  const at = `${organization}/${id}`;
  const [asked, setAsked] = useState(() => asks.get(at) ?? null);
  useEffect(() => {
    if (!asked || "error" in asked) return;
    let current = true;
    const end = () => current && setAsked(asks.get(at) ?? null);
    asked.check.then((check) => {
      if (current) onFound(check);
      end();
    }, end);
    return () => {
      current = false;
    };
  }, [asked, at, onFound]);

  const text = known?.item.criteria;
  const criteria = (text ? (listOf(text) ?? []) : []).map(wordsOf).filter(Boolean);
  if (!known || criteria.length === 0) return null;
  const pulls = known.item.pulls.flatMap((p) => ("error" in p ? [] : [p])).toSorted((a, b) => b.id - a.id);
  const open = pulls.find((p) => p.status === "active")?.id ?? null;
  const found = known.check ? { ...known.check, old: oldness(known.check, criteria, pulls) } : null;
  const running = asked && "check" in asked ? asked.pull : null;
  if (!found && open === null && running === null) return null;
  const error = asked && "error" in asked ? asked.error : null;
  if (open === null || running !== null || (found && !found.old && error === null))
    return { pull: open, found, running, error, ask: null };
  const ask = () => {
    const check = items.check({ organization, id }, { pull: open, criteria });
    const next = { pull: open, check };
    asks.set(at, next);
    check.then(
      () => asks.delete(at),
      (err: unknown) => asks.set(at, { error: errorText(err) }),
    );
    setAsked(next);
  };
  return { pull: open, found, running, error, ask };
}
