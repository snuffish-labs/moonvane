// The picked item beside its list, the same in every tab of Work (boards my-work, sprint, sprint-board, all-items):
// what it is, what starts and moves it, the comment that waits for you, its tasks and what it says.

import type {
  Discussion,
  NearItem,
  RichText as Text,
  WorkItemDetails,
  WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { isKey } from "../bound-keys.js";
import { HelpMark } from "../help/HelpMark.js";
import { useBesideSize } from "../list/beside.js";
import { Chevron } from "../list/ListGroup.js";
import { useRestFocus } from "../list/rest-focus.js";
import { useWindow } from "../list/room.js";
import { ReadPicture } from "../parts/Picture.js";
import { WrittenOn } from "../written.js";
import { keyOf, sprintOf } from "./groups.js";
import { childrenOf, hostOf, isFixedForYou, onGitHub } from "./host.js";
import { Person } from "./item/people.js";
import { type Drafting, Reply } from "./item/Reply.js";
import { listOf, RichText } from "./item/RichText.js";
import { Asked, useAsked } from "./item/WaitsHere.js";
import { CriterionRing, Near, type OpenItem, ReadOnly, SETTLE_MS, useItem } from "./item/WorkItemPage.js";
import { isOurs, pressedIn } from "./ours.js";
import { threadKey } from "./place.js";
import { ItemMark, StartButton } from "./with-claude.js";
import "./item-panel.css";

/** What the panel has from the view around it, whichever tab shows it. */
export type Beside = {
  /** Whether a list has room for the panel beside it. */
  room: boolean;
  items: ItemsBridge;
  now: number;
  /** The view, whose keys the panel answers to. */
  root: RefObject<HTMLElement | null>;
  /** What moves an item. Its sheet is the view's, so a read that takes the row away leaves the sheet as it is. */
  move: (item: WorkItemKey, disabled?: boolean) => ReactNode;
  /** Your part in an item's discussion, when you have one. */
  threadOf: (item: WorkItemKey) => Discussion | null;
  draftingTo: (key: string) => Drafting;
  /** Not now to the comment that waits. */
  onSetAside: (thread: Discussion) => void;
  /** Gives the focus back to the picked row. */
  onRest: () => void;
  /** Opens Settings › Accounts when the token lacks write rights. */
  onSettings: () => void;
};

export const BesideContext = createContext<Beside | null>(null);

const PanelSize = createContext<ReturnType<typeof useBesideSize> | null>(null);

/** A tab of Work, which knows how wide the panel beside its list is: one width for every tab. */
export function WorkMain({ name, children }: { name: string; children: ReactNode }) {
  const main = useRef<HTMLDivElement>(null);
  const size = useBesideSize("devops-panel", main, useWindow("(min-width: 2200px)") ? 480 : 400);
  return (
    <PanelSize.Provider value={size}>
      <div
        ref={main}
        className="kd-work-main"
        role="tabpanel"
        aria-label={name}
        style={{ "--beside": `${size.value}px` } as CSSProperties}
      >
        {children}
      </div>
    </PanelSize.Provider>
  );
}

/** What stands beside a tab's list, with the divider that sizes it. */
export function BesideList({ children }: { children: ReactNode }) {
  const size = useContext(PanelSize);
  if (!size) throw new Error("What is beside a list stands in a tab of the Work view");
  return (
    <>
      <Divider {...size} className="kd-item-panel-divider" what="item panel" dir="row" side="after" step={16} />
      {children}
    </>
  );
}

/** Whether the list that asks has room for its picked item beside it. */
export const useBeside = (): boolean => useContext(BesideContext)?.room ?? false;

function useInWork(): Beside {
  const beside = useContext(BesideContext);
  if (!beside) throw new Error("The panel of an item stands in the Work view");
  return beside;
}

function Parent({
  parent,
  onOpen,
}: {
  parent: NearItem & { criteria: Text | null };
  onOpen: (item: OpenItem) => void;
}) {
  const { organization, id, title, criteria } = parent;
  const wanted = criteria && (listOf(criteria) ?? [criteria]);
  return (
    <section>
      <h3 className="kd-item-caps">From #{id}</h3>
      <button type="button" className="kd-item-link" onClick={() => onOpen({ organization, id, title })}>
        {title}
      </button>
      {wanted && (
        <ul aria-label="What it has to make true">
          {wanted.map((text, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may say the same, and they don't move.
            <li key={i}>
              <CriterionRing state="notStarted" />
              <RichText text={text} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const left = (tasks: NearItem[]) => tasks.filter((t) => t.category !== "finished");

/** What is to start comes first, as on a board. */
const STAGES: readonly NearItem["category"][] = ["proposed", "inProgress", "resolved", null];

/** The item's tasks under their states, each on as many lines as it takes. What is done is one line until it is opened. */
function Tasks({ tasks, onOpen }: { tasks: NearItem[]; onOpen: (item: OpenItem) => void }) {
  const [doneShown, setDoneShown] = useState(false);
  const doneAt = useRef<HTMLElement>(null);
  // Opening the line takes away the button: where that had the focus, the first task it showed gets it.
  const byKeys = useRef(false);
  useEffect(() => {
    if (doneShown && byKeys.current) doneAt.current?.querySelector("button")?.focus();
  }, [doneShown]);
  const open = left(tasks).toSorted((a, b) => STAGES.indexOf(a.category) - STAGES.indexOf(b.category));
  const done = tasks.filter((t) => t.category === "finished");
  const stages = [...new Set(open.map((t) => t.state)), ...(doneShown && done.length > 0 ? [null] : [])];
  return (
    <>
      {stages.map((state) => {
        const here = state === null ? done : open.filter((t) => t.state === state);
        return (
          <section key={state ?? "done"} ref={state === null ? doneAt : undefined}>
            <h3 className="kd-item-caps">
              {state ?? "Done"}, {here.length}
            </h3>
            <Near items={here} onOpen={onOpen} />
          </section>
        );
      })}
      {!doneShown && done.length > 0 && (
        <button
          type="button"
          className="kd-item-panel-done"
          aria-expanded="false"
          onClick={(e) => {
            byKeys.current = document.activeElement === e.currentTarget;
            setDoneShown(true);
          }}
        >
          <Chevron open={false} />
          {done.length} done
        </button>
      )}
    </>
  );
}

/** What the item's read adds to what its row says of it. */
function Said({ item, onOpen }: { item: WorkItemDetails; onOpen: (item: OpenItem) => void }) {
  const { description, related } = item;
  return (
    <>
      {"error" in related || <Tasks tasks={related.children} onOpen={onOpen} />}
      <section>
        <h3 className="kd-item-caps">Description</h3>
        {description ? <RichText text={description} /> : <p className="kd-item-note">No description.</p>}
      </section>
      {"error" in related ? (
        <p className="kd-item-error">Couldn't read what it belongs to: {related.error}</p>
      ) : (
        related.parent && <Parent parent={related.parent} onOpen={onOpen} />
      )}
    </>
  );
}

/** Who has it and where it is, once it is read. */
function Who({ item }: { item: WorkItemDetails }) {
  const { assigned, related } = item;
  const tasks = "error" in related ? [] : related.children;
  const facts = [
    assigned ? (assigned.you ? "You" : assigned.name) : "Nobody has it",
    sprintOf(item),
    tasks.length > 0 && `${tasks.length - left(tasks).length} of ${tasks.length} ${childrenOf(item)} done`,
  ];
  return (
    <>
      {assigned && <Person person={assigned} />}
      <span>{facts.filter(Boolean).join(" · ")}</span>
    </>
  );
}

/** Whether a key is for the item beside the list: one of the view's own, pressed on its row or with the focus nowhere. */
const forPicked = (e: KeyboardEvent, view: HTMLElement | null) => !e.repeat && pressedIn(e, view);

/** Opens the panel's own Move, and says Not now to the comment that waits. The list's own keys come first. */
function usePanelKeys(root: Beside["root"], panel: RefObject<HTMLElement | null>, notNow: (() => void) | null) {
  const aside = useRef(notNow);
  aside.current = notNow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!forPicked(e, root.current)) return;
      if (isKey(e, "devops.move")) panel.current?.querySelector<HTMLElement>(".kd-board-move > button")?.click();
      else if (isKey(e, "devops.notNow") && aside.current) aside.current();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, panel]);
}

/** Takes the panel away, where it shows only once it is asked for. */
function Close({ onClose }: { onClose: () => void }) {
  const { root, onRest } = useInWork();
  const close = useRef(onClose);
  close.current = () => {
    // First, since the focus may be on what goes away.
    onRest();
    onClose();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isOurs(e, root.current)) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root]);
  return (
    <Button variant="quiet" kbd="Esc" onClick={() => close.current()}>
      <span aria-hidden="true">×</span>
      <span className="kd-sr-only">Close</span>
    </Button>
  );
}

type HeadProps = Pick<ComponentProps<typeof ItemPanel>, "item" | "mark" | "place" | "onOpen" | "onClose">;

function Head({ item, mark, place, read, onOpen, onClose }: HeadProps & { read: WorkItemDetails | null }) {
  return (
    <header>
      <ItemMark item={{ organization: item.organization, id: item.id }}>{mark}</ItemMark>
      {place && <span className="kd-list-place">{place}</span>}
      <span className="kd-list-number">
        #{item.id}
        {read && ` · ${read.type} · ${read.state}`}
      </span>
      <Button variant="quiet" kbd="↵" onClick={() => onOpen(item)}>
        Open
      </Button>
      {onClose && <Close onClose={onClose} />}
    </header>
  );
}

/** The other keys stay the list's. */
export function ItemPanel(props: {
  item: OpenItem;
  /** What stands before its number: the ring of its state, or its type's icon. */
  mark: ReactNode;
  /** Its repository or project, where the list doesn't say it. */
  place?: string | undefined;
  /** Who has it, where the list knows before the item is read. */
  who?: ReactNode;
  /** When the list was read, so the item is as new as its row. */
  readAt: string;
  onOpen: (...items: OpenItem[]) => void;
  /** Takes the panel away, where it shows only once it is asked for. */
  onClose?: (() => void) | undefined;
}) {
  const { item, mark, place, who, readAt, onOpen, onClose } = props;
  const beside = useInWork();
  const { items, now, root, onRest, onSettings } = beside;
  const key = { organization: item.organization, id: item.id };
  const readPicture = useCallback((src: string) => items.picture(item.organization, src), [items, item.organization]);
  const { item: read, error, again } = useItem(key, items, SETTLE_MS, readAt);
  const drafting = beside.draftingTo(threadKey(key));
  const { waits, asked, answers, notNow, drafted } = useAsked(beside.threadOf(key), drafting.draft, beside.onSetAside);
  const panel = useRef<HTMLElement>(null);
  const onMouseDown = useRestFocus(onRest);
  usePanelKeys(root, panel, notNow);
  const openRelated = (next: OpenItem) => (keyOf(next) === keyOf(item) ? onOpen(next) : onOpen(item, next));
  return (
    <ReadPicture value={readPicture}>
      <WrittenOn on={{ item: key, onItem: openRelated }}>
        <BesideList>
          <aside
            ref={panel}
            className="kd-item-panel"
            aria-label={`#${item.id}`}
            tabIndex={-1}
            onMouseDown={onMouseDown}
          >
            <Head {...{ item, mark, place, read, onOpen, onClose }} />
            <h2>
              {read?.title ?? item.title}
              <HelpMark part={onGitHub(item) ? "devops.issue" : "devops.item"} />
            </h2>
            <p className="kd-item-panel-who">
              {who ?? (read && <Who item={read} />)}
              {read && (
                <>
                  {" · "}
                  <a href={read.url} target="_blank" rel="noreferrer noopener">
                    {hostOf(item)} ↗
                  </a>
                </>
              )}
            </p>
            <div className="kd-item-panel-does">
              <StartButton item={key} />
              {beside.move(key, read !== null && isFixedForYou(read))}
            </div>
            {read?.readOnly && <ReadOnly what={read.readOnly} onSettings={onSettings} />}
            {error && <p className="kd-item-error">Couldn't read what it says: {error}</p>}
            {asked && (
              <Asked thread={asked} now={now} onNotNow={drafted ? null : notNow}>
                {answers && (
                  <Reply
                    {...drafting}
                    {...key}
                    item={read}
                    comments={asked.comments}
                    items={items}
                    root={root}
                    draftKey
                    {...(waits && drafted && notNow && { notNow })}
                    onChanged={again}
                    onLeave={onRest}
                  />
                )}
              </Asked>
            )}
            {read ? (
              <Said item={read} onOpen={openRelated} />
            ) : (
              !error && <p className="kd-item-note">Reading what it says…</p>
            )}
          </aside>
        </BesideList>
      </WrittenOn>
    </ReadPicture>
  );
}
