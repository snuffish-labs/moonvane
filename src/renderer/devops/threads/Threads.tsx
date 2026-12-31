// Work's Threads tab (board threads, plan DO8): the discussions that concern you by who they wait for, beside the
// picked one, where you can reply. Only the reply's sheet writes to Azure DevOps.

import type { Discussion, ItemComment } from "@moonvane/azure-devops/protocol";
import { ChevronRight } from "lucide-react";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { type Place, placeOfItem } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { Divider } from "../../../ui/components/Divider.js";
import { ContextMenu } from "../../../ui/components/Menu.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { actOf, useKeys } from "../../bound-keys.js";
import { Folded } from "../../find/unfold.js";
import { HelpMark } from "../../help/HelpMark.js";
import { clicks } from "../../list/clicks.js";
import { useRestFocus } from "../../list/rest-focus.js";
import { shareOfParent, usePanelSize } from "../../panel-size.js";
import { ReadPicture } from "../../parts/Picture.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { Nowhere } from "../../places/Nowhere.js";
import { useWrittenBack, WrittenOn } from "../../written.js";
import { inPlace } from "../host.js";
import { Person } from "../item/people.js";
import { type Drafting, isDrafted, Reply } from "../item/Reply.js";
import { linksTo, RichText } from "../item/RichText.js";
import { type OpenItem, ReadFailed, ReadOnly, SETTLE_MS, useItem } from "../item/WorkItemPage.js";
import { isOurs, pressedIn } from "../ours.js";
import { threadKey } from "../place.js";
import { useRowMenu } from "../row-menu.js";
import { ageSince, agoSince } from "../when.js";
import { Earlier, foldedCount } from "./Earlier.js";
import { dayOf, groupThreads, itemOf, standing, threadLead, waitsForYou } from "./words.js";
import "./threads.css";

/** The row last moved to, by `threadKey`, which is kept while its item is open. */
type Picks = {
  picked: string | null;
  onPick: (key: string) => void;
  onOpen: (item: OpenItem) => void;
  /** Not now to the mention that waits, or that taken back. */
  onSetAside: (thread: Discussion, aside: boolean) => void;
};

function Row(props: {
  thread: Discussion;
  /** Whether it says which project or repository it is in. */
  named: boolean;
  now: number;
  picked: boolean;
  /** Gets the focus when the view does. */
  focused: boolean;
  /** The list's one tab stop. */
  rests: boolean;
  onPick: () => void;
  onOpen: () => void;
  menu: Pick<ComponentProps<typeof ContextMenu>, "top" | "groups">;
}) {
  const { thread, named, now, picked, focused, rests, onPick, onOpen, menu } = props;
  const { comment, comments } = thread;
  return (
    <ContextMenu render={<li />} className="kd-thread-row" data-picked={picked || undefined} {...menu}>
      <Person person={thread.with} />
      <div>
        <div className="kd-thread-top">
          <button
            type="button"
            className="kd-thread-title"
            tabIndex={rests ? 0 : -1}
            aria-current={picked || undefined}
            data-view-focus={focused || undefined}
            onFocus={onPick}
            {...clicks(onOpen, onPick)}
          >
            {thread.title}
          </button>
          <span className="kd-item-mono">
            {ageSince(comment.created, now)} · {comments.length}
            <span className="kd-sr-only">{comments.length === 1 ? " message" : " messages"}</span>
          </span>
        </div>
        <p className="kd-item-note">
          {named && <b className="kd-list-place">{thread.project}</b>}
          {comment.author.you && "You: "}
          {comment.text}
        </p>
      </div>
    </ContextMenu>
  );
}

function Comment({ comment, now }: { comment: ItemComment; now: number }) {
  return (
    <li className="kd-thread-said">
      <Person person={comment.author} />
      <div>
        <p className="kd-item-said-head">
          <b>{comment.author.you ? "You" : comment.author.name}</b>
          <span className="kd-item-mono">
            {dayOf(comment.created, now)}
            {comment.edited && ", edited"}
          </span>
        </p>
        <RichText text={comment.text} />
      </div>
    </li>
  );
}

/** The comment that waits for you, standing out from the rest. */
function Waiting(props: {
  thread: Discussion;
  comment: ItemComment;
  now: number;
  /** Null when Claude's draft under it has the button. */
  onNotNow: (() => void) | null;
}) {
  const { thread, comment, now, onNotNow } = props;
  const chips = useKeys();
  return (
    <li className="kd-thread-waits">
      <p className="kd-item-said-head">
        <StatusRing state="waiting" size={14} />
        <b>{standing(thread)}</b>
        <span className="kd-item-mono">
          {agoSince(comment.created, now)}
          {comment.edited && ", edited"}
        </span>
      </p>
      <RichText text={comment.text} />
      {onNotNow && (
        <Button variant="secondary" kbd={chips("devops.notNow")} onClick={onNotNow}>
          Not now
        </Button>
      )}
    </li>
  );
}

/** Keeps a discussion at its end, which is what matters in a long one, until you scroll up or `toStart`. */
function useEnd(said: RefObject<HTMLUListElement | null>, comments: readonly ItemComment[]) {
  const atEnd = useRef(true);
  // How far it could scroll when it was last measured.
  const most = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a comment that arrives is one more to observe.
  useLayoutEffect(() => {
    const { current } = said;
    if (!current) return;
    const toEnd = () => {
      most.current = current.scrollHeight - current.clientHeight;
      if (atEnd.current) current.scrollTop = most.current;
    };
    toEnd();
    // A picture makes its comment taller once it has loaded.
    const sizes = new ResizeObserver(toEnd);
    const observe = () => {
      for (const el of [current, ...current.children]) sizes.observe(el);
    };
    observe();
    // The earlier comments unfold, and what Claude says of them comes and goes.
    const rows = new MutationObserver(() => {
      observe();
      toEnd();
    });
    rows.observe(current, { childList: true });
    return () => {
      sizes.disconnect();
      rows.disconnect();
    };
  }, [said, comments]);
  const toStart = () => {
    atEnd.current = false;
    if (said.current) said.current.scrollTop = 0;
  };
  const onScroll = () => {
    const { current } = said;
    // The browser scrolls too, to keep its place as the text wraps anew; the observer follows that.
    if (current && current.scrollHeight - current.clientHeight === most.current)
      atEnd.current = most.current - current.scrollTop < 2;
  };
  return { toStart, onScroll };
}

const holdsLink = (comments: readonly ItemComment[], href: string) => comments.some((c) => linksTo(c.text, href));

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Picked(props: {
  thread: Discussion;
  now: number;
  onOpen: () => void;
  onSetAside: () => void;
  /** Gives the picked row the focus back. */
  onRest: () => void;
  said: RefObject<HTMLUListElement | null>;
  /** The tab, whose keys the field answers to. */
  root: RefObject<HTMLElement | null>;
  items: ItemsBridge;
  /** When the discussions were read, so the item is as new. */
  readAt: string;
  drafting: Drafting;
  onSettings: () => void;
  /** A read no longer has it. */
  gone: boolean;
}) {
  const { thread, now, onSetAside, onRest, said, items, gone } = props;
  const chips = useKeys();
  const { toStart, onScroll } = useEnd(said, thread.comments);
  // Its people, whom a reply can name, and whether you may write to it.
  const read = useItem(thread, items, SETTLE_MS, props.readAt);
  const { item, again } = read;
  const waits = waitsForYou(thread);
  const drafted = isDrafted(props.drafting.draft);
  const { comments } = thread;
  const folded = foldedCount(comments, waits ? thread.comment.id : null);
  const back = useWrittenBack();
  // The earlier comments are open when they hold the link you came back to, as the link takes the focus.
  const [open, setOpen] = useState(() => back !== null && holdsLink(comments.slice(0, folded), back));
  const [first, ...rest] = comments.slice(0, folded);
  const onOpen = () => {
    flushSync(() => setOpen(!open));
    // What you asked for starts at the top.
    if (!open) toStart();
  };
  const onMouseDown = useRestFocus(onRest);
  return (
    <section className="kd-thread" aria-label={thread.title} onMouseDown={onMouseDown}>
      <header className="kd-thread-head">
        <div>
          <TypeIcon type={thread.type} />
          <span className="kd-list-number">
            #{thread.id} · {thread.type}
            {item && ` · ${item.state}`}
          </span>
          {thread.mention === "aside" && (
            <Button variant="quiet" kbd={chips("devops.notNow")} onClick={onSetAside}>
              Put back
            </Button>
          )}
          <Button variant="quiet" kbd="↵" onClick={props.onOpen}>
            Open
          </Button>
        </div>
        <h2>
          {thread.title}
          <HelpMark part="devops.reply" />
        </h2>
        {/* The comment that waits says who asks; any other discussion says here where it stands. */}
        {(props.gone || !waits) && (
          <p className="kd-item-note">{props.gone ? "No longer among your discussions" : sentence(standing(thread))}</p>
        )}
      </header>
      {item?.readOnly && <ReadOnly what={item.readOnly} onSettings={props.onSettings} />}
      <ReadFailed shown={read} now={now} keyed={false} />
      <ul
        ref={said}
        className="kd-thread-comments"
        aria-label="Discussion"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so it can take the focus.
        tabIndex={0}
        // No row is its own any more, and focus on another would pick that one.
        data-view-focus={gone || undefined}
        onScroll={onScroll}
      >
        {first && (
          <Earlier comments={[first, ...rest]} {...{ open, onOpen, now, items }} item={item} root={props.root} />
        )}
        {!open && first && (
          <Folded
            open={false}
            onUnfold={() => {
              toStart();
              setOpen(true);
            }}
          >
            {() => [first, ...rest].map((c) => <Comment key={c.id} comment={c} now={now} />)}
          </Folded>
        )}
        {(open ? comments : comments.slice(folded)).map((c) =>
          waits && c.id === thread.comment.id ? (
            <Waiting key={c.id} thread={thread} comment={c} now={now} onNotNow={drafted ? null : onSetAside} />
          ) : (
            <Comment key={c.id} comment={c} now={now} />
          ),
        )}
        {/* Always the last row, so what you write stays as the discussion moves to another group. */}
        <li key="reply">
          <Reply
            {...props.drafting}
            item={item}
            organization={thread.organization}
            id={thread.id}
            root={props.root}
            items={items}
            draftKey
            {...(waits && drafted && { notNow: onSetAside })}
            comments={thread.comments}
            {...(thread.comments.at(-1)?.author.you && { placeholder: "Write more" })}
            postShown
            onChanged={again}
            onLeave={onRest}
          />
        </li>
      </ul>
    </section>
  );
}

const PAGES: Record<string, number> = { PageDown: 0.8, PageUp: -0.8 };

/** The next that waits, Not now, PgUp and PgDn. `at` is the picked row's place among the `waiting` rows that wait for you, -1 for another. */
function useThreadKeys(
  root: RefObject<HTMLElement | null>,
  said: RefObject<HTMLElement | null>,
  at: number,
  waiting: number,
  onSetAside: (() => void) | null,
) {
  // On the window: the focus can be in the discussion, which scrolls.
  useEffect(() => {
    const acts = {
      // The ones that wait for you are the first rows.
      "devops.nextDiscussion": () => {
        if (waiting > 0) root.current?.querySelectorAll<HTMLElement>(".kd-thread-title")[(at + 1) % waiting]?.focus();
      },
      "devops.notNow": onSetAside,
    };
    const onKey = (e: KeyboardEvent) => {
      const page = isOurs(e, root.current) && PAGES[e.key];
      const act = page
        ? () => said.current?.scrollBy({ top: page * said.current.clientHeight })
        : pressedIn(e, root.current) && actOf(e, acts);
      if (!act) return;
      e.preventDefault();
      // The next one takes the place of the one set aside, so its key held down would set them all aside.
      if (e.repeat && act === onSetAside) return;
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, said, at, waiting, onSetAside]);
}

function Group({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section>
      <h3 className="kd-item-caps">
        {icon}
        {title}, {children.length}
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

/** The discussion beside the list. `gone`: a read no longer has it, but you are writing to it. */
function useShown(
  threads: readonly Discussion[],
  rows: readonly Discussion[],
  picked: string | null,
  onPick: (key: string) => void,
  draftingTo: (key: string) => Drafting,
): { shown: Discussion | undefined; gone: boolean } {
  const isPicked = (d: Discussion) => threadKey(d) === picked;
  const here = rows.find(isPicked) ?? rows[0];
  const [last, setLast] = useState(here);
  const draft = last && draftingTo(threadKey(last)).draft;
  // It stays, or your next keys would act on another, and Claude's draft would come where you don't see it.
  const writing = Boolean(draft?.text) || draft?.claude?.state === "writing";
  const kept = last && isPicked(last) && !threads.some(isPicked) && writing ? last : null;
  if (!kept && here !== last) setLast(here);
  const key = here && !kept && threadKey(here);
  // Picked from the start, so a later read that puts another first doesn't change the one you may be writing to.
  useEffect(() => {
    if (key) onPick(key);
  }, [key, onPick]);
  // Nothing about a kept one waits any more.
  return { shown: kept ? { ...kept, waits: "nobody", mention: null } : here, gone: kept !== null };
}

/** The list's share of the view, in percent. */
const LIST = { usual: 50, min: 30, max: 65 };

/** Whether a row says where it is. With one place shown, naming it on every row is noise. */
const isNamed = (threads: readonly Discussion[], place: Place | null) =>
  place === null && new Set(threads.map((d) => placeOfItem(d).id)).size > 1;

export function Threads(
  props: Picks & {
    threads: readonly Discussion[];
    /** The place whose discussions alone show, null for all of them. */
    place: Place | null;
    readAt: string;
    now: number;
    items: ItemsBridge;
    /** Says what a row's menu couldn't do. */
    onError: (message: string) => void;
    /** Your draft to an item, by `threadKey`. */
    draftingTo: (key: string) => Drafting;
    onSettings: () => void;
    /** The address of the link you came back to, which gets the focus. */
    linked: number | string | null;
  },
) {
  const { threads, place, now, items, picked, linked, onPick, onOpen, onSetAside } = props;
  const groups = groupThreads(inPlace(threads, place));
  const named = isNamed(threads, place);
  const { you, others, quiet } = groups;
  const { lead, rest } = threadLead(groups, now);
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  // The picked one opens the group as it goes quiet, also after you folded it, so it stays beside the list.
  const pickedQuiet = quiet.some((d) => threadKey(d) === picked);
  const [wasQuiet, setWasQuiet] = useState(false);
  if (pickedQuiet !== wasQuiet) {
    setWasQuiet(pickedQuiet);
    if (pickedQuiet) setUnfolded(true);
  }
  const open = unfolded ?? you.length + others.length === 0;
  const rows = [...you, ...others, ...(open ? quiet : [])];
  const { shown, gone } = useShown(threads, rows, picked, onPick, props.draftingTo);
  const list = usePanelSize("devops-threads", LIST);
  const root = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLUListElement>(null);
  const organization = shown?.organization ?? "";
  const readPicture = useCallback((src: string) => items.picture(organization, src), [items, organization]);
  const at = shown ? you.indexOf(shown) : -1;
  const setAside = () => {
    if (!shown) return;
    // The next that waits takes its place; the last one stays picked, among the quiet ones.
    const next = you[at + 1] ?? you[at - 1];
    if (at >= 0 && next) onPick(threadKey(next));
    onSetAside(shown, at >= 0);
  };
  useThreadKeys(root, said, at, you.length, at >= 0 || shown?.mention === "aside" ? setAside : null);
  const onLink = typeof linked === "string" && shown !== undefined && holdsLink(shown.comments, linked);
  const rowMenu = useRowMenu(props.onError);
  const chips = useKeys();
  const menuOf = (d: Discussion) => {
    const waits = waitsForYou(d);
    const aside = {
      label: waits ? "Not now" : "Put back",
      keys: chips("devops.notNow"),
      // Another than the picked one leaves the pick where it is.
      onSelect: () => (d === shown ? setAside() : onSetAside(d, waits)),
    };
    return rowMenu({
      item: d,
      at: d.type,
      onOpen: () => onOpen(itemOf(d)),
      own: waits || d.mention === "aside" ? [aside] : [],
      startKeyed: false,
    });
  };
  const rowOf = (d: Discussion) => (
    <Row
      key={threadKey(d)}
      thread={d}
      named={named}
      now={now}
      picked={d === shown}
      focused={d === shown && !onLink}
      rests={d === (gone ? rows[0] : shown)}
      onPick={() => onPick(threadKey(d))}
      onOpen={() => onOpen(itemOf(d))}
      menu={menuOf(d)}
    />
  );
  if (place && rows.length === 0 && !gone)
    return <Nowhere line={`No discussion in ${place.name} mentions you, and none is on your items there.`} />;
  return (
    <div ref={root} className="kd-threads-view" style={{ "--threads-list": `${list.value}%` } as CSSProperties}>
      <div className="kd-threads-list" data-nav-list=".kd-thread-title, .kd-threads-quiet">
        <div className="kd-work-sum">
          <h2>
            {lead}
            <HelpMark part="devops.threads" />
          </h2>
          {rest && <p>{rest}</p>}
        </div>
        <Group title="Waits for you" icon={<StatusRing state="waiting" size={14} />}>
          {you.map(rowOf)}
        </Group>
        <Group title="You wait for others">{others.map(rowOf)}</Group>
        {quiet.length > 0 && (
          <section>
            <button type="button" className="kd-threads-quiet" aria-expanded={open} onClick={() => setUnfolded(!open)}>
              <ChevronRight aria-hidden="true" />
              <b>{quiet.length} quiet</b>
              <span className="kd-item-note">Nobody waits for anybody</span>
            </button>
            <Folded open={open} onUnfold={() => setUnfolded(true)}>
              {() => <ul>{quiet.map(rowOf)}</ul>}
            </Folded>
          </section>
        )}
      </div>
      <Divider {...list} className="kd-threads-divider" what="threads list" dir="row" step={5} unit={shareOfParent} />
      {shown && (
        <ReadPicture value={readPicture}>
          <WrittenOn on={{ item: shown, onItem: onOpen }} back={linked}>
            <Picked
              key={threadKey(shown)}
              thread={shown}
              now={now}
              onOpen={() => onOpen(itemOf(shown))}
              // The list's tab stop, which is the first row once the discussion's own is gone.
              onRest={() =>
                root.current
                  ?.querySelector<HTMLElement>('.kd-thread-title[tabindex="0"]')
                  ?.focus({ preventScroll: true })
              }
              onSetAside={setAside}
              {...{ said, root, items }}
              readAt={props.readAt}
              drafting={props.draftingTo(threadKey(shown))}
              onSettings={props.onSettings}
              gone={gone}
            />
          </WrittenOn>
        </ReadPicture>
      )}
    </div>
  );
}
