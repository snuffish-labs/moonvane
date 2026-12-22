// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). Nothing
// here writes to Azure DevOps; a row opens the item there.

import type { Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { Book, Bug, Flag, SquareCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { modKey } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { ageOf } from "../window/sessions.js";
import { groupWork, headline, sprintOf } from "./groups.js";
import "./devops.css";

const mac = navigator.userAgent.includes("Macintosh");

const COLUMNS: readonly Column[] = [
  { name: "State", width: "minmax(0, 200px)" },
  { name: "Sprint", width: "minmax(0, 200px)", wideOnly: true },
  { name: "Moved", width: "64px", numeric: true },
];

/** The icons of the types Azure DevOps comes with; a team's own type shows as a story, by its own name. */
const TYPE_ICONS: Record<string, typeof Bug> = { Bug, Task: SquareCheck, Epic: Flag, Feature: Flag };

function TypeIcon({ type }: { type: string }) {
  const Icon = TYPE_ICONS[type] ?? Book;
  return <Icon size={14} role="img" aria-label={type} />;
}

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

function MyWork({ items, now }: { items: readonly WorkItemRow[]; now: number }) {
  const [picked, setPicked] = useState<string | null>(null);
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
      <GroupedList columns={COLUMNS} roomy>
        {groups.map((g, at) => (
          <ListGroup key={g.title} title={g.title} count={g.items.length} heads={at === 0 ? COLUMNS : null}>
            {g.items.map((i) => (
              <ListRow
                key={keyOf(i)}
                icon={<TypeIcon type={i.type} />}
                title={i.title}
                number={`#${i.id}`}
                href={i.url}
                picked={i === shown}
                onFocus={() => setPicked(keyOf(i))}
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

/** What the view shows for the read as it is now. */
function Body({ work, now, ...actions }: Actions & { work: Work; now: number }) {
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
  return <MyWork items={work.items} now={now} />;
}

export function DevOpsView(props: Actions & { work: Work; now: number }) {
  const { work, now, onReadNow, onSignIn } = props;
  const readable = work.state !== "signed-out";
  // On the window: with no row to focus, the focus is outside this view.
  useEffect(() => {
    if (!readable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" || !(mac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onReadNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readable, onReadNow]);
  return (
    <section className="kd-work" aria-label="DevOps" tabIndex={-1}>
      <Head work={work} now={now} />
      <div className="kd-work-tabs" role="tablist" aria-label="DevOps">
        <button type="button" role="tab" aria-selected="true">
          My work{work.state === "synced" && `, ${work.items.length}`}
        </button>
      </div>
      {work.state === "synced" && <ReadErrors work={work} onReadNow={onReadNow} onSignIn={onSignIn} />}
      <div className="kd-work-main" role="tabpanel" aria-label="My work">
        <Body work={work} now={now} onReadNow={onReadNow} onSignIn={onSignIn} />
      </div>
    </section>
  );
}
