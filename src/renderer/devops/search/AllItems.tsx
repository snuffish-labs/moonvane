// Work's All items (plan DO9, boards all-items, all-items-found, all-items-no-match): every open item of the project of
// the team you follow and issue of the GitHub repositories you track, newest first, and a field that finds any of them, done ones too.

import type { FoundItem, WorkItemKey, WorkSearch } from "@moonvane/azure-devops/protocol";
import { Search as Loupe } from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Place } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { layerOpen } from "../../../ui/sheet-open.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { useFindField } from "../../find/find-key.js";
import { markedRuns } from "../../find/marked-runs.js";
import { HelpMark } from "../../help/HelpMark.js";
import { typing } from "../../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../../list/ListGroup.js";
import { Avatar } from "../../parts/Avatar.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { Nowhere } from "../../places/Nowhere.js";
import { narrowTo } from "../../places/narrowed.js";
import { useNear } from "../../review/near.js";
import { keyOf, type TabWords } from "../groups.js";
import { ItemPanel, useBeside } from "../ItemPanel.js";
import type { OpenItem } from "../item/WorkItemPage.js";
import type { AllAt } from "../place.js";
import { Reading } from "../Reading.js";
import { useRowMenu } from "../row-menu.js";
import { Standing } from "../Standing.js";
import type { ReadAt } from "../sprint/SprintTab.js";
import { saidBy } from "../WorkBand.js";
import { ageSince, agoSince } from "../when.js";
import { ItemMark, useStartKey } from "../with-claude.js";
import { bothFound, type Found } from "./both.js";
import type { Search } from "./useSearch.js";
import { ORDERS, ViewMenu } from "./ViewMenu.js";
import "./search.css";

const mac = navigator.userAgent.includes("Macintosh");
const WEEK = 7 * 24 * 60 * 60_000;

// Who is a picture alone until the list is wide enough for names, so nothing is written over it.
const PART: Column = { name: "Part of", width: "minmax(0, 160px)", ultra: "240px" };
const WHO: Column = { name: "Who", width: "var(--control-sm)", ultra: "minmax(0, 128px)", quiet: true };
const MOVED: Column = { name: "Moved", width: "48px", numeric: true };
/** Beside the panel, a narrow list leaves out what an item is part of, which the panel says. */
const COLUMNS = { all: [PART, WHO, MOVED], few: [WHO, MOVED] } as const;

/** Azure DevOps gives no more numbers than this for one search, so there may be more. */
const MOST = 19_999;
const items = (n: number, kind = "") =>
  `${n.toLocaleString("en-US")}${n < MOST ? "" : " or more"} ${kind}${n === 1 ? "item" : "items"}`;

/** The view's sentence: how much there is and how old, or how much was found. */
export function searchLead({ total, old }: Pick<Found, "total" | "old">, { words, done }: WorkSearch): string {
  if (words) return `${total === 0 ? "No items" : items(total)} with “${words}”`;
  if (total === 0) return done ? "No items yet" : "Nothing is open";
  const all = items(total, done ? "" : "open ");
  return old ? `${all}, ${old} of them older than a year` : all;
}

/** What came in lately, and the newest of it that nobody has. */
export function newOnes({ items, rest }: Pick<Found, "items" | "rest">, now: number): string {
  const fresh = items.filter((i) => now - Date.parse(i.created) < WEEK);
  if (fresh.length === 0) return "None came in over the last week.";
  // Newest first: when all that was read is new, more of the rest may be.
  const least = fresh.length === items.length && rest.length > 0 ? "At least " : "";
  const free = fresh.find((i) => !i.assigned);
  return `${least}${fresh.length} came in over the last week.${free ? ` #${free.id} has nobody.` : ""}`;
}

/** The line under it: what a search looks in, else what is newest in the list's own order. */
function noteOf(work: Found, { words, order }: WorkSearch, now: number): string {
  if (words) return "In title and number, open and done.";
  if (order === "created") return newOnes(work, now);
  const [last] = work.items;
  // When it moved comes first: the line is cut where it ends, and a title can be long.
  return last ? `Last moved ${agoSince(last.changed, now)}: “${last.title}”.` : "";
}

function Who({ assigned }: Pick<FoundItem, "assigned">) {
  const name = assigned ? (assigned.you ? "You" : assigned.name) : "Nobody";
  return (
    <span className="kd-search-who" data-you={assigned?.you} title={name}>
      {assigned && <Avatar name={assigned.name} avatar={assigned.avatar} />}
      <span>{name}</span>
    </span>
  );
}

/** The list's least width for all of its columns, in px: under it a title would have less room than they take. */
const ROOMY = 740;

/** Whether the list is too narrow for all of its columns. */
function useFew(list: RefObject<HTMLElement | null>): boolean {
  const [few, setFew] = useState(false);
  // Before the first paint, so a narrow list doesn't show every column first.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    // A view that isn't shown has no width: it keeps what it had.
    const measure = () => el.offsetWidth > 0 && setFew(el.offsetWidth < ROOMY);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [list]);
  return few;
}

const Marked = ({ title, words }: { title: string; words: string }) =>
  // A number is found with or without its #.
  markedRuns(
    title,
    words
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/^#/, ""))
      .filter(Boolean),
  ).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text));

/** The end of the list while there is more to read, which it asks for as you come near it. */
function More({ more, onMore }: { more: Extract<Search, { state: "found" }>["more"]; onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const near = useNear(end, ".kd-work-main");
  const ready = near && more === "idle";
  useEffect(() => {
    if (ready) onMore();
  }, [ready, onMore]);
  return (
    <div ref={end} className="kd-search-more">
      {typeof more === "object" ? (
        <>
          <p role="alert">Couldn't read the next items. {more.error}</p>
          <Button variant="secondary" onClick={onMore}>
            Try again
          </Button>
        </>
      ) : (
        <p>Reading more…</p>
      )}
    </div>
  );
}

type RowActs = {
  onOpen: (...items: OpenItem[]) => void;
  /** Opens the picker of where an item goes, on its row. */
  onMove: (key: WorkItemKey, anchor: Element | null) => void;
  /** Says what a row's menu couldn't do. */
  onError: (message: string) => void;
};

function List(
  props: RowActs & {
    asked: WorkSearch;
    work: Found;
    /** Whether each row says which project or repository it is in. */
    named: boolean;
    more: Extract<Search, { state: "found" }>["more"];
    now: number;
    picked: string | null;
    onPick: (key: string) => void;
    onMore: () => void;
    /** When the items were read, so the picked one is as new as its row. */
    readAt: string;
  },
) {
  const { asked, work, named, more, now, picked, onPick, onMore, onOpen, onMove, readAt } = props;
  const startKey = useStartKey();
  const rowMenu = useRowMenu(props.onError);
  const room = useBeside();
  const list = useRef<HTMLDivElement>(null);
  // Only with the panel beside it, which says what the list then leaves out.
  const few = useFew(list) && room;
  const columns = few ? COLUMNS.few : COLUMNS.all;
  const shown = work.items.find((i) => keyOf(i) === picked) ?? work.items[0];
  const openIt = (i: FoundItem) => {
    onPick(keyOf(i));
    onOpen({ organization: i.organization, id: i.id, title: i.title });
  };
  return (
    <>
      <div ref={list} className="kd-search-list">
        <GroupedList columns={columns}>
          <ListGroup title={asked.words ? "Found" : ORDERS[asked.order]} count={work.total}>
            {work.items.map((i) => (
              <ListRow
                key={keyOf(i)}
                icon={
                  <ItemMark item={i}>
                    <TypeIcon type={i.type} />
                  </ItemMark>
                }
                title={i.title}
                marked={asked.words && <Marked title={i.title} words={asked.words} />}
                number={`#${i.id}`}
                under={{ place: named ? i.project : null, note: <Standing item={i}>{i.state}</Standing> }}
                onOpen={() => openIt(i)}
                onPick={room ? () => onPick(keyOf(i)) : undefined}
                picked={i === shown}
                onFocus={() => onPick(keyOf(i))}
                onKeyDown={startKey(i)}
                columns={columns}
                cells={[
                  ...(few ? [] : [i.parent?.title ?? "No parent"]),
                  <Who key="who" assigned={i.assigned} />,
                  ageSince(i.changed, now),
                ]}
                menu={rowMenu({
                  item: i,
                  at: i.state,
                  onOpen: () => openIt(i),
                  onMove: () => {
                    const anchor = document.querySelector(".kd-list-row[data-open]");
                    onPick(keyOf(i));
                    onMove({ organization: i.organization, id: i.id }, anchor);
                  },
                })}
              />
            ))}
          </ListGroup>
        </GroupedList>
      </div>
      {work.rest.length > 0 && <More key={work.rest.length} more={more} onMore={onMore} />}
      {room && shown && (
        <ItemPanel
          key={keyOf(shown)}
          item={{ organization: shown.organization, id: shown.id, title: shown.title }}
          mark={<TypeIcon type={shown.type} />}
          place={shown.project}
          readAt={readAt}
          onOpen={onOpen}
        />
      )}
    </>
  );
}

/** How the items that show were read, for the head and the band. */
export function readOf(search: Search): ReadAt {
  if (search.state !== "found") return { read: null, reading: search.state === "reading", error: null, at: "" };
  const { error, at } = search;
  return { read: search, reading: false, error: error && { ...error, offline: false, noAccess: false }, at };
}

/** What the breadcrumb and the status bar say while the tab shows. */
export function allWords(search: Search): TabWords {
  const crumb = "All items";
  if (search.state !== "found")
    return { crumb, status: search.state === "reading" ? "Reading all items…" : "Not read" };
  const found = bothFound(search, search.asked.order);
  if (!found) return { crumb, status: "Nothing to look in" };
  return { crumb, status: searchLead({ ...found, old: null }, search.asked) };
}

/** A key for this tab: from Work, or from the window's area around it while nothing in it has the focus. */
function pressedHere(e: globalThis.KeyboardEvent, page: HTMLElement | null): boolean {
  if (e.defaultPrevented || typing(e.target)) return false;
  if (!(e.target instanceof Element) || e.target.closest("dialog, [role=dialog], [role=menu]")) return false;
  if (layerOpen(page)) return false;
  const view = page?.closest("section");
  return !!view && (view.contains(e.target) || e.target.contains(view));
}

/** An empty list: what was looked for isn't there, or nothing is. */
function NothingFound(props: {
  search: Extract<Search, { state: "found" }>;
  place: Place | null;
  onClear: () => void;
  onDone: () => void;
}) {
  const { asked, work, issues } = props.search;
  const everywhere = props.place && (
    <Button variant="secondary" onClick={() => narrowTo(null)}>
      Show everywhere
    </Button>
  );
  if (asked.words)
    return (
      <EmptyState
        scene="calm"
        line={`Nothing${props.place ? ` in ${props.place.name}` : ""} matches.${work ? " Azure DevOps can also look in descriptions and comments." : ""}`}
      >
        <div className="kd-search-fixes">
          {work && (
            <a
              className="kd-button"
              data-variant="secondary"
              href={`https://dev.azure.com/${encodeURIComponent(work.team.organization)}/${encodeURIComponent(work.team.project)}/_search?type=workitem&text=${encodeURIComponent(asked.words)}`}
              target="_blank"
              rel="noreferrer"
            >
              Search there ↗
            </a>
          )}
          <Button variant="secondary" kbd="Esc" onClick={props.onClear}>
            Clear
          </Button>
          {everywhere}
        </div>
      </EmptyState>
    );
  if (props.place)
    return (
      <EmptyState
        scene="calm"
        line={
          asked.done ? `${props.place.name} has no items yet.` : `Nothing is open in ${props.place.name} right now.`
        }
      >
        <div className="kd-search-fixes">
          {!asked.done && (
            <Button variant="secondary" onClick={props.onDone}>
              Show done items
            </Button>
          )}
          {everywhere}
        </div>
      </EmptyState>
    );
  if (asked.done)
    return <EmptyState scene="calm" line={issues ? "No items yet." : "This project has no work items yet."} />;
  return (
    <EmptyState scene="calm" line={`Nothing is open${issues ? "" : " in this project"} right now.`}>
      <Button variant="secondary" onClick={props.onDone}>
        Show done items
      </Button>
    </EmptyState>
  );
}

export function AllItems(
  props: RowActs & {
    search: Search;
    /** The one place it looks in, null for all of them. */
    place: Place | null;
    at: AllAt;
    now: number;
    onAt: (change: Partial<AllAt>) => void;
    onMore: () => void;
    onReadNow: () => void;
    onSettings: () => void;
  },
) {
  const { search, place, at, now, onAt, onMore, onReadNow, onSettings, onOpen } = props;
  const chips = useKeys(mac);
  const { words } = at;
  // Another search starts from its first row.
  const look = (change: Partial<WorkSearch>) => onAt({ ...change, picked: null });
  const clear = () => {
    look({ words: "" });
    field.current?.focus();
  };
  const page = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLButtonElement>(null);
  // On the window: with no row to focus, the focus is outside this view.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!pressedHere(e, page.current)) return;
      if (isKey(e, "devops.find")) {
        field.current?.focus();
        field.current?.select();
      } else if (isKey(e, "devops.itemsView")) view.current?.click();
      else if (e.key === "Escape" && !(e.metaKey || e.ctrlKey || e.altKey) && words) clear();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useFindField(field);
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      // The first Esc clears a non-empty query; the second blurs the field.
      e.preventDefault();
      e.stopPropagation();
      if (words) look({ words: "" });
      else field.current?.blur();
    } else if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      page.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    }
  };

  const found = useMemo(() => (search.state === "found" ? bothFound(search, search.asked.order) : null), [search]);
  if (search.state === "found" && !found && place)
    return (
      <Nowhere
        line={`${place.name} isn't looked in here. All items has the project of the team you follow and the repositories you track.`}
      />
    );
  if (search.state === "found" && !found)
    return (
      <EmptyState scene="sessions" line="Pick the team you follow, and its project's items show here.">
        <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
          Open Settings
        </Button>
      </EmptyState>
    );
  return (
    <div ref={page} className="kd-work-page kd-search">
      <div className="kd-search-head">
        <label className="kd-search-find">
          <Loupe size={14} aria-hidden="true" />
          <input
            ref={field}
            type="text"
            aria-label="Find by words or number"
            placeholder="Find by words or number"
            value={words}
            onChange={(e) => look({ words: e.target.value })}
            onKeyDown={onFieldKey}
          />
          <Kbd keys={chips("devops.find")} />
        </label>
        <ViewMenu button={view} view={at} onView={look} />
      </div>
      {search.state === "reading" && <Reading what="all items" />}
      {search.state === "failed" && (
        <EmptyState scene="signed-out" line={`Couldn't read the items. ${saidBy(search.error.text)}`}>
          {search.error.refused ? (
            <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
              Sign in again
            </Button>
          ) : (
            <Button variant="secondary" kbd={chips("devops.refresh")} onClick={onReadNow}>
              Try again
            </Button>
          )}
        </EmptyState>
      )}
      {search.state === "found" && found && (
        <>
          <div className="kd-work-sum" role="status">
            <h2>{searchLead(found, search.asked)}.</h2>
            <HelpMark part="devops.all" />
            <p>{noteOf(found, search.asked, now)}</p>
          </div>
          {found.items.length > 0 ? (
            <List
              asked={search.asked}
              work={found}
              named={place === null}
              more={search.more}
              now={now}
              picked={at.picked}
              onPick={(picked) => onAt({ picked })}
              onMore={onMore}
              onOpen={onOpen}
              onMove={props.onMove}
              onError={props.onError}
              readAt={search.at}
            />
          ) : (
            <NothingFound search={search} place={place} onClear={clear} onDone={() => look({ done: true })} />
          )}
        </>
      )}
    </div>
  );
}
