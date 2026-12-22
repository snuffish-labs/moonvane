import type {
  ItemPull,
  KnownItem,
  NearItem,
  RichText as Text,
  WorkItemDetails,
  WorkItemKey,
  WorkItemPerson,
} from "@moonvane/azure-devops/protocol";
import { GitBranch, GitPullRequest, Paperclip } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { modKey, typing, windowKey } from "../../keys.js";
import { Avatar } from "../../pulls/Avatar.js";
import { errorText } from "../../window/actions.js";
import { ageOf } from "../../window/sessions.js";
import { StateRing } from "../StateRing.js";
import { TypeIcon } from "../TypeIcon.js";
import { when } from "../WorkBand.js";
import { listOf, ReadPicture, RichText } from "./RichText.js";
import "./item.css";

const nameOf = (person: WorkItemPerson) => (person.you ? "You" : person.name);
/** An item the page shows, with its title until it is read. */
export type OpenItem = WorkItemKey & { title: string };
const openOf = ({ organization, id, title }: NearItem): OpenItem => ({ organization, id, title });

/** You stand out by the accent; everyone else is neutral. */
function Person({ person }: { person: WorkItemPerson }) {
  return (
    <span className="kd-item-person" data-you={person.you}>
      <Avatar name={person.name} avatar={person.avatar} />
    </span>
  );
}

const done = (items: NearItem[]) => items.filter((i) => i.category === "finished").length;

/** The item as it was last read, then as it is now; `error` is why the last read failed. */
function useItem({ organization, id }: WorkItemKey, items: ItemsBridge) {
  const [known, setKnown] = useState<KnownItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [times, setTimes] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `times` is why it reads again.
  useEffect(() => {
    let current = true;
    const key = { organization, id };
    setError(null);
    const failed = (err: unknown) => current && setError(errorText(err));
    // What is known never replaces what was read now, whichever answers first.
    items.known(key).then((before) => current && setKnown((read) => read ?? before), failed);
    items.read(key).then((item) => current && setKnown({ at: new Date().toISOString(), item }), failed);
    return () => {
      current = false;
    };
  }, [items, organization, id, times]);
  return { item: known?.item ?? null, at: known?.at, error, again: useCallback(() => setTimes((n) => n + 1), []) };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kd-item-section">
      <h3 className="kd-item-caps">{title}</h3>
      {children}
    </section>
  );
}

/** Criteria that are a list, one to a row; any other text as it was written. */
function Criteria({ title, text, from }: { title: string; text: Text; from?: string }) {
  const items = useMemo(() => listOf(text), [text]);
  return (
    <Section title={title}>
      {items ? (
        <ul className="kd-item-tile kd-item-rows" aria-label={title}>
          {items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may say the same, and they don't move.
            <li key={i}>
              <StatusRing state="idle" size={16} />
              <div>
                <RichText text={item} />
                {from && <p className="kd-item-note">From {from}</p>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="kd-item-tile kd-item-text">
          <RichText text={text} />
        </div>
      )}
    </Section>
  );
}

/** What is going on comes first, and what is done last. */
const ORDER: NearItem["category"][] = ["inProgress", "resolved", "proposed", null, "finished"];

function Near({ items, onOpen }: { items: NearItem[]; onOpen: (item: OpenItem) => void }) {
  return (
    <ul className="kd-item-tile kd-item-near">
      {items
        .toSorted((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))
        .map((item) => (
          <li key={item.id}>
            <button
              type="button"
              data-yours={item.assigned?.you && item.category !== "finished"}
              onClick={() => onOpen(openOf(item))}
            >
              <StateRing category={item.category} size={14} />
              <span className="kd-item-near-title">{item.title}</span>
              <span className="kd-item-mono">
                #{item.id} {item.state}
              </span>
              {item.assigned && <Person person={item.assigned} />}
            </button>
          </li>
        ))}
    </ul>
  );
}

/** Where the item stands, as far as its own fields say; nothing when they say nothing the page doesn't. */
function Standing({ item }: { item: WorkItemDetails }) {
  const { related, description, criteria, steps, assigned } = item;
  if ("error" in related) return null;
  const { children, parent } = related;
  const [title, note] =
    children.length > 0
      ? [`${done(children)} of ${children.length} tasks ${done(children) === 1 ? "is" : "are"} done.`]
      : description || criteria || steps || parent
        ? []
        : [
            "This item is only a title so far.",
            `No description, no acceptance criteria${assigned ? " and no tasks" : ", no tasks and nobody on it"}.`,
          ];
  if (!title) return null;
  return (
    <Section title="Where it stands">
      <h2 className="kd-item-stands">{title}</h2>
      {note && <p className="kd-item-note">{note}</p>}
    </Section>
  );
}

function Discussion({ comments, now }: { comments: WorkItemDetails["comments"]; now: number }) {
  if ("error" in comments)
    return (
      <Section title="Discussion">
        <p className="kd-item-error">Couldn't read the discussion: {comments.error}</p>
      </Section>
    );
  if (comments.length === 0) return null;
  return (
    <Section title={`Discussion, ${comments.length}`}>
      <ul className="kd-item-tile kd-item-said">
        {comments.map((c) => {
          const age = ageOf(Math.max(0, now - Date.parse(c.created)));
          return (
            <li key={c.id}>
              <Person person={c.author} />
              <div>
                <p className="kd-item-said-head">
                  <b>{nameOf(c.author)}</b>
                  <span className="kd-item-mono">
                    {age === "now" ? "just now" : `${age} ago`}
                    {c.edited && ", edited"}
                  </span>
                </p>
                <RichText text={c.text} />
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function PullLine({ pull }: { pull: ItemPull }) {
  if ("error" in pull)
    return (
      <p className="kd-item-line kd-item-error">
        <GitPullRequest aria-hidden="true" />
        Couldn't read !{pull.id}: {pull.error}
      </p>
    );
  const says = pull.status === "active" ? `${pull.approvals} of ${pull.reviewers} approvals` : pull.status;
  return (
    <p className="kd-item-line">
      <GitPullRequest aria-hidden="true" />
      <span>
        <a href={pull.url} target="_blank" rel="noreferrer noopener">
          !{pull.id} {pull.title}
        </a>
        <span className="kd-item-note">{says}</span>
      </span>
    </p>
  );
}

const sizeOf = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

function Details({ item, onOpen }: { item: WorkItemDetails; onOpen: (item: OpenItem) => void }) {
  const { related, branches, pulls, morePulls, attachments } = item;
  const [, ...sprint] = item.sprint.split("\\");
  const facts: [string, string | null][] = [
    ["State", item.state],
    ["Assigned", item.assigned ? nameOf(item.assigned) : "Nobody"],
    ["Severity", item.severity],
    ["Found in", item.foundIn],
    ["Sprint", sprint.at(-1) ?? "Not in one"],
    ["Left", item.remaining === null ? null : `${item.remaining} h`],
  ];
  return (
    <>
      <Section title="Details">
        <dl className="kd-item-facts">
          {facts.map(
            ([name, value]) =>
              value && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </Section>
      <Section title="Part of">
        {"error" in related ? (
          <p className="kd-item-error">Couldn't read what it belongs to, or its tasks: {related.error}</p>
        ) : related.parent ? (
          <PartOf parent={related.parent} onOpen={onOpen} />
        ) : (
          <p className="kd-item-note">Nothing</p>
        )}
      </Section>
      {(branches.length > 0 || pulls.length > 0) && (
        <Section title="Code">
          {branches.map((name) => (
            <p key={name} className="kd-item-line">
              <GitBranch aria-hidden="true" />
              <span className="kd-item-mono">{name}</span>
            </p>
          ))}
          {pulls.map((pull) => (
            <PullLine key={pull.id} pull={pull} />
          ))}
          {morePulls > 0 && (
            <p className="kd-item-note">
              {morePulls} older pull {morePulls === 1 ? "request" : "requests"} in Azure DevOps
            </p>
          )}
        </Section>
      )}
      {attachments.length > 0 && (
        <Section title={`Attachments, ${attachments.length}`}>
          {attachments.map((a) => (
            <p key={a.url} className="kd-item-line">
              <Paperclip aria-hidden="true" />
              <a href={a.url} target="_blank" rel="noreferrer noopener">
                {a.name}
              </a>
              {a.size !== null && <span className="kd-item-note">{sizeOf(a.size)}</span>}
            </p>
          ))}
        </Section>
      )}
    </>
  );
}

function PartOf({ parent, onOpen }: { parent: NearItem; onOpen: (item: OpenItem) => void }) {
  return (
    <button type="button" className="kd-item-line kd-item-parent" onClick={() => onOpen(openOf(parent))}>
      <TypeIcon type={parent.type} />
      <span>
        #{parent.id} {parent.title}
      </span>
    </button>
  );
}

function Body(props: { item: WorkItemDetails; now: number; onOpen: (item: OpenItem) => void }) {
  const { item, now, onOpen } = props;
  const { related } = item;
  const { parent, children, beside } = "error" in related ? { parent: null, children: [], beside: [] } : related;
  // What a task has to make true is written on the item it is part of.
  const wanted = !item.criteria && children.length === 0 ? parent?.criteria : null;
  return (
    <>
      <div className="kd-item-column">
        <Standing item={item} />
        {item.description && (
          <Section title={`Description by ${item.createdBy.you ? "you" : item.createdBy.name}`}>
            <div className="kd-item-read">
              <RichText text={item.description} />
            </div>
          </Section>
        )}
        {item.steps && (
          <Section title="How to see it">
            <div className="kd-item-read">
              <RichText text={item.steps} />
            </div>
          </Section>
        )}
        {item.criteria && <Criteria title="Acceptance criteria" text={item.criteria} />}
        {parent && wanted && <Criteria title="What it has to make true" text={wanted} from={`#${parent.id}`} />}
      </div>
      <div className="kd-item-column">
        {children.length > 0 && (
          <Section title={`Tasks, ${done(children)} of ${children.length} done`}>
            <Near items={children} onOpen={onOpen} />
          </Section>
        )}
        {parent && beside.length > 0 && (
          <Section title={`Beside it in #${parent.id}`}>
            <Near items={beside} onOpen={onOpen} />
          </Section>
        )}
        <Discussion comments={item.comments} now={now} />
      </div>
    </>
  );
}

const mac = navigator.userAgent.includes("Macintosh");

/** The page's own keys: ones pressed in it, or with the focus nowhere, but not in a dialog, a menu or a text field. */
function isOurs(e: KeyboardEvent, page: HTMLElement | null): boolean {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  if (typing(e.target) || !(e.target instanceof Element)) return false;
  if (e.target.closest("dialog, [role=dialog], [role=menu]")) return false;
  return e.target === document.body || page?.contains(e.target) === true;
}

/** One work item (board item): what it says and where it stands, with its facts beside it. Nothing here writes. */
export function WorkItemPage(props: {
  item: OpenItem;
  /** Where Esc goes, as its button says. */
  from: string;
  items: ItemsBridge;
  now: number;
  onBack: () => void;
  onOpen: (item: OpenItem) => void;
}) {
  const { items, onBack } = props;
  const { organization, id } = props.item;
  const { item, at, error, again } = useItem(props.item, items);
  const [details, setDetails] = useState(false);
  const root = useRef<HTMLElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => text.current?.focus(), []);
  const readPicture = useCallback((src: string) => items.picture(organization, src), [items, organization]);
  // On the window: a button that goes away once pressed, such as Try again, leaves the focus nowhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) === "r") again();
      else if (!isOurs(e, root.current)) return;
      else if (e.key === "Escape") onBack();
      else if (e.key === "d") setDetails((shown) => !shown);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [again, onBack]);
  const inDevOps = item && (
    <a className="kd-button" data-variant="secondary" href={item.url} target="_blank" rel="noreferrer noopener">
      Open in Azure DevOps ↗
    </a>
  );
  return (
    <section ref={root} className="kd-item" aria-label={`#${id}`}>
      <header className="kd-item-head">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          {props.from}
        </Button>
        {item && <TypeIcon type={item.type} />}
        <h2 className="kd-item-title">{(item ?? props.item).title}</h2>
        <span className="kd-item-mono">#{id}</span>
        {inDevOps}
      </header>
      {error !== null && (
        <div className="kd-item-failed" role="alert">
          <p>
            {at && `This is the item as it was read ${when(at, props.now)}. `}Couldn't read it from Azure DevOps:{" "}
            {error}
          </p>
          <Button variant="secondary" kbd={modKey(mac, "R")} onClick={again}>
            Try again
          </Button>
        </div>
      )}
      {item?.failed && (
        <div className="kd-item-failed" role="alert">
          <p>Couldn't read who you are here, or what its state means: {item.failed}</p>
          <Button variant="secondary" kbd={modKey(mac, "R")} onClick={again}>
            Try again
          </Button>
        </div>
      )}
      <ReadPicture value={readPicture}>
        <div className="kd-item-body">
          <div ref={text} className="kd-item-main" tabIndex={-1} data-view-focus="">
            {!item && error === null && <p className="kd-item-note">Reading #{id}…</p>}
            {item && (
              <>
                <div className="kd-item-fold">
                  <span>{item.state}</span>
                  <span>{item.assigned ? nameOf(item.assigned) : "Nobody"}</span>
                  {inDevOps}
                  <Button variant="quiet" kbd="D" aria-expanded={details} onClick={() => setDetails(!details)}>
                    Details
                  </Button>
                </div>
                <Body item={item} now={props.now} onOpen={props.onOpen} />
              </>
            )}
          </div>
          {item && (
            <aside className="kd-item-rail" aria-label="Details" data-open={details}>
              <Details item={item} onOpen={props.onOpen} />
            </aside>
          )}
        </div>
      </ReadPicture>
    </section>
  );
}
