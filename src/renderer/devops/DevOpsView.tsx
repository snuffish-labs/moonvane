// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). Nothing
// here writes to Azure DevOps; a row opens the item's page.

import type { Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { modKey } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { ageOf } from "../window/sessions.js";
import { groupWork, headline, sprintOf } from "./groups.js";
import { type OpenItem, WorkItemBeside, WorkItemPage } from "./item/WorkItemPage.js";
import { TypeIcon } from "./TypeIcon.js";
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

/** Why the latest read failed, or an organization in it, over the items read before. */
function ReadErrors({ work, ...actions }: Actions & { work: Extract<Work, { state: "synced" }> }) {
  const errors = work.error
    ? [
        {
          what: "Couldn't read your work again, so this is from before.",
          error: work.error,
          refused: work.signInRefused,
        },
      ]
    : work.failures.map((f) => ({
        what: f.partial
          ? `Left out some of your items in ${f.organization}.`
          : `Couldn't read ${f.organization}, so its items are from before or missing.`,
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
function Reading() {
  return (
    <div className="kd-work-page">
      <p className="kd-work-note">Reading your work from Azure DevOps…</p>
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

function MyWork(props: Rows & { mine: readonly WorkItemRow[]; readAt: string; now: number }) {
  const { mine, readAt, items, now, picked, onPick, onOpen } = props;
  const wide = useWide();
  const groups = groupWork(mine, now);
  const rows = groups.flatMap((g) => g.items);
  const shown = rows.find((i) => keyOf(i) === picked) ?? rows[0];
  const shownKey = shown && keyOf(shown);
  // Picked from the start, so a later read that puts another row first doesn't change the item beside the list.
  useEffect(() => {
    if (shownKey !== undefined) onPick(shownKey);
  }, [shownKey, onPick]);
  const split = useRef<HTMLDivElement>(null);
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
                  onOpen(openOf(i));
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
  if (work.state === "syncing") return <Reading />;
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

export function DevOpsView(
  props: Actions & {
    work: Work;
    now: number;
    items: ItemsBridge;
    /** The item whose page shows in place of the list, last, after those it was opened from. */
    open: readonly OpenItem[];
    onOpen: (open: readonly OpenItem[]) => void;
  },
) {
  const { work, now, items, open, onOpen, onReadNow, onSignIn } = props;
  const [picked, onPick] = useState<string | null>(null);
  const item = open.at(-1);
  const readable = work.state !== "signed-out";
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
  // The page that had focus is gone, so focus goes back to the row it was opened from.
  const view = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !item) view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    wasOpen.current = item !== undefined;
  }, [item]);
  const from = open.at(-2);
  if (item)
    return (
      <WorkItemPage
        key={`${item.organization}/${item.id}`}
        item={item}
        from={from ? `#${from.id}` : "My work"}
        items={items}
        now={now}
        onBack={() => onOpen(open.slice(0, -1))}
        onOpen={(next) => onOpen([...open, next])}
      />
    );
  return (
    <section ref={view} className="kd-work" aria-label="DevOps" tabIndex={-1}>
      <Head work={work} now={now} />
      <div className="kd-work-tabs" role="tablist" aria-label="DevOps">
        <button type="button" role="tab" aria-selected="true">
          My work{work.state === "synced" && `, ${work.items.length}`}
        </button>
      </div>
      {work.state === "synced" && <ReadErrors work={work} onReadNow={onReadNow} onSignIn={onSignIn} />}
      <div className="kd-work-main" role="tabpanel" aria-label="My work">
        <Body
          work={work}
          now={now}
          rows={{ picked, onPick, items, onOpen: (...next) => onOpen(next) }}
          onReadNow={onReadNow}
          onSignIn={onSignIn}
        />
      </div>
    </section>
  );
}
