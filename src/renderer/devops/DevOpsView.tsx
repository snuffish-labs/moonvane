// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). Nothing
// here writes to Azure DevOps; a row opens the item's page.

import type { Team, Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ItemsBridge, SearchBridge, SprintBridge } from "../../shared/ipc.js";
import type { Settings, SprintLook } from "../../shared/settings.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey, typing } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { stepTabs } from "../tabs.js";
import { errorText } from "../window/actions.js";
import { groupWork, headline, type SprintWords, sessionFor, sprintOf } from "./groups.js";
import { type OpenItem, WorkItemBeside, WorkItemPage } from "./item/WorkItemPage.js";
import type { DevOpsAt } from "./place.js";
import { Reading } from "./Reading.js";
import { AllItems, allWords, readOf } from "./search/AllItems.js";
import { useSearch } from "./search/useSearch.js";
import { sprintKey } from "./sprint/SprintNav.js";
import {
  boardOf,
  type ReadAt,
  SprintBand,
  SprintHead,
  SprintPage,
  sprintReadAt,
  sprintWords,
} from "./sprint/SprintTab.js";
import { useSprint } from "./sprint/useSprint.js";
import { FIRST_LOOK, viewKey } from "./sprint/ViewMenu.js";
import { TypeIcon } from "./TypeIcon.js";
import { WorkBand } from "./WorkBand.js";
import { ageSince, agoSince } from "./when.js";
import { Claude, ItemMark, OpenSession, useClaude, useStartKey, type WithClaude } from "./with-claude.js";
import "./devops.css";

const mac = navigator.userAgent.includes("Macintosh");

const COLUMNS: readonly Column[] = [
  { name: "State", width: "minmax(0, 200px)" },
  { name: "Sprint", width: "minmax(0, 200px)", wideOnly: true },
  { name: "Moved", width: "64px", numeric: true },
];

const keyOf = (i: WorkItemRow) => `${i.organization}/${i.id}`;

function readWhen(work: Work, now: number): string | null {
  if (work.state === "signed-out") return null;
  if (work.state === "syncing") return "reading…";
  if (work.state === "failed") return "not read";
  return `${work.error ? "read" : "synced"} ${agoSince(work.at, now)}`;
}

function Head({ work, now }: { work: Work; now: number }) {
  const last = work.state === "synced" ? work.items[0] : undefined;
  return (
    <header className="kd-work-head">
      <h1 className="kd-work-title">DevOps</h1>
      <span className="kd-work-read">{readWhen(work, now)}</span>
      {last && (
        <a
          className="kd-button"
          data-variant="secondary"
          href={`https://dev.azure.com/${encodeURIComponent(last.organization)}/${encodeURIComponent(last.project)}/_workitems/assignedtome`}
          target="_blank"
          rel="noreferrer"
        >
          Open in Azure DevOps ↗
        </a>
      )}
    </header>
  );
}

type Actions = { onReadNow: () => void; onSignIn: () => void };

/** What fixes a failed read: a new sign-in when Azure DevOps refused this one, else trying again. */
function Fix({ refused, onReadNow, onSignIn }: Actions & { refused: boolean }) {
  if (refused)
    return (
      <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => onSignIn()}>
        Sign in again
      </Button>
    );
  return (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onReadNow}>
      Try again
    </Button>
  );
}

/** The row last moved to, by `keyOf`, which is kept while an item is open; and what opens a row's item. */
type Rows = {
  picked: string | null;
  onPick: (key: string) => void;
  onOpen: (...items: OpenItem[]) => void;
  items: ItemsBridge;
};

const WIDE = "(min-width: 2000px)";

function onWide(fn: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", fn);
  return () => query.removeEventListener("change", fn);
}

/** Whether the window has room for the picked item beside the list. */
const useWide = () => useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches);

const openOf = ({ organization, id, title }: WorkItemRow): OpenItem => ({ organization, id, title });

export function MyWork(props: Rows & { mine: readonly WorkItemRow[]; readAt: string; now: number }) {
  const { mine, readAt, items, now, picked, onPick, onOpen } = props;
  const { sessions } = useClaude();
  const startKey = useStartKey();
  const wide = useWide();
  const groups = groupWork(mine, now, sessions);
  const rows = groups.flatMap((g) => g.items);
  const shown = rows.find((i) => keyOf(i) === picked) ?? rows[0];
  const shownKey = shown && keyOf(shown);
  // Picked from the start, so a later read that puts another row first doesn't change the item beside the list.
  useEffect(() => {
    if (shownKey !== undefined) onPick(shownKey);
  }, [shownKey, onPick]);
  const split = useRef<HTMLDivElement>(null);
  // A row that moves to another group is drawn anew there, which takes the focus away.
  const order = groups.map((g) => `${g.title}: ${g.items.map(keyOf).join()}`).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the order says that a row may have moved.
  useEffect(() => {
    if (document.activeElement === document.body)
      split.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  }, [order]);
  const [last] = mine;
  const list = (
    <div className="kd-work-page">
      <div>
        <h2 className="kd-work-lead">{headline(groups)}</h2>
        {last && (
          <p className="kd-work-note">
            “{last.title}” moved last, {agoSince(last.changed, now)}.
          </p>
        )}
      </div>
      <GroupedList columns={COLUMNS} roomy>
        {groups.map((g, at) => (
          <ListGroup key={g.title} title={g.title} count={g.items.length} heads={at === 0 ? COLUMNS : null}>
            {g.items.map((i) => {
              const session = sessionFor(i, sessions);
              return (
                <ListRow
                  key={keyOf(i)}
                  icon={
                    <ItemMark item={i}>
                      <TypeIcon type={i.type} />
                    </ItemMark>
                  }
                  title={i.title}
                  number={`#${i.id}`}
                  onOpen={() => {
                    onPick(keyOf(i));
                    onOpen(openOf(i));
                  }}
                  picked={i === shown}
                  onFocus={() => onPick(keyOf(i))}
                  onKeyDown={startKey(i)}
                  columns={COLUMNS}
                  cells={[
                    session ? <OpenSession key="session" session={session} /> : i.state,
                    sprintOf(i),
                    ageSince(i.changed, now),
                  ]}
                />
              );
            })}
          </ListGroup>
        ))}
      </GroupedList>
    </div>
  );
  // The list keeps its place in the tree as the window widens, so its row keeps the focus.
  return (
    <div ref={split} className="kd-work-split" data-wide={wide && shown !== undefined}>
      {list}
      {wide && shown && (
        <WorkItemBeside
          key={keyOf(shown)}
          item={openOf(shown)}
          items={items}
          now={now}
          listRead={readAt}
          onRest={() => split.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true })}
          onFull={() => onOpen(openOf(shown))}
          onOpen={(next) => onOpen(openOf(shown), next)}
        />
      )}
    </div>
  );
}

/** What the view shows for the read as it is now. */
function Body({ work, now, rows, ...actions }: Actions & { work: Work; now: number; rows: Rows }) {
  if (work.state === "signed-out")
    return (
      <EmptyState scene="signed-out" line="Sign in to Azure DevOps to see your work items here.">
        <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => actions.onSignIn()}>
          Open Settings
        </Button>
      </EmptyState>
    );
  if (work.state === "syncing") return <Reading what="your work" />;
  if (work.state === "failed")
    return (
      <EmptyState scene="signed-out" line={`Couldn't read your work, and nothing was read before. ${work.error}`}>
        <Fix refused={work.signInRefused} {...actions} />
      </EmptyState>
    );
  if (work.items.length === 0 && work.failures.length === 0)
    return <EmptyState scene="calm" line="Nothing in Azure DevOps is yours right now." />;
  return <MyWork mine={work.items} readAt={work.at} now={now} {...rows} />;
}

const FOOT: readonly (readonly [readonly string[], string, Tab?])[] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, close here", "sprint"],
  [["[", "]"], "sprint before, after", "sprint"],
  [["↵"], "open"],
  [["/"], "find", "all"],
  [["V"], "group, filter", "sprint"],
  [["V"], "order, done", "all"],
  [["S"], "start with Claude"],
];

/** The tab's keys, at its foot. */
function Foot({ tab }: { tab: Tab }) {
  return (
    <footer className="kd-work-foot">
      {FOOT.filter(([, , only]) => !only || only === tab).map(([keys, what]) => (
        <span key={what}>
          {keys.map((k) => (
            <Kbd key={k} keys={k} />
          ))}
          {what}
        </span>
      ))}
    </footer>
  );
}

const TABS = ["work", "sprint", "all"] as const;
type Tab = DevOpsAt["tab"];

/** Each tab's read, and for the one that shows: how it was read, how to read it again, and its words, null for My work. */
function useReads(
  props: Actions & {
    work: Work;
    sprint: SprintBridge;
    search: SearchBridge;
    at: DevOpsAt;
    onError: (message: string) => void;
  },
) {
  const { work, at, onReadNow, onError } = props;
  const shown: Tab = work.state === "signed-out" ? "work" : at.tab;
  const sprint = useSprint({ bridge: props.sprint, shown: shown === "sprint", work, onError });
  const { signed, team } = sprint;
  const all = useSearch({
    bridge: props.search,
    shown: shown === "all" && signed,
    from: `${signed} ${team?.organization}/${team?.id}`,
    work,
    asked: at.all,
  });
  const { search } = all;
  const tabs: Record<Tab, { read: ReadAt | null; words: SprintWords | null; page: string; readNow: () => void }> = {
    work: { read: null, words: null, page: "_workitems/assignedtome", readNow: onReadNow },
    sprint: {
      read: sprintReadAt(sprint.state),
      words: sprintWords(sprint.state),
      page: boardOf(sprint.state, team),
      readNow: sprint.readNow,
    },
    all: { read: readOf(search), words: allWords(search), page: "_workitems/recentlycreated", readNow: all.readNow },
  };
  return { shown, sprint, all, ...tabs[shown] };
}

/** How the sprint of the team shows, as you last picked for that team. */
function useLook(sprint: SprintBridge, team: Team | null, onError: (message: string) => void) {
  const [looks, setLooks] = useState<Settings["sprintLooks"]>({});
  useEffect(
    () => sprint.onLooks(setLooks, (err) => onError(`Couldn't read how your sprints show: ${err.message}`)),
    [sprint, onError],
  );
  const key = `${team?.organization}/${team?.id}`;
  const onLook = (look: SprintLook) =>
    void sprint
      .look(key, look)
      .catch((err: unknown) => onError(`Couldn't remember how the sprint shows: ${errorText(err)}`));
  return { look: looks[key] ?? FIRST_LOOK, onLook };
}

export function DevOpsView(
  props: Actions & {
    work: Work;
    now: number;
    sprint: SprintBridge;
    search: SearchBridge;
    /** The words of the sprint or of All items while it shows; null for My work, and as the view goes. */
    onSprint: (words: SprintWords | null) => void;
    onError: (message: string) => void;
    items: ItemsBridge;
    claude: WithClaude;
    /** The item whose page shows in place of the list, last, after those it was opened from. */
    open: readonly OpenItem[];
    onOpen: (open: readonly OpenItem[]) => void;
    at: DevOpsAt;
    onAt: (change: (was: DevOpsAt) => DevOpsAt) => void;
  },
) {
  const { work, now, onReadNow, onSignIn, sprint, onSprint, onError, items, open, onOpen, at, onAt } = props;
  const { tab } = at;
  const setTab = useCallback((to: Tab) => onAt((was) => ({ ...was, tab: to })), [onAt]);
  const [picked, onPick] = useState<string | null>(null);
  const item = open.at(-1);
  const readable = work.state !== "signed-out";
  const reads = useReads(props);
  const { shown, read, words, page, readNow } = reads;
  const { state, team, signed, goTo } = reads.sprint;
  // On the window: with no row to focus, the focus is outside this view. An open item has the key for itself.
  useEffect(() => {
    if (!readable || item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" || !(mac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      readNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readable, item, readNow]);

  const { crumb, status } = words ?? {};
  useEffect(() => {
    onSprint(crumb !== undefined && status !== undefined ? { crumb, status } : null);
    return () => onSprint(null);
  }, [crumb, status, onSprint]);

  // The tab shown before took its rows with it, so the focus goes to the new one's.
  const view = useRef<HTMLElement>(null);
  const before = useRef(tab);
  useEffect(() => {
    if (tab === before.current) return;
    before.current = tab;
    (view.current?.querySelector<HTMLElement>("[data-view-focus]") ?? view.current)?.focus({ preventScroll: true });
  }, [tab]);
  // The sprint's and All items' rows come after the focus did, or after a button that is gone took it with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a read brings the rows, and takes away Try again.
  useEffect(() => {
    if (shown === "work" || (document.activeElement !== view.current && document.activeElement !== document.body))
      return;
    view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  }, [shown, state, reads.all.search]);
  // On the window as above; the window's own area takes the focus when the view has no row for it.
  useEffect(() => {
    if (!readable) return;
    const onKey = (e: KeyboardEvent) => {
      const { current } = view;
      if (e.defaultPrevented || typing(e.target) || !(e.target instanceof Node) || !current) return;
      if (!current.contains(e.target) && !e.target.contains(current)) return;
      if (shown === "sprint" && (sprintKey(e, state, goTo) || viewKey(e, current))) return;
      stepTabs(e, TABS, tab, setTab);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readable, tab, setTab, shown, state, goTo]);
  const { look, onLook } = useLook(sprint, team, onError);
  const follow = (to: Team) =>
    void sprint.follow(to).catch((err: unknown) => onError(`Couldn't follow ${to.name}: ${errorText(err)}`));
  const names: Record<Tab, string> = {
    work: work.state === "synced" ? `My work, ${work.items.length}` : "My work",
    sprint: "Sprint",
    all: "All items",
  };
  // The page that had focus is gone, so focus goes back to the row it was opened from.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !item) view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    wasOpen.current = item !== undefined;
  }, [item]);
  const from = open.at(-2);
  if (item)
    return (
      <Claude value={props.claude}>
        <WorkItemPage
          key={`${item.organization}/${item.id}`}
          item={item}
          from={from ? `#${from.id}` : (crumb ?? "My work")}
          items={items}
          now={now}
          onBack={() => onOpen(open.slice(0, -1))}
          onOpen={(next) => onOpen([...open, next])}
        />
      </Claude>
    );
  return (
    <section ref={view} className="kd-work" aria-label="DevOps" tabIndex={-1}>
      {read ? (
        <SprintHead
          key={String(signed)}
          state={read}
          team={team}
          page={page}
          now={now}
          bridge={sprint}
          onFollow={follow}
          onSettings={() => onSignIn()}
        />
      ) : (
        <Head work={work} now={now} />
      )}
      <div className="kd-work-tabs">
        <div role="tablist" aria-label="DevOps">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === shown} onClick={() => setTab(t)}>
              {names[t]}
            </button>
          ))}
        </div>
        <Kbd keys="⇥" />
      </div>
      {read && <SprintBand state={read} now={now} onRetry={readNow} onSignIn={() => onSignIn()} />}
      {!read && work.state === "synced" && <WorkBand work={work} now={now} onRetry={onReadNow} onSignIn={onSignIn} />}
      <Claude value={props.claude}>
        <div className="kd-work-main" role="tabpanel" aria-label={shown === "work" ? "My work" : names[shown]}>
          {shown === "all" && (
            <AllItems
              search={reads.all.search}
              at={at.all}
              now={now}
              onAt={(change) => onAt((was) => ({ ...was, all: { ...was.all, ...change } }))}
              onMore={reads.all.readMore}
              onReadNow={readNow}
              onSettings={() => onSignIn()}
              onOpen={(next) => onOpen([next])}
            />
          )}
          {shown === "sprint" && (
            <SprintPage
              state={state}
              now={now}
              place={at.place}
              onPlace={(change) => onAt((was) => ({ ...was, place: change(was.place) }))}
              look={look}
              onLook={onLook}
              onOpen={(next) => onOpen([next])}
              onReadNow={readNow}
              onGoTo={goTo}
              onSettings={() => onSignIn()}
            />
          )}
          {shown === "work" && (
            <Body
              work={work}
              now={now}
              rows={{ picked, onPick, items, onOpen: (...next) => onOpen(next) }}
              onReadNow={onReadNow}
              onSignIn={onSignIn}
            />
          )}
        </div>
      </Claude>
      {readable && <Foot tab={shown} />}
    </section>
  );
}
