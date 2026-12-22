// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). Nothing
// here writes to Azure DevOps; a row opens the item's page.

import type { Builds, FailedBuild, Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { GitBranch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { modKey } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { ageOf } from "../window/sessions.js";
import type { SessionEntry } from "../window/Window.js";
import { failedFor, groupWork, headline, sessionFor, sprintOf } from "./groups.js";
import { type OpenItem, WorkItemPage } from "./item/WorkItemPage.js";
import { TypeIcon } from "./TypeIcon.js";
import { WorkBand } from "./WorkBand.js";
import "./devops.css";

const mac = navigator.userAgent.includes("Macintosh");

const COLUMNS: readonly Column[] = [
  { name: "State", width: "minmax(0, 200px)" },
  { name: "Sprint", width: "minmax(0, 200px)", wideOnly: true },
  { name: "Moved", width: "64px", numeric: true },
];

const buildKey = (b: FailedBuild) => `build ${b.organization}/${b.id}`;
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
type Rows = { picked: string | null; onPick: (key: string) => void; onOpen: (item: OpenItem) => void };

/** `onStart` prepares a session from an item (S), `onFix` one from a failed build and its item; `onSession` shows one that is open for an item. */
type WithClaude = {
  sessions: readonly SessionEntry[];
  onStart: (item: WorkItemRow) => void;
  onFix: (build: FailedBuild, item: WorkItemRow | null) => void;
  onSession: (id: string) => void;
};

/** What an item's session does now, which opens it. */
const OpenSession = ({ session, onSession }: { session: SessionEntry; onSession: (id: string) => void }) => (
  <button type="button" className="kd-work-session" title={session.name} onClick={() => onSession(session.id)}>
    {session.status}
  </button>
);

const openOf = ({ organization, id, title }: WorkItemRow): OpenItem => ({ organization, id, title });

/** The failed builds on your branches, each as the item its branch names. */
function FailedBuilds(props: {
  failed: ReturnType<typeof failedFor>;
  now: number;
  shown: string | undefined;
  onPick: (key: string) => void;
  onOpen: (item: OpenItem) => void;
}) {
  const { failed, now, shown, onPick, onOpen } = props;
  return (
    <ListGroup title="Needs you" count={failed.length} heads={COLUMNS}>
      {failed.map(({ build, item }) => (
        <ListRow
          key={build.id}
          icon={item ? <TypeIcon type={item.type} /> : <GitBranch size={14} aria-hidden="true" />}
          title={item?.title ?? build.branch}
          number={item ? `#${item.id}` : build.pipeline}
          onOpen={() => {
            onPick(buildKey(build));
            if (item) onOpen(openOf(item));
            else window.open(build.url);
          }}
          picked={buildKey(build) === shown}
          onFocus={() => onPick(buildKey(build))}
          columns={COLUMNS}
          cells={[
            <a key="build" className="kd-work-failed" href={build.url} target="_blank" rel="noreferrer">
              ✗ Build failed
            </a>,
            item && sprintOf(item),
            ageSince(build.finished, now),
          ]}
        />
      ))}
    </ListGroup>
  );
}

function MyWork(props: Rows & WithClaude & { items: readonly WorkItemRow[]; builds: Builds | undefined; now: number }) {
  const { items, builds, now, sessions, onStart, onFix, onSession, picked, onPick, onOpen } = props;
  const failed = failedFor(builds?.failed ?? [], items, sessions);
  const groups = groupWork(
    items.filter((i) => !failed.some((f) => f.item === i)),
    now,
    sessions,
  );
  const rows = [
    ...failed.map(({ build, item }) => ({ key: buildKey(build), start: () => onFix(build, item) })),
    ...groups.flatMap((g) => g.items).map((i) => ({ key: keyOf(i), start: () => onStart(i) })),
  ];
  const shown = rows.find((r) => r.key === picked) ?? rows[0];
  const [last] = items;
  // S on the row with the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (!shown || !(e.target instanceof Element && e.target.closest(".kd-list"))) return;
      e.preventDefault();
      shown.start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="kd-work-page">
      <div>
        <h2 className="kd-work-lead">{headline(groups, failed.length)}</h2>
        {last && (
          <p className="kd-work-note">
            “{last.title}” moved last, {agoSince(last.changed, now)}.
          </p>
        )}
        {builds?.failures.map((f) => (
          <p key={f.error} className="kd-work-note" role="status">
            Couldn’t read {f.error}
          </p>
        ))}
      </div>
      <GroupedList columns={COLUMNS}>
        {failed.length > 0 && <FailedBuilds {...{ failed, now, shown: shown?.key, onPick, onOpen }} />}
        {groups.map((g, at) => (
          <ListGroup
            key={g.title}
            title={g.title}
            count={g.items.length}
            heads={at === 0 && failed.length === 0 ? COLUMNS : null}
          >
            {g.items.map((i) => {
              const session = sessionFor(i, sessions);
              return (
                <ListRow
                  key={keyOf(i)}
                  icon={session ? <StatusRing state={session.ring} size={14} /> : <TypeIcon type={i.type} />}
                  title={i.title}
                  number={`#${i.id}`}
                  onOpen={() => {
                    onPick(keyOf(i));
                    onOpen(openOf(i));
                  }}
                  picked={keyOf(i) === shown?.key}
                  onFocus={() => onPick(keyOf(i))}
                  columns={COLUMNS}
                  cells={[
                    session ? <OpenSession key="session" session={session} onSession={onSession} /> : i.state,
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
}

/** What the view shows for the read as it is now. */
function Body(props: Actions & WithClaude & { work: Work; now: number; rows: Rows }) {
  const { work, now, rows, sessions, onStart, onFix, onSession, ...actions } = props;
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
  return <MyWork items={work.items} builds={work.builds} {...rows} {...{ now, sessions, onStart, onFix, onSession }} />;
}

export function DevOpsView(
  props: Actions &
    WithClaude & {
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
      {work.state === "synced" && <WorkBand work={work} now={now} onRetry={onReadNow} onSignIn={onSignIn} />}
      <div className="kd-work-main" role="tabpanel" aria-label="My work">
        <Body {...props} rows={{ picked, onPick, onOpen: (next) => onOpen([next]) }} />
      </div>
    </section>
  );
}
