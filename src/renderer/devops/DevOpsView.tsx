// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). Nothing
// here writes to Azure DevOps; a row opens the item's page.

import type { Discussions, Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent as KeyPress, type ReactNode, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey, typing } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { stepTabs } from "../tabs.js";
import { ageOf } from "../window/sessions.js";
import { type DevOpsTab, groupWork, headline, sprintOf } from "./groups.js";
import { type OpenItem, WorkItemPage } from "./item/WorkItemPage.js";
import { TypeIcon } from "./TypeIcon.js";
import { Threads } from "./threads/Threads.js";
import { waitingCount } from "./threads/words.js";
import "./devops.css";

const mac = navigator.userAgent.includes("Macintosh");

const COLUMNS: readonly Column[] = [
  { name: "State", width: "minmax(0, 200px)" },
  { name: "Sprint", width: "minmax(0, 200px)", wideOnly: true },
  { name: "Moved", width: "64px", numeric: true },
];

const keyOf = (i: WorkItemRow) => `${i.organization}/${i.id}`;

const ageSince = (iso: string, now: number) => ageOf(Math.max(0, now - Date.parse(iso)));

function agoSince(iso: string, now: number): string {
  const age = ageSince(iso, now);
  return age === "now" ? "just now" : `${age} ago`;
}

/** What a tab shows, as it was last read. */
type Read = Work | Discussions;

function readWhen(read: Read, now: number): string | null {
  if (read.state === "signed-out") return null;
  if (read.state === "syncing") return "reading…";
  if (read.state === "failed") return "not read";
  return `${read.error ? "read" : "synced"} ${agoSince(read.at, now)}`;
}

function Head({ work, read, now }: { work: Work; read: Read; now: number }) {
  const last = work.state === "synced" ? work.items[0] : undefined;
  return (
    <header className="kd-work-head">
      <h1 className="kd-work-title">DevOps</h1>
      <span className="kd-work-read">{readWhen(read, now)}</span>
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

/** Why the latest read failed, or an organization in it, over the items read before. */
function ReadErrors({ read, tab, ...actions }: Actions & { read: Read; tab: DevOpsTab }) {
  if (read.state !== "synced") return null;
  const [all, some] = tab === "mine" ? ["work", "of your items"] : ["discussions", "discussions"];
  const errors = read.error
    ? [
        {
          what: `Couldn't read your ${all} again, so this is from before.`,
          error: read.error,
          refused: read.signInRefused,
        },
      ]
    : read.failures.map((f) => ({
        what: f.partial
          ? `Left out some ${some} in ${f.organization}.`
          : `Couldn't read ${f.organization}, so its ${tab === "mine" ? "items" : "discussions"} are from before or missing.`,
        error: f.error,
        refused: false,
      }));
  return errors.map(({ what, error, refused }) => (
    <div key={what} className="kd-work-error" role="alert">
      <p>
        <strong>{what}</strong> {error}
      </p>
      <Fix refused={refused} {...actions} />
    </div>
  ));
}

/** The rows' places while the first read is on its way; nothing moves. */
function Reading({ what }: { what: string }) {
  return (
    <div className="kd-work-page">
      <p className="kd-work-note">Reading {what} from Azure DevOps…</p>
      {[2, 5].map((rows) => (
        <div key={rows} className="kd-work-bones" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the bars are all alike and never move.
            <span key={i} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The row last moved to, by `keyOf`, which is kept while an item is open; and what opens a row's item. */
type Rows = { picked: string | null; onPick: (key: string) => void; onOpen: (item: OpenItem) => void };

function MyWork(props: Rows & { items: readonly WorkItemRow[]; now: number }) {
  const { items, now, picked, onPick, onOpen } = props;
  const groups = groupWork(items, now);
  const rows = groups.flatMap((g) => g.items);
  const shown = rows.find((i) => keyOf(i) === picked) ?? rows[0];
  const [last] = items;
  return (
    <div className="kd-work-page">
      <div>
        <h2 className="kd-work-lead">{headline(groups)}</h2>
        {last && (
          <p className="kd-work-note">
            “{last.title}” moved last, {agoSince(last.changed, now)}.
          </p>
        )}
      </div>
      <GroupedList columns={COLUMNS}>
        {groups.map((g, at) => (
          <ListGroup key={g.title} title={g.title} count={g.items.length} heads={at === 0 ? COLUMNS : null}>
            {g.items.map((i) => (
              <ListRow
                key={keyOf(i)}
                icon={<TypeIcon type={i.type} />}
                title={i.title}
                number={`#${i.id}`}
                onOpen={() => {
                  onPick(keyOf(i));
                  onOpen({ organization: i.organization, id: i.id, title: i.title });
                }}
                picked={i === shown}
                onFocus={() => onPick(keyOf(i))}
                columns={COLUMNS}
                cells={[i.state, sprintOf(i), ageSince(i.changed, now)]}
              />
            ))}
          </ListGroup>
        ))}
      </GroupedList>
    </div>
  );
}

/** What a tab shows for its read as it is now: its page once there is something on it. */
function Body(props: Actions & { read: Read; what: string; empty: string; children: ReactNode }) {
  const { read, what, empty, children, ...actions } = props;
  if (read.state === "signed-out")
    return (
      <EmptyState scene="signed-out" line={`Sign in to Azure DevOps to see ${what} here.`}>
        <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => actions.onSignIn()}>
          Open Settings
        </Button>
      </EmptyState>
    );
  if (read.state === "syncing") return <Reading what={what} />;
  if (read.state === "failed")
    return (
      <EmptyState scene="signed-out" line={`Couldn't read ${what}, and nothing was read before. ${read.error}`}>
        <Fix refused={read.signInRefused} {...actions} />
      </EmptyState>
    );
  if (read.items.length === 0 && read.failures.length === 0) return <EmptyState scene="calm" line={empty} />;
  return children;
}

/** Focuses the row last moved to, or the view when it has none. */
const toRow = (view: HTMLElement | null) => (view?.querySelector<HTMLElement>("[data-view-focus]") ?? view)?.focus();

const TABS: readonly DevOpsTab[] = ["mine", "threads"];
const TAB_NAMES: Record<DevOpsTab, string> = { mine: "My work", threads: "Threads" };

export function DevOpsView(
  props: Actions & {
    work: Work;
    discussions: Discussions;
    now: number;
    items: ItemsBridge;
    tab: DevOpsTab;
    onTab: (tab: DevOpsTab) => void;
    /** The item whose page shows in place of the list, last, after those it was opened from. */
    open: readonly OpenItem[];
    onOpen: (open: readonly OpenItem[]) => void;
  },
) {
  const { work, discussions, now, items, tab, onTab, open, onOpen, onReadNow, onSignIn } = props;
  const [picked, onPick] = useState<string | null>(null);
  const [thread, onPickThread] = useState<string | null>(null);
  const item = open.at(-1);
  const read = tab === "mine" ? work : discussions;
  const readable = read.state !== "signed-out";
  // On the window: with no row to focus, the focus is outside this view. An open item has the key for itself.
  useEffect(() => {
    if (!readable || item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" || !(mac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onReadNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readable, item, onReadNow]);
  // The page that had focus is gone, so focus goes back to the row it was opened from; so too for a tab stepped to,
  // or to the view while the tab has no row, where the next ⇥ still reaches it.
  const view = useRef<HTMLElement>(null);
  const [stepped, setStepped] = useState(0);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !item) toRow(view.current);
    wasOpen.current = item !== undefined;
  }, [item]);
  useEffect(() => {
    if (stepped > 0) toRow(view.current);
  }, [stepped]);
  // The view itself has the focus while it has no row, so ⇥ works there too; the first row takes it over.
  const hasRows = read.state === "synced" && read.items.length > 0;
  useEffect(() => {
    if (hasRows && document.activeElement === view.current) toRow(view.current);
  }, [hasRows]);
  const pickTab = (next: DevOpsTab) => {
    onTab(next);
    setStepped((n) => n + 1);
  };
  const onKeyDown = (e: KeyPress) => {
    if (!typing(e.target)) stepTabs(e, TABS, tab, pickTab);
  };
  const from = open.at(-2);
  if (item)
    return (
      <WorkItemPage
        key={`${item.organization}/${item.id}`}
        item={item}
        from={from ? `#${from.id}` : TAB_NAMES[tab]}
        items={items}
        now={now}
        onBack={() => onOpen(open.slice(0, -1))}
        onOpen={(next) => onOpen([...open, next])}
      />
    );
  const actions = { onReadNow, onSignIn };
  const waits = waitingCount(discussions);
  const counts = { mine: work.state === "synced" ? work.items.length : null, threads: waits > 0 ? waits : null };
  const openRow = (next: OpenItem) => onOpen([next]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ⇥ steps the tabs from anywhere in the view.
    <section
      ref={view}
      className="kd-work"
      aria-label="DevOps"
      tabIndex={-1}
      data-view-focus={hasRows ? undefined : ""}
      onKeyDown={onKeyDown}
    >
      <Head work={work} read={read} now={now} />
      <div className="kd-work-tabs">
        <div role="tablist" aria-label="DevOps">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => pickTab(t)}>
              {TAB_NAMES[t]}
              {counts[t] !== null && `, ${counts[t]}`}
            </button>
          ))}
        </div>
        <Kbd keys="⇥" />
      </div>
      <ReadErrors read={read} tab={tab} {...actions} />
      <div className="kd-work-main" role="tabpanel" aria-label={TAB_NAMES[tab]}>
        {tab === "mine" ? (
          <Body read={work} what="your work items" empty="Nothing in Azure DevOps is yours right now." {...actions}>
            {work.state === "synced" && (
              <MyWork items={work.items} now={now} picked={picked} onPick={onPick} onOpen={openRow} />
            )}
          </Body>
        ) : (
          <Body
            read={discussions}
            what="your discussions"
            empty="No discussion mentions you, and none is on your items."
            {...actions}
          >
            {discussions.state === "synced" && (
              <Threads
                threads={discussions.items}
                now={now}
                items={items}
                picked={thread}
                onPick={onPickThread}
                onOpen={openRow}
              />
            )}
          </Body>
        )}
      </div>
    </section>
  );
}
