import type { FoundWork, Work, WorkSearch } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchBridge } from "../../../shared/ipc.js";
import { errorText } from "../../window/actions.js";

/** How long typing rests before Azure DevOps is asked. */
const REST = 250;
/** Items read at once. */
const PAGE = 200;

/** Why a search failed. `refused`: only a new sign-in helps. */
type Trouble = { text: string; refused: boolean };

/**
 * What was found for the search `asked`: `work` is null when you follow no team, and `error` says why the search after it
 * failed.
 */
export type Search =
  | { state: "reading" }
  | { state: "failed"; error: Trouble }
  | {
      state: "found";
      asked: WorkSearch;
      at: string;
      work: FoundWork | null;
      error: Trouble | null;
      more: "idle" | "reading" | { error: string };
    };

/**
 * Searches while `shown`, for `words` once typing rests, the last ones only; what was found before stays until then.
 * `from` names whose items they are: another account's or team's start over.
 */
export function useSearch(props: {
  bridge: SearchBridge;
  shown: boolean;
  from: string;
  work: Work;
  asked: WorkSearch;
}) {
  const { bridge, shown, from, work } = props;
  const { words, order, done } = props.asked;
  const [search, setSearch] = useState<Search>({ state: "reading" });
  const latest = useRef(0);
  const read = useCallback(
    (asked: WorkSearch) => {
      latest.current += 1;
      const turn = latest.current;
      const settle = (next: (was: Search) => Search) => turn === latest.current && setSearch(next);
      const failed = (error: Trouble) =>
        settle((was) => (was.state === "found" ? { ...was, error } : { state: "failed", error }));
      bridge.find(asked).then(
        (found) => {
          if (found && "refused" in found) failed({ text: found.refused, refused: true });
          else
            settle(() => ({
              state: "found",
              asked,
              at: new Date().toISOString(),
              work: found,
              error: null,
              more: "idle",
            }));
        },
        (err: unknown) => failed({ text: errorText(err), refused: false }),
      );
    },
    [bridge],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: another account or team makes what was found stale.
  useEffect(() => {
    latest.current += 1;
    setSearch({ state: "reading" });
  }, [from]);
  const typed = words.trim();
  const before = useRef(typed);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another account or team has other items.
  useEffect(() => {
    if (!shown) return;
    const rest = setTimeout(() => read({ words: typed, order, done }), typed === before.current || !typed ? 0 : REST);
    before.current = typed;
    return () => {
      clearTimeout(rest);
      // What is on its way is for another search.
      latest.current += 1;
    };
  }, [shown, from, read, typed, order, done]);

  const readMore = useCallback(() => {
    if (search.state !== "found" || !search.work || search.more === "reading") return;
    const { work } = search;
    // Another search may have been answered since.
    const settle = (next: Partial<typeof search>) =>
      setSearch((was) => (was.state === "found" && was.work === work ? { ...was, ...next } : was));
    settle({ more: "reading" });
    bridge.more(work.team, work.rest.slice(0, PAGE)).then(
      (items) =>
        settle({
          more: "idle",
          work: { ...work, items: [...work.items, ...items], rest: work.rest.slice(PAGE) },
        }),
      (err: unknown) => settle({ more: { error: errorText(err) } }),
    );
  }, [bridge, search]);

  const readNow = useCallback(() => {
    setSearch((was) => (was.state === "failed" ? { state: "reading" } : was));
    read({ words: typed, order, done });
  }, [read, typed, order, done]);
  // As for the sprint: a new token for the same person shows as their work read without trouble.
  const refused = useRef(false);
  refused.current = shown && "error" in search && search.error?.refused === true;
  useEffect(() => {
    if (refused.current && work.state === "synced" && !work.signInRefused) readNow();
  }, [work, readNow]);
  return { search, readMore, readNow };
}
