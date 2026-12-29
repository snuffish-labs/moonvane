import type { FoundWork, Team, Work, WorkSearch } from "@moonvane/azure-devops/protocol";
import type { FoundIssues } from "@moonvane/github/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchBridge } from "../../../shared/ipc.js";
import { gitHubName, type Place, placeOfItem } from "../../../shared/place.js";
import { errorText } from "../../error-text.js";
import { saidBy } from "../WorkBand.js";
import { nextOf } from "./both.js";

/** How long typing rests before the places are asked. */
const REST = 250;
/** Items read at once. */
const PAGE = 200;

/** Why a search failed. `refused`: only a new sign-in helps. */
type Trouble = { text: string; refused: boolean };

/**
 * What was found for the search `asked`: `work` is null when you follow no team, `issues` when MoonVane doesn't use
 * GitHub, and `error` says why the search after it, or one of the places, failed.
 */
export type Search =
  | { state: "reading" }
  | { state: "failed"; error: Trouble }
  | {
      state: "found";
      asked: WorkSearch;
      at: string;
      work: FoundWork | null;
      issues: FoundIssues | null;
      error: Trouble | null;
      more: "idle" | "reading" | { error: string };
    };

type Asked<T> = { found: T | null; error: Trouble | null };
const failed = (err: unknown): Asked<never> => ({ found: null, error: { text: errorText(err), refused: false } });

/** `on`: whether the place is asked at all. */
const askAzure = async (bridge: SearchBridge, on: boolean, asked: WorkSearch): Promise<Asked<FoundWork>> => {
  const found = on ? await bridge.find(asked) : null;
  if (found && "refused" in found) return { found: null, error: { text: found.refused, refused: true } };
  return { found, error: null };
};
const askGitHub = async (
  bridge: SearchBridge,
  on: boolean,
  asked: WorkSearch,
  within: string | null,
): Promise<Asked<FoundIssues>> => {
  const found = on ? await bridge.issues(asked, null, within) : null;
  const left = found && found.missing.length > 0 ? { text: found.missing.join(" "), refused: false } : null;
  return { found, error: left };
};

/** What one place said that keeps its items out of the list, or null. */
function troubleIn(azure: Asked<FoundWork>, gitHub: Asked<FoundIssues>): Trouble | null {
  if (azure.error?.refused) return azure.error;
  if (azure.error) return { text: `Azure DevOps couldn't be read. ${saidBy(azure.error.text)}`, refused: false };
  if (gitHub.error && !gitHub.found) return { text: `GitHub couldn't be read. ${gitHub.error.text}`, refused: false };
  return gitHub.error;
}

/**
 * Searches while `shown`, for `words` once typing rests, the last ones only; what was found before stays until then.
 * `from` names whose items they are: another account's or team's start over.
 */
export function useSearch(props: {
  bridge: SearchBridge;
  shown: boolean;
  /** Which places are asked. */
  azure: boolean;
  gitHub: boolean;
  /** The one place to look in; null for all that there is. */
  place: Place | null;
  /** The team you follow: Azure DevOps is asked for its project alone. Undefined until that is known. */
  team: Team | null | undefined;
  from: string;
  work: Work;
  asked: WorkSearch;
}) {
  const { bridge, place, team, from, work } = props;
  const within = place && gitHubName(place);
  const azure = props.azure && (!place || (!!team && placeOfItem(team).id === place.id));
  const gitHub = props.gitHub && (!place || within !== null);
  const shown = props.shown && !(place && !within && team === undefined);
  const { words, order, done } = props.asked;
  const [search, setSearch] = useState<Search>({ state: "reading" });
  const latest = useRef(0);
  const read = useCallback(
    async (asked: WorkSearch) => {
      latest.current += 1;
      const turn = latest.current;
      const [work, issues] = await Promise.all([
        askAzure(bridge, azure, asked).catch(failed),
        askGitHub(bridge, gitHub, asked, within).catch(failed),
      ]);
      if (turn !== latest.current) return;
      const places = [...(azure ? [work] : []), ...(gitHub ? [issues] : [])];
      if (places.length > 0 && places.every((p) => p.found === null && p.error)) {
        const error = work.error ?? issues.error ?? { text: "", refused: false };
        setSearch((was) => (was.state === "found" ? { ...was, error } : { state: "failed", error }));
      } else
        setSearch({
          ...{ state: "found", asked, at: new Date().toISOString(), work: work.found, issues: issues.found },
          ...{ error: troubleIn(work, issues), more: "idle" },
        });
    },
    [bridge, azure, gitHub, within],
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
    const rest = setTimeout(
      () => void read({ words: typed, order, done }),
      typed === before.current || !typed ? 0 : REST,
    );
    before.current = typed;
    return () => {
      clearTimeout(rest);
      // What is on its way is for another search.
      latest.current += 1;
    };
  }, [shown, from, read, typed, order, done]);

  const readMore = useCallback(() => {
    if (search.state !== "found" || search.more === "reading") return;
    const { work, issues, asked } = search;
    // Another search may have been answered since.
    const settle = (next: Partial<typeof search>) =>
      setSearch((was) =>
        was.state === "found" && was.work === work && was.issues === issues ? { ...was, ...next } : was,
      );
    const next = async (): Promise<Partial<typeof search>> => {
      if (issues && nextOf(search, asked.order) === "issues") {
        const page = await bridge.issues(asked, issues.next, within);
        return { issues: page && { ...page, items: [...issues.items, ...page.items] } };
      }
      if (!work) return {};
      const items = await bridge.more(work.team, work.rest.slice(0, PAGE));
      return { work: { ...work, items: [...work.items, ...items], rest: work.rest.slice(PAGE) } };
    };
    settle({ more: "reading" });
    next().then(
      (page) => settle({ more: "idle", ...page }),
      (err: unknown) => settle({ more: { error: errorText(err) } }),
    );
  }, [bridge, search, within]);

  // A send holds on to `readNow` until it ends, and you may look for something else by then.
  const readTyped = () => read({ words: typed, order, done });
  const latestRead = useRef(readTyped);
  latestRead.current = readTyped;
  const readNow = useCallback(() => {
    setSearch((was) => (was.state === "failed" ? { state: "reading" } : was));
    void latestRead.current();
  }, []);
  // As for the sprint: a new token for the same person shows as their work read without trouble.
  const refused = useRef(false);
  refused.current = shown && "error" in search && search.error?.refused === true;
  useEffect(() => {
    if (refused.current && work.state === "synced" && !work.signInRefused) readNow();
  }, [work, readNow]);
  return { search, readMore, readNow };
}
