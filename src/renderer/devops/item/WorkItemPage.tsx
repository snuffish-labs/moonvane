import type {
  CriteriaCheck,
  CriterionCheck,
  ExplainedBuild,
  ItemPull,
  KnownItem,
  NearItem,
  RichText as Text,
  Discussion as Thread,
  WorkItemDetails,
  WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import { numberOfKey } from "@moonvane/pulls/protocol";
import { ChevronDown, CircleX, GitBranch, GitPullRequest, Paperclip } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ShortcutId } from "../../../shared/default-keys.js";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Divider } from "../../../ui/components/Divider.js";
import type { KeyHint } from "../../../ui/components/KeysFooter.js";
import { Spark } from "../../../ui/components/Spark.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { sheetOpen } from "../../../ui/sheet-open.js";
import { actOf, isKey, useKeys } from "../../bound-keys.js";
import { ageOf } from "../../clock.js";
import { errorText } from "../../error-text.js";
import { Findable } from "../../find/Findable.js";
import { HelpKeys } from "../../help/HelpKeys.js";
import { HelpMark } from "../../help/HelpMark.js";
import type { HelpPart } from "../../help/parts.js";
import { PullLink } from "../../linked.js";
import { useRestFocus } from "../../list/rest-focus.js";
import { usePanelSize } from "../../panel-size.js";
import { fixable, logUrl } from "../../parts/FailedBuild.js";
import { ReadPicture } from "../../parts/Picture.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { WrittenOn } from "../../written.js";
import { keyOf, sessionFor, sessionsOf } from "../groups.js";
import {
  childrenOf,
  hostOf,
  isClosedToYou,
  isFixedForYou,
  isTextFixedForYou,
  onGitHub,
  there,
  whereOf,
} from "../host.js";
import { OutboxBand, type useOutbox } from "../Outbox.js";
import { isOurs, pressedIn } from "../ours.js";
import { threadKey } from "../place.js";
import { StateRing } from "../StateRing.js";
import { WorkBand, when } from "../WorkBand.js";
import { ageSince, agoSince } from "../when.js";
import { StartButton, useClaude, useStart } from "../with-claude.js";
import { Conflict } from "./Conflict.js";
import { canDescribe, EditButton, type Editing, Editor, type Edits, firstPart, type Part, useEdits } from "./Edit.js";
import { FoldedText } from "./Folded.js";
import { foldOf } from "./folds.js";
import { type Gives, useGives } from "./Gives.js";
import { History } from "./History.js";
import { MoveMenu, useChangeSheet } from "./Move.js";
import { haversOf, nameOf, namesOf, Person } from "./people.js";
import { type Drafting, Reply } from "./Reply.js";
import { listOf, RichText, wordsOf } from "./RichText.js";
import { type Found, TasksSheet } from "./Tasks.js";
import { type Checked, foundOf, useCheck } from "./use-check.js";
import { Asked, FailedBuilds, useAsked, waitsWords } from "./WaitsHere.js";
import "./item.css";

/** An item the page shows, with its title until it is read. */
/** `link`: the address of the link in a text that opened it, which gets the focus on the way back. */
export type OpenItem = WorkItemKey & { title: string; link?: string };
const openOf = ({ organization, id, title }: NearItem): OpenItem => ({ organization, id, title });

const done = (items: NearItem[]) => items.filter((i) => i.category === "finished").length;

/**
 * The item as it was last read, then as it is now, asked for after `wait` ms and again for a new `listRead`; `error` is
 * why the last read failed, and `title` what it was called when read here, as what is known can be older.
 */
export function useItem(
  { organization, id }: WorkItemKey,
  items: Pick<ItemsBridge, "known" | "read" | "check">,
  wait = 0,
  listRead = "",
) {
  const [known, setKnown] = useState<KnownItem | null>(null);
  const [title, setTitle] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [times, setTimes] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `times` and `listRead` are why it reads again.
  useEffect(() => {
    let current = true;
    const key = { organization, id };
    setError(null);
    const failed = (err: unknown) => current && setError(errorText(err));
    // What is known never replaces what was read now, whichever answers first.
    items
      .known(key)
      .then(
        (before) =>
          current && setKnown((read) => (read ? { ...(before?.check && { check: before.check }), ...read } : before)),
        failed,
      );
    const answered = (item: WorkItemDetails) => {
      if (!current) return;
      setKnown((had) => ({ ...had, at: new Date().toISOString(), item }));
      setTitle(item.title);
    };
    const reading = setTimeout(() => items.read(key).then(answered, failed), wait);
    return () => {
      current = false;
      clearTimeout(reading);
    };
  }, [items, organization, id, wait, listRead, times]);
  const onFound = useCallback((check: CriteriaCheck) => {
    // It asked for the pull request after the item was read, so its commit is the newer one.
    const seen = (p: ItemPull) => ("head" in p && p.id === check.pull ? { ...p, head: check.head } : p);
    setKnown((had) => had && { ...had, check, item: { ...had.item, pulls: had.item.pulls.map(seen) } });
  }, []);
  const checked = useCheck({ organization, id }, known, items, onFound);
  const again = useCallback(() => setTimes((n) => n + 1), []);
  return { item: known?.item ?? null, at: known?.at, title, error, again, checked };
}

function Section(props: { title: string; help?: HelpPart | undefined; edit?: ReactNode; children: ReactNode }) {
  const { title, help, edit, children } = props;
  return (
    <section className="kd-item-section">
      <h3 className="kd-item-caps">
        {title}
        {help && <HelpMark part={help} />}
      </h3>
      {edit && <div className="kd-item-section-head">{edit}</div>}
      {children}
    </section>
  );
}

const SAYS: Record<CriterionCheck["state"], string> = {
  met: "Met",
  underWay: "Under way",
  notStarted: "Not started",
  unclear: "Couldn't tell",
};

/** Its word stands at the end of the row, so the ring says nothing. */
export function CriterionRing({ state }: { state: CriterionCheck["state"] }) {
  if (state === "met" || state === "notStarted")
    return <StatusRing state={state === "met" ? "done" : "idle"} size={16} />;
  return (
    <span className="kd-ring" aria-hidden="true">
      <StateRing category={state === "underWay" ? "inProgress" : null} size={16} />
    </span>
  );
}

/** Criteria that are a list, one to a row with what Claude found of it; any other text as it was written. */
function Criteria(props: { title: string; text: Text; from?: string; check?: CriteriaCheck | null; edit?: ReactNode }) {
  const { title, text, from, check = null, edit } = props;
  const items = useMemo(() => listOf(text), [text]);
  return (
    <Section title={title} help={from ? undefined : "devops.criteria"} edit={edit}>
      {items ? (
        <ul className="kd-item-tile kd-item-rows" aria-label={title}>
          {items.map((item, i) => {
            const found = foundOf(check, wordsOf(item));
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may say the same, and they don't move.
              <li key={i}>
                <CriterionRing state={found?.state ?? "notStarted"} />
                <div>
                  <RichText text={item} />
                  {from && <p className="kd-item-note">From {from}</p>}
                  {found && (found.path || found.note) && (
                    <p className="kd-item-note">
                      {found.path && (
                        <span className="kd-item-file" title={found.path}>
                          {found.path.split("/").at(-1)}
                        </span>
                      )}{" "}
                      {found.note}
                    </p>
                  )}
                </div>
                {found && (
                  <span className="kd-item-found" data-state={found.state}>
                    {SAYS[found.state]}
                  </span>
                )}
              </li>
            );
          })}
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

export function Near({ items, onOpen }: { items: NearItem[]; onOpen: (item: OpenItem) => void }) {
  return (
    <ul className="kd-item-tile kd-item-near">
      {items
        .toSorted((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))
        .map((item) => (
          <li key={keyOf(item)}>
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

/** How many of the criteria are met, in the past tense once that may no longer hold. */
function metOf({ criteria, old }: NonNullable<Checked["found"]>): string {
  const met = criteria.filter((c) => c.state === "met").length;
  const [one, more] = old ? ["was", "were"] : ["is", "are"];
  return `${met} of ${criteria.length} criteria ${met === 1 ? one : more} met.`;
}

/** Where the item stands, as far as its own fields say; null when they say nothing the page doesn't. */
function standingOf(item: WorkItemDetails): { title: string; note?: string } | null {
  const { related, description, criteria, steps, assigned } = item;
  if ("error" in related) return null;
  const { children, parent } = related;
  if (children.length > 0)
    return {
      title: `${done(children)} of ${children.length} ${childrenOf(item)} ${done(children) === 1 ? "is" : "are"} done.`,
    };
  if (description || criteria || steps || parent) return null;
  if (onGitHub(item))
    return {
      title: "This issue is only a title so far.",
      note: `No description${assigned ? " and no sub-issues" : ", no sub-issues and nobody on it"}.`,
    };
  return {
    title: "This item is only a title so far.",
    note: `No description, no acceptance criteria${assigned ? " and no tasks" : ", no tasks and nobody on it"}.`,
  };
}

/** What Claude did about the criteria, and the button that has it check them. `keyed`: the page answers to its key. */
function CheckLine({ checked, now, keyed }: { checked: Checked; now: number; keyed: boolean }) {
  const { pull, found, running, error, ask } = checked;
  const chips = useKeys(mac);
  const says = running
    ? `Claude is holding the criteria against !${running}…`
    : found
      ? `Claude held the criteria against !${found.pull}, ${agoSince(found.at, now)}${found.old ? `. ${found.old}` : ""}`
      : `Claude hasn't held the criteria against !${pull} yet.`;
  return (
    <div className="kd-item-check">
      <Spark size={14} spinner={running ? "working" : "none"} />
      <p className="kd-item-note" role="status">
        {says}
      </p>
      {ask && (
        <Button variant="secondary" {...(keyed && { kbd: chips("devops.criteria") })} onClick={ask}>
          {found ? "Check again" : "Check the criteria"}
        </Button>
      )}
      {error !== null && (
        <p className="kd-item-error" role="alert">
          Claude couldn't check the criteria: {error}
        </p>
      )}
    </div>
  );
}

function Standing(props: {
  item: WorkItemDetails;
  checked: Checked | null;
  /** What of it waits for you. */
  waits: string | null;
  now: number;
  keyed: boolean;
}) {
  const { checked, waits } = props;
  const standing: ReturnType<typeof standingOf> = checked?.found
    ? { title: metOf(checked.found) }
    : standingOf(props.item);
  if (!standing && !checked && !waits) return null;
  return (
    <Section title="Where it stands">
      {(standing || waits) && <h2 className="kd-item-stands">{[standing?.title, waits].filter(Boolean).join(" ")}</h2>}
      {standing?.note && <p className="kd-item-note">{standing.note}</p>}
      {checked && <CheckLine checked={checked} now={props.now} keyed={props.keyed} />}
    </Section>
  );
}

function Discussion(props: { comments: WorkItemDetails["comments"]; now: number; reply: ReactNode; keyed: boolean }) {
  const { comments, now, reply, keyed } = props;
  const box = reply && <div className="kd-item-tile">{reply}</div>;
  if ("error" in comments)
    return (
      <Section title="Discussion">
        <p className="kd-item-error">Couldn't read the discussion: {comments.error}</p>
        {box}
      </Section>
    );
  if (comments.length === 0)
    return (
      box && (
        <Section title="Discussion" help="devops.reply">
          {box}
        </Section>
      )
    );
  return (
    <Section title={`Discussion, ${comments.length}`} help={keyed ? "devops.reply" : undefined}>
      <div className="kd-item-tile">
        <ul className="kd-item-said">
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
        {reply}
      </div>
    </Section>
  );
}

/** `organization` is the item's. `focused`: you came back from it, so its link gets the focus. */
function PullLine({ pull, organization, focused }: { pull: ItemPull; organization: string; focused: boolean }) {
  const link = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) link.current?.focus();
  }, [focused]);
  if ("error" in pull)
    return (
      <p className="kd-item-line kd-item-error">
        <GitPullRequest aria-hidden="true" />
        Couldn't read !{pull.id}: {pull.error}
      </p>
    );
  const hub = onGitHub({ organization });
  const says = pull.status === "active" ? `${pull.approvals} of ${pull.reviewers} approvals` : pull.status;
  return (
    <p className="kd-item-line">
      <GitPullRequest aria-hidden="true" />
      <span>
        <PullLink
          pull={{ organization: hub ? pull.project : organization, repositoryId: pull.repositoryId, id: pull.id }}
          url={pull.url}
          focus={link}
        >
          {numberOfKey(pull)} {pull.title}
        </PullLink>
        <span className="kd-item-note">{says}</span>
      </span>
    </p>
  );
}

const sizeOf = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The sessions that were started from the item, done ones too; each opens. */
function Sessions({ item }: { item: WorkItemKey }) {
  const { sessions, onSession } = useClaude();
  const had = sessionsOf(item, sessions);
  if (had.length === 0) return null;
  return (
    <Section title="Sessions">
      {had.map((s) => (
        <button key={s.id} type="button" className="kd-item-line kd-item-link" onClick={() => onSession(s.id)}>
          <StatusRing state={s.ring} size={14} />
          <span>{s.name}</span>
          <span className="kd-sr-only">{s.status}</span>
          <span className="kd-item-note">{s.age}</span>
        </button>
      ))}
    </Section>
  );
}

/** Whether the item's history shows, and the button that shows or hides it. */
type Shown = { history: boolean; onHistory: () => void };

/** Its facts by name; one that is null isn't said. */
function factsOf(item: WorkItemDetails, gives: Gives): [string, ReactNode, ReactNode?][] {
  const [, ...sprint] = item.sprint.split("\\");
  return [
    ["State", item.state],
    ["Assigned", namesOf(haversOf(item), "Nobody"), gives.assigned],
    ["Severity", item.severity],
    ["Found in", item.foundIn],
    [onGitHub(item) ? "Milestone" : "Sprint", sprint.at(-1) ?? "Not in one", gives.sprint],
    ["Left", item.remaining === null ? null : `${item.remaining} h`],
  ];
}

function Details(
  props: {
    item: WorkItemDetails;
    failed: ExplainedBuild | undefined;
    now: number;
    keyed: boolean;
    onOpen: (item: OpenItem) => void;
    linked: number | string | null;
    gives: Gives;
  } & Shown,
) {
  const { item, failed, onOpen } = props;
  const chips = useKeys(mac);
  const { related, branches, pulls, morePulls, attachments } = item;
  return (
    <>
      <Section title="Details" help={props.keyed ? "devops.move" : undefined}>
        <dl className="kd-item-facts">
          {factsOf(item, props.gives).map(
            ([name, value, give]) =>
              value && (
                <div key={name} data-gives={give ? "" : undefined}>
                  <dt>{name}</dt>
                  <dd>{give ?? value}</dd>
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
      <Sessions item={item} />
      {(branches.length > 0 || pulls.length > 0 || failed) && (
        <Section title="Code">
          {branches.map((name) => (
            <p key={name} className="kd-item-line">
              <GitBranch aria-hidden="true" />
              <span className="kd-item-mono">{name}</span>
            </p>
          ))}
          {pulls.map((pull) => (
            <PullLine key={pull.id} pull={pull} organization={item.organization} focused={pull.id === props.linked} />
          ))}
          {failed && (
            <p className="kd-item-line kd-item-broke">
              <CircleX aria-hidden="true" />
              Build failed
              <span className="kd-item-note">{ageSince(failed.finished, props.now)}</span>
            </p>
          )}
          {morePulls > 0 && (
            <p className="kd-item-note">
              {morePulls} older pull {morePulls === 1 ? "request" : "requests"} {there(item)}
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
      {!onGitHub(item) && (
        <Section title="History">
          <Button
            variant="secondary"
            {...(props.keyed && { kbd: chips("devops.history") })}
            aria-expanded={props.history}
            onClick={props.onHistory}
          >
            {props.history ? "Hide what changed" : "Show what changed"}
          </Button>
        </Section>
      )}
    </>
  );
}

function PartOf({ parent, onOpen }: { parent: NearItem; onOpen: (item: OpenItem) => void }) {
  return (
    <button type="button" className="kd-item-line kd-item-link" onClick={() => onOpen(openOf(parent))}>
      <TypeIcon type={parent.type} />
      <span>
        #{parent.id} {parent.title}
      </span>
    </button>
  );
}

/** The description under who wrote it, or what starts one. */
function Description({ item, edit }: { item: WorkItemDetails; edit: ReactNode }) {
  const { description, createdBy } = item;
  if (!description)
    return (
      edit && (
        <Section title="Description" help="devops.text">
          {edit}
        </Section>
      )
    );
  const by = <span className="kd-item-note">Written by {createdBy.you ? "you" : createdBy.name}</span>;
  return (
    <Section
      title="Description"
      help={edit ? "devops.text" : undefined}
      edit={
        <>
          {by}
          {edit}
        </>
      }
    >
      {/* What you unfolded goes with the text it was of. */}
      <FoldedText key={description.text} text={description} />
    </Section>
  );
}

function Builds({ here, now }: { here: Here; now: number }) {
  const { builds, fix, onFix } = here;
  if (builds.length === 0) return null;
  return (
    <Section title={builds.length === 1 ? "The build" : "The builds"}>
      <FailedBuilds {...{ builds, now, onFix }} fixes={fix !== null} />
    </Section>
  );
}

/** What goes under the item, and the button that adds to it. */
function Under(props: {
  item: WorkItemDetails;
  children: NearItem[];
  onOpen: (item: OpenItem) => void;
  adds: ReactNode;
  keyed: boolean;
}) {
  const { item, children, onOpen, adds, keyed } = props;
  if (children.length === 0 && !adds) return null;
  const name = onGitHub(item) ? "Sub-issues" : "Tasks";
  return (
    <Section
      title={children.length > 0 ? `${name}, ${done(children)} of ${children.length} done` : name}
      help={keyed ? "devops.tasks" : undefined}
      edit={adds}
    >
      {children.length > 0 && <Near items={children} onOpen={onOpen} />}
    </Section>
  );
}

function Body(props: {
  item: WorkItemDetails;
  checked: Checked | null;
  now: number;
  keyed: boolean;
  onOpen: (item: OpenItem) => void;
  reply: ReactNode;
  edits: Edits | undefined;
  here: Here | undefined;
  /** The button that adds what goes under it, where that is done here. */
  adds: ReactNode;
  /** What stands over the item's own text. */
  children: ReactNode;
}) {
  const { item, checked, now, onOpen, edits, here } = props;
  const { related } = item;
  const { parent, children } = "error" in related ? { parent: null, children: [] } : related;
  // What a task has to make true is written on the item it is part of.
  const wanted = !item.criteria && children.length === 0 ? parent?.criteria : null;
  const editing = edits?.editing?.what;
  const editor = (what: Part, title: string) =>
    edits?.editing?.what === what &&
    !edits.conflict && (
      <Section title={title}>
        <Editor editing={edits.editing} edits={edits} />
      </Section>
    );
  const edit = (what: Part) =>
    edits && !editing && <EditButton what={what} keyed={what === firstPart(item)} edits={edits} />;
  return (
    <>
      <div className="kd-item-column">
        {edits?.sheet}
        {edits?.conflict && <Conflict edits={edits} />}
        {props.children}
        {editor("title", "Title")}
        <Standing {...{ item, checked, now }} waits={here?.says ?? null} keyed={props.keyed} />
        {editor("description", "Description") || (
          <Description item={item} edit={canDescribe(item) && edit("description")} />
        )}
        {item.steps && (
          <Section title="How to see it">
            <div className="kd-item-read">
              <RichText text={item.steps} />
            </div>
          </Section>
        )}
        {editor("criteria", "Acceptance criteria") ||
          (item.criteria && (
            <Criteria
              title="Acceptance criteria"
              text={item.criteria}
              check={checked?.found ?? null}
              edit={edit("criteria")}
            />
          ))}
        {parent && wanted && <Criteria title="What it has to make true" text={wanted} from={`#${parent.id}`} />}
        {here && <Builds here={here} now={now} />}
        {here?.asked}
      </div>
      <div className="kd-item-column">
        <Under {...{ item, children, onOpen }} adds={props.adds} keyed={props.keyed} />
        <Discussion comments={item.comments} now={now} reply={props.reply} keyed={props.keyed} />
      </div>
    </>
  );
}

const mac = navigator.userAgent.includes("Macintosh");

/**
 * → and ← on a long description, whose lines and Show all are marked `data-unfold`: → opens the line that has the
 * focus, else the first that is folded, and ← folds it, else the last that is open; with ⇧ all of them. Whether there
 * was one to press.
 */
function foldKey(e: KeyboardEvent, page: HTMLElement | null): boolean {
  if ((e.key !== "ArrowRight" && e.key !== "ArrowLeft") || e.repeat || !isOurs(e, page, e.shiftKey)) return false;
  // With text marked, the arrows are the browser's: ⇧ with one makes the marking longer.
  if (getSelection()?.isCollapsed === false) return false;
  const open = e.key === "ArrowLeft";
  const lines = [...(page?.querySelectorAll<HTMLElement>(`[data-unfold][aria-expanded="${open}"]`) ?? [])];
  // The line that has the focus comes before the first or the last.
  const own = e.target instanceof Element ? lines.filter((line) => line === e.target) : [];
  const one = own.length > 0 ? own : open ? lines.slice(-1) : lines.slice(0, 1);
  const pressed = e.shiftKey ? lines : one;
  for (const line of pressed) line.click();
  pressed[0]?.scrollIntoView?.({ block: "nearest" });
  return pressed.length > 0;
}

/** What of the item couldn't be read, if anything. `keyed`: the refresh key reads it again here. */
export function ReadFailed(props: {
  shown: ReturnType<typeof useItem>;
  now: number;
  keyed: boolean;
  offline?: boolean | undefined;
  of?: WorkItemKey;
}) {
  const { item, at, error, again } = props.shown;
  const chips = useKeys(mac);
  const tryAgain = (
    <Button variant="secondary" {...(props.keyed && { kbd: chips("devops.refresh") })} onClick={again}>
      Try again
    </Button>
  );
  const unopenedOffline = error !== null && !item && props.offline === true && props.of !== undefined;
  return (
    <>
      {error !== null && (
        <div className="kd-item-failed" role="alert">
          <p>
            {unopenedOffline
              ? `You haven't opened #${props.of?.id} before, so its description and discussion aren't on disk. Replies and moves need a connection once to read it first.`
              : `${at ? `This is the item as it was read ${when(at, props.now)}. ` : ""}Couldn't read it from ${props.of ? hostOf(props.of) : "Azure DevOps"}: ${error}`}
          </p>
          {tryAgain}
        </div>
      )}
      {item?.failed && (
        <div className="kd-item-failed" role="alert">
          <p>Couldn't read who you are here, or what its state means: {item.failed}</p>
          {tryAgain}
        </div>
      )}
    </>
  );
}

/** The width of an item's facts beside its text, in pixels (DESIGN.md › Layout). */
const FACTS = { usual: 300, min: 240, max: 480 };

/** What of the item waits for you, on a page that takes the keys. */
type Here = {
  builds: readonly ExplainedBuild[];
  onFix: (build: ExplainedBuild) => void;
  /** Fixes the last build that failed, unless a session is open for the item. */
  fix: (() => void) | null;
  /** The comment that waits for your answer. */
  asked: ReactNode;
  says: string | null;
};

/** The page's first button, which the key that starts a session presses. */
function First({ item, fix }: { item: WorkItemDetails; fix: (() => void) | null | undefined }) {
  const chips = useKeys(mac);
  if (!fix) return <StartButton item={item} />;
  return (
    <Button variant="primary" kbd={chips("devops.start")} onClick={fix}>
      Fix the build in a session
    </Button>
  );
}

/** The item's strips and all under its head. `main` is what scrolls, for a page that takes the focus and the keys. */
function ItemBody(
  props: {
    shown: ReturnType<typeof useItem>;
    /** The item, with its title until it is read. */
    id: OpenItem;
    items: ItemsBridge;
    now: number;
    onOpen: (item: OpenItem) => void;
    details: boolean;
    onDetails: () => void;
    main?: RefObject<HTMLDivElement | null>;
    /** Where you write to the team, on a page that takes the keys. */
    reply?: ReactNode;
    edits?: Edits | undefined;
    here?: Here;
    /** The button that adds what goes under it, where that is done here. */
    adds?: ReactNode;
    gives?: Gives;
    /** A band over it says why the last read failed. */
    said?: boolean;
    /** Whether Azure DevOps is offline. */
    offline?: boolean;
    /** The link you came back to. */
    linked?: number | string | null;
  } & Shown,
) {
  const { shown, items, details, onDetails, main, history, onHistory, here } = props;
  const chips = useKeys(mac);
  const { item, error } = shown;
  const { organization, id } = props.id;
  const facts = usePanelSize("devops-item", FACTS);
  const readPicture = useCallback((src: string) => items.picture(organization, src), [items, organization]);
  return (
    <>
      <ReadFailed
        shown={props.said ? { ...shown, error: null } : shown}
        now={props.now}
        keyed={main !== undefined}
        offline={props.offline}
        of={props.id}
      />
      <ReadPicture value={readPicture}>
        <div className="kd-item-body">
          <div className="kd-item-scroll">
            <header className="kd-item-top">
              <div>
                <h2 className="kd-item-title">
                  {(item ?? props.id).title}
                  <HelpMark part={onGitHub(props.id) ? "devops.issue" : "devops.item"} />
                </h2>
                {item && props.edits && !props.edits.editing && (
                  <EditButton what="title" keyed={firstPart(item) === "title"} edits={props.edits} />
                )}
              </div>
              {item && (
                <p className="kd-item-who">
                  {item.assigned && <Person person={item.assigned} />}
                  {namesOf(haversOf(item), "Nobody has it")}
                </p>
              )}
            </header>
            <div ref={main} className="kd-item-main" {...(main && { tabIndex: -1, "data-view-focus": "" })}>
              {!item && error === null && <p className="kd-item-note">Reading #{id}…</p>}
              {item && (
                <WrittenOn on={{ item: { organization, id }, onItem: props.onOpen }} back={props.linked ?? null}>
                  <div className="kd-item-fold">
                    <First item={item} fix={here?.fix} />
                    <span>{item.state}</span>
                    <span>{namesOf(haversOf(item), "Nobody")}</span>
                    <InDevOps item={item} />
                    <Button
                      variant="quiet"
                      {...(main && { kbd: chips("devops.details") })}
                      aria-expanded={details}
                      onClick={onDetails}
                    >
                      Details
                    </Button>
                  </div>
                  <Body
                    {...{ item, checked: shown.checked, now: props.now, keyed: main !== undefined }}
                    onOpen={props.onOpen}
                    reply={props.reply}
                    edits={props.edits}
                    here={here}
                    adds={props.adds}
                  >
                    {history && (
                      <History
                        // A save since then belongs in it.
                        key={item.rev}
                        {...{ item, items, now: props.now, keyed: main !== undefined }}
                        person={(person) => <Person person={person} />}
                        onClose={onHistory}
                      />
                    )}
                  </Body>
                </WrittenOn>
              )}
            </div>
          </div>
          {item && (
            <>
              <Divider {...facts} className="kd-item-divider" what="details" dir="row" side="after" step={16} />
              <aside
                className="kd-item-rail"
                aria-label="Details"
                data-open={details}
                style={{ "--item-facts": `${facts.value}px` } as CSSProperties}
              >
                <First item={item} fix={here?.fix} />
                <Details
                  {...{ item, history, onHistory, now: props.now, keyed: main !== undefined }}
                  failed={here?.builds[0]}
                  onOpen={props.onOpen}
                  linked={props.linked ?? null}
                  gives={props.gives ?? {}}
                />
              </aside>
            </>
          )}
        </div>
      </ReadPicture>
    </>
  );
}

const InDevOps = ({ item }: { item: WorkItemDetails }) => (
  <a className="kd-button" data-variant="secondary" href={item.url} target="_blank" rel="noreferrer noopener">
    Open {there(item)} ↗
  </a>
);

/** An item in a head: where it is, its number and, once it is read, its type and state. Its title stands whole under the head. */
function Numbered({ item, open }: { item: WorkItemDetails | null; open: OpenItem }) {
  const where = whereOf(item ?? open);
  return (
    <span className="kd-item-mono">
      {where !== undefined && (
        <strong className="kd-list-place" title={where}>
          {where}
        </strong>
      )}
      <span>
        {where !== undefined && " "}#{open.id}
        {item && ` · ${item.type} · ${item.state}`}
      </span>
    </span>
  );
}

/** What a screen reader calls the item's page. */
const labelOf = (item: WorkItemDetails | null, open: OpenItem) =>
  [whereOf(item ?? open), `#${open.id}`].filter(Boolean).join(" ");

const OFF: Record<NonNullable<WorkItemDetails["readOnly"]>, string> = {
  any: "Your sign-in lacks Work Items (Read & write), so replies, moves and edits are off.",
  item: "Your permissions in its project don't let you comment on this item, so replies are off.",
  changes: "Your access to its repository doesn't let you change this issue, so moves and edits are off.",
  text: "Your access to its repository doesn't let you edit this issue, so its title and text stay as they are.",
};

const CAN: Record<NonNullable<WorkItemDetails["readOnly"]>, string> = {
  any: "read, not change",
  item: "read, not change",
  changes: "comment, not change",
  text: "comment and move, not edit",
};

/** Why you can't write to an item, and what to do about it when something can be (board read-only). */
export function ReadOnly(props: { what: NonNullable<WorkItemDetails["readOnly"]>; onSettings: () => void }) {
  const { what, onSettings } = props;
  return (
    <div className="kd-item-read-only" role="status">
      <StatusRing state="idle" size={14} />
      <p>
        <b>You can {CAN[what]}.</b> {OFF[what]}
      </p>
      {what === "any" && (
        <Button variant="secondary" onClick={onSettings}>
          See what is missing
        </Button>
      )}
    </div>
  );
}

/** The page's keys, at its foot. */
function Foot({ open, item, edits }: { open: WorkItemKey; item: WorkItemDetails | null; edits: Edits | undefined }) {
  const hasSession = sessionFor(open, useClaude().sessions) !== undefined;
  const hub = onGitHub(open);
  const description = item?.description ?? null;
  const folds = useMemo(() => description !== null && foldOf(description) !== null, [description]);
  const chips = useKeys(mac);
  const hints: KeyHint[] = [
    [[chips("devops.start")], hasSession ? "go to the session" : "start with Claude"],
    ...(folds
      ? ([
          [["→", "←"], "unfold, fold"],
          [["⇧→"], "unfold all"],
        ] as KeyHint[])
      : []),
    ...(!(item && isClosedToYou(item)) ? [[[chips("devops.reply")], "reply"] as KeyHint] : []),
    ...(!(item && isFixedForYou(item)) ? [[[chips("devops.move")], "move"] as KeyHint] : []),
    ...(item?.gives?.includes("assigned") ? [[[chips("devops.people")], "who has it"] as KeyHint] : []),
    ...(item?.gives?.includes("sprint") ? [[[chips("devops.milestone")], "milestone"] as KeyHint] : []),
    ...(edits ? [[[chips("devops.edit")], "edit the text"] as KeyHint] : []),
    ...(!hub ? [[[chips("devops.history")], "history"] as KeyHint] : []),
    [["Esc"], "back"],
  ];
  return <HelpKeys className="kd-work-foot" hints={hints} />;
}

/** Reads the item again once you have signed in again, and says whether what shows is kept from before the network or the sign-in went. */
function useKept(shown: ReturnType<typeof useItem>, props: { item: OpenItem; offline: boolean; refused: boolean }) {
  const { at, error, again } = shown;
  const { refused } = props;
  const was = useRef(refused);
  useEffect(() => {
    if (was.current && !refused) again();
    was.current = refused;
  }, [refused, again]);
  if (error === null || at === undefined) return { offline: null, expired: null };
  if (props.offline) return { offline: { readAt: at, onRetry: again }, expired: null };
  // GitHub's sign-in is renewed in a terminal, as its own words say.
  const expired = !onGitHub(props.item) && /refused the sign-in/i.test(error);
  return { offline: null, expired: expired ? { at, error } : null };
}

/** What of the item waits for you: the keys that act on it, what the page shows of it, and whether you answer it there. */
function useHere(props: ForYou & { item: OpenItem; now: number; drafting: Drafting }) {
  const { item, now, drafting, builds, onFix, thread, onSetAside } = props;
  const { waits, asked, answers, notNow, drafted } = useAsked(thread, drafting.draft, onSetAside);
  const session = sessionFor(item, useClaude().sessions);
  const [last] = builds;
  const fix = last && fixable(last) && !session ? () => onFix(last) : null;
  return {
    answers,
    /** Not now, for Claude's draft to have. */
    notNow: drafted && notNow ? { notNow } : {},
    acts: {
      ...(fix && { "devops.start": fix }),
      ...(last && { "devops.log": () => void window.open(logUrl(last), "_blank", "noopener") }),
      ...(notNow && { "devops.notNow": notNow }),
    },
    here: (reply: ReactNode): Here => ({
      ...{ builds, fix, onFix },
      says: waitsWords(builds, waits),
      asked: asked && (
        <Asked thread={asked} now={now} onNotNow={drafted ? null : notNow}>
          {answers && reply}
        </Asked>
      ),
    }),
  };
}

/** Adding sub-issues to an issue on GitHub (plan GH11); null where that isn't yours to do. A task is added in Sprint. */
function useUnder(props: {
  item: WorkItemDetails | null;
  items: ItemsBridge;
  onChanged: () => void;
  onLate: (why: string) => void;
}) {
  const { item, items, onChanged, onLate } = props;
  const [open, setOpen] = useState(false);
  // What you made of the suggestion, for when the sheet opens again.
  const [found, onFound] = useState<Found | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const chip = useKeys(mac)("devops.tasks");
  if (!item || !onGitHub(item) || isFixedForYou(item)) return null;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return {
    open: () => setOpen(true),
    button: (
      <Button ref={button} variant="quiet" kbd={chip} aria-label="Add sub-issues" onClick={() => setOpen(true)}>
        Add
      </Button>
    ),
    sheet: open && (
      <TasksSheet
        {...{ items, found, onFound, onLate }}
        item={{ organization: item.organization, project: item.project, id: item.id, title: item.title }}
        onChanged={onChanged}
        onClose={close}
      />
    ),
  };
}

type ForYou = {
  /** The builds of yours that failed on it, the last to fail first. */
  builds: readonly ExplainedBuild[];
  onFix: (build: ExplainedBuild) => void;
  /** Its discussion, when you have a part in it. */
  thread: Thread | null;
  /** Not now to the comment that waits. */
  onSetAside: (thread: Thread) => void;
};

/** One work item (board item): what it says and where it stands, with its facts beside it. Only the sheets of its reply, its move and its edits write. */
export function WorkItemPage(
  props: ForYou & {
    item: OpenItem;
    /** The link you came back to, which gets the focus. */
    linked?: number | string | null;
    /** Where Esc goes, as its button says. */
    from: string;
    items: ItemsBridge;
    now: number;
    onBack: () => void;
    onOpen: (item: OpenItem) => void;
    /** What the item is called now, when that isn't what it was opened as. */
    onTitle: (title: string) => void;
    /** Something was sent, so the list it was opened from may say what was. */
    onSent: () => void;
    drafting: Drafting;
    editing: Editing | undefined;
    onEditing: Edits["onEditing"];
    onSettings: () => void;
    outbox: ReturnType<typeof useOutbox>;
    /** Whether the last read of your work found no network. */
    offline: boolean;
    /** Whether that read was refused, as the sign-in had run out. */
    refused: boolean;
  },
) {
  const { items, now, onBack, onOpen, outbox } = props;
  const shown = useItem(props.item, items);
  const { item, title, again, checked } = shown;
  const { onSent, onTitle } = props;
  const onChanged = useCallback(() => {
    again();
    onSent();
  }, [again, onSent]);
  useEffect(() => {
    if (title !== undefined && title !== props.item.title) onTitle(title);
  }, [title, props.item.title, onTitle]);
  // Open where they fold, when the link you come back to is in them.
  const [details, setDetails] = useState(typeof props.linked === "number");
  const [history, setHistory] = useState(false);
  const onHistory = () => setHistory((shown) => !shown);
  // What changed in an issue on GitHub isn't here yet.
  const hub = onGitHub(props.item);
  const start = useStart();
  const itemWaiting = outbox.waiting.filter((w) => threadKey(w) === threadKey(props.item));
  const mine = itemWaiting.length;
  const under = useUnder({ item, items, onChanged, onLate: props.drafting.onLate });
  const waited = useRef(mine);
  // One that went out has changed the item.
  useEffect(() => {
    if (mine < waited.current) onChanged();
    waited.current = mine;
  }, [mine, onChanged]);
  const { offline, expired } = useKept(shown, props);
  const { acts: hereActs, here, answers, notNow } = useHere(props);
  const root = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const move = useRef<HTMLButtonElement>(null);
  const toMove = useCallback(() => move.current?.focus(), []);
  /** The button of what the sheet asks about, which has the focus back once that is gone. */
  const asked = useRef(move);
  const toAsked = useCallback(() => asked.current.current?.focus(), []);
  const { onLate } = props.drafting;
  const moving = useChangeSheet({ items, onChanged, onLate, onClosed: toAsked });
  const askFrom = (button: typeof move) => (asking: Parameters<typeof moving.ask>[0]) => {
    asked.current = button;
    moving.ask(asking);
  };
  const giving = useGives({ item, items, waiting: itemWaiting, askFrom, onUnfold: () => setDetails(true) });
  const { editing, onEditing } = props;
  const editable = useEdits({ editing, onEditing, item, items, onChanged, onLate });
  // One you began stays when it turns out that you may only read.
  const edits = !(item && isTextFixedForYou(item)) || editing ? editable : undefined;
  const writing = (edits ? edits.editing : editing) !== undefined;
  // The field you wrote in goes with the edit, and takes the focus with it.
  useEffect(() => {
    if (!writing) main.current?.focus();
  }, [writing]);
  // On the window: a button that goes away once pressed, such as Try again, leaves the focus nowhere. Before the paint,
  // so that a key answers as soon as its button shows.
  useLayoutEffect(() => {
    const fixed: Record<string, () => void> = {
      ...(edits?.conflict && { Enter: () => onEditing(() => undefined) }),
      Escape: onBack,
    };
    const acts: Partial<Record<ShortcutId, () => void>> = {
      "devops.criteria": () => checked?.ask?.(),
      "devops.details": () => setDetails((shown) => !shown),
      ...(!hub && { "devops.history": onHistory }),
      "devops.start": () => start(props.item),
      ...hereActs,
      "devops.move": () => move.current?.click(),
      ...giving.acts,
      ...(under && { "devops.tasks": under.open }),
      "devops.outbox": () => outbox.waiting.length > 0 && outbox.list(),
      "devops.edit": () => {
        edits?.at.current?.focus();
        edits?.at.current?.click();
      },
    };
    const handlesEnter = (e: KeyboardEvent) =>
      e.key === "Enter" && e.target instanceof Element && e.target.closest("a, button") !== null;
    const reloads = (e: KeyboardEvent) =>
      isKey(e, "devops.refresh", mac) && !e.defaultPrevented && !sheetOpen(root.current);
    const actFor = (e: KeyboardEvent) => {
      if (e.repeat || !pressedIn(e, root.current)) return undefined;
      return actOf(e, acts, mac) ?? (isOurs(e, root.current) ? fixed[e.key] : undefined);
    };
    const onKey = (e: KeyboardEvent) => {
      // On a button or a link ↵ is its own.
      if (handlesEnter(e)) return;
      if (foldKey(e, root.current)) return e.preventDefault();
      const act = reloads(e) ? again : actFor(e);
      if (!act) return;
      act();
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const reply = item && (
    <Reply
      {...props.drafting}
      {...{ item, root, items }}
      organization={item.organization}
      id={item.id}
      comments={"error" in item.comments ? [] : item.comments}
      {...notNow}
      onChanged={onChanged}
      onLeave={() => main.current?.focus()}
    />
  );
  return (
    // A click beside its text would else give the focus to the window's main region, where the page's keys don't act.
    <section ref={root} className="kd-item" aria-label={labelOf(item, props.item)} tabIndex={-1}>
      <header className="kd-item-head">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          {props.from}
        </Button>
        <Numbered item={item} open={props.item} />
        {item && (
          <MoveMenu
            items={items}
            button={move}
            disabled={isFixedForYou(item)}
            load={async () => item}
            onPick={askFrom(move)}
            onClosed={toMove}
          >
            <span>{item.state}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </MoveMenu>
        )}
        {item && <InDevOps item={item} />}
      </header>
      {moving.sheet}
      {under?.sheet}
      {outbox.sheet}
      <OutboxBand
        {...{ now, waiting: itemWaiting, onList: outbox.list }}
        offline={offline ?? undefined}
        signInRefused={props.refused || expired !== null}
      />
      {expired && (
        <WorkBand
          work={{ ...expired, failures: [], signInRefused: true, offline: false, next: null }}
          now={now}
          onRetry={again}
          onSignIn={props.onSettings}
        />
      )}
      {item?.readOnly && <ReadOnly what={item.readOnly} onSettings={props.onSettings} />}
      <Findable>
        {" "}
        <ItemBody
          {...{ shown, items, now, onOpen, details, main, edits, history, onHistory }}
          id={props.item}
          said={(offline ?? expired) !== null}
          offline={props.offline}
          linked={props.linked ?? null}
          onDetails={() => setDetails(!details)}
          reply={!answers && reply}
          here={here(reply)}
          adds={under?.button}
          gives={giving.gives}
        />
      </Findable>
      <Foot {...{ item, edits }} open={props.item} />
    </section>
  );
}

/** How long a row must stay picked before its item is read, so moving through the list doesn't read every one. */
export const SETTLE_MS = 250;

/** The list's picked item beside it in a wide window (board my-work at 3440px). The keys stay the list's. */
export function WorkItemBeside(props: {
  item: OpenItem;
  items: ItemsBridge;
  now: number;
  /** When the list was read, so the item is as new as its row. */
  listRead: string;
  /** A click anywhere in it gives the focus back to the list. */
  onRest: () => void;
  /** The item takes the list's place. */
  onFull: () => void;
  /** The link you came back to, which gets the focus. */
  linked: number | string | null;
  onOpen: (item: OpenItem) => void;
}) {
  const { items, now, onOpen } = props;
  const shown = useItem(props.item, items, SETTLE_MS, props.listRead);
  const [details, setDetails] = useState(false);
  const [history, setHistory] = useState(false);
  const onHistory = () => setHistory((shown) => !shown);
  const onMouseDown = useRestFocus(props.onRest);
  return (
    <section className="kd-item" aria-label={labelOf(shown.item, props.item)} tabIndex={-1} onMouseDown={onMouseDown}>
      <header className="kd-item-head">
        <Numbered item={shown.item} open={props.item} />
        <Button variant="quiet" kbd="↵" onClick={props.onFull}>
          Open
        </Button>
      </header>
      <ItemBody
        {...{ shown, items, now, onOpen, details, history, onHistory }}
        id={props.item}
        linked={props.linked}
        onDetails={() => setDetails(!details)}
      />
    </section>
  );
}
