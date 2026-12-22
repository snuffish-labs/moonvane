import type { FoundWork } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchBridge } from "../../../shared/ipc.js";
import { errorText } from "../../window/actions.js";

/** How long typing rests before Azure DevOps is asked. */
const REST = 250;
/** Items read at once. */
const PAGE = 200;

/** What was found for `words`: `work` is null when you follow no team, and `error` says why it couldn't be searched. */
export type Search =
  | { state: "reading" }
  | { state: "failed"; error: string }
  | { state: "found"; words: string; work: FoundWork | null; more: "idle" | "reading" | { error: string } };

/** Searches for `words` as they are typed, the last ones only; what was found before stays until then. */
export function useSearch(bridge: SearchBridge, words: string) {
  const [search, setSearch] = useState<Search>({ state: "reading" });
  const latest = useRef(0);
  const read = useCallback(
    (asked: string) => {
      const turn = ++latest.current;
      const settle = (next: Search) => turn === latest.current && setSearch(next);
      bridge.find(asked).then(
        (work) => settle({ state: "found", words: asked, work, more: "idle" }),
        (err: unknown) => settle({ state: "failed", error: errorText(err) }),
      );
    },
    [bridge],
  );
  const typed = words.trim();
  const first = useRef(true);
  useEffect(() => {
    const rest = setTimeout(() => read(typed), first.current || typed === "" ? 0 : REST);
    first.current = false;
    return () => {
      clearTimeout(rest);
      // What is on its way is for other words.
      latest.current += 1;
    };
  }, [read, typed]);

  const readMore = useCallback(() => {
    if (search.state !== "found" || !search.work || search.more === "reading") return;
    const { work } = search;
    const turn = latest.current;
    const settle = (next: Search) => turn === latest.current && setSearch(next);
    setSearch({ ...search, more: "reading" });
    bridge.more(work.team, work.rest.slice(0, PAGE)).then(
      (items) =>
        settle({
          ...search,
          more: "idle",
          work: { ...work, items: [...work.items, ...items], rest: work.rest.slice(PAGE) },
        }),
      (err: unknown) => settle({ ...search, more: { error: errorText(err) } }),
    );
  }, [bridge, search]);

  const readAgain = useCallback(() => {
    setSearch({ state: "reading" });
    read(typed);
  }, [read, typed]);
  return { search, readMore, readAgain };
}
