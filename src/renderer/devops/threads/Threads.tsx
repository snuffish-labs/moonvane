// DevOps's Threads tab (board threads, plan DO8): the discussions that concern you by who they wait for, beside the
// picked one. Nothing here writes to Azure DevOps.

import type { Discussion, ItemComment } from "@moonvane/azure-devops/protocol";
import { ChevronRight } from "lucide-react";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { ReadPicture, RichText } from "../item/RichText.js";
import { isOurs, type OpenItem, Person } from "../item/WorkItemPage.js";
import { threadKey } from "../place.js";
import { ageSince, agoSince } from "../when.js";
import { dayOf, groupThreads, itemOf, standing, waitsForYou } from "./words.js";
import "./threads.css";

/** The row last moved to, by `threadKey`, which is kept while its item is open. */
type Picks = {
  picked: string | null;
  onPick: (key: string) => void;
  onOpen: (item: OpenItem) => void;
  /** Not now to the mention that waits, or that taken back. */
  onSetAside: (thread: Discussion, aside: boolean) => void;
};

function Row(props: { thread: Discussion; now: number; picked: boolean; onPick: () => void; onOpen: () => void }) {
  const { thread, now, picked, onPick, onOpen } = props;
  const { comment, comments } = thread;
  return (
    <li className="kd-thread-row" data-picked={picked || undefined}>
      <Person person={thread.with} />
      <div>
        <div className="kd-thread-top">
          <button
            type="button"
            className="kd-thread-title"
            tabIndex={picked ? 0 : -1}
            aria-current={picked || undefined}
            data-view-focus={picked || undefined}
            onFocus={onPick}
            // A click shows the discussion beside the list; ↵, which clicks without a pointer, opens its item.
            onClick={(e) => (e.detail === 0 ? onOpen() : onPick())}
          >
            {thread.title}
          </button>
          <span className="kd-item-mono">{ageSince(comment.created, now)}</span>
        </div>
        <p className="kd-item-note">
          {comment.author.you && "You: "}
          {comment.text}
        </p>
        <p className="kd-item-mono">
          #{thread.id}, {comments.length === 1 ? "1 message" : `${comments.length} messages`}
        </p>
      </div>
    </li>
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
function Waiting(props: { thread: Discussion; comment: ItemComment; now: number; onNotNow: () => void }) {
  const { thread, comment, now, onNotNow } = props;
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
      <Button variant="secondary" kbd="X" onClick={onNotNow}>
        Not now
      </Button>
    </li>
  );
}

/** Keeps a discussion at its end, which is what matters in a long one, until you scroll up. Gives its scroll handler. */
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
    for (const el of [current, ...current.children]) sizes.observe(el);
    return () => sizes.disconnect();
  }, [said, comments]);
  return () => {
    const { current } = said;
    // The browser scrolls too, to keep its place as the text wraps anew; the observer follows that.
    if (current && current.scrollHeight - current.clientHeight === most.current)
      atEnd.current = most.current - current.scrollTop < 2;
  };
}

function Picked(props: {
  thread: Discussion;
  now: number;
  onOpen: () => void;
  onSetAside: () => void;
  /** Gives the picked row the focus back. */
  onRest: () => void;
  said: RefObject<HTMLUListElement | null>;
}) {
  const { thread, now, onOpen, onSetAside, onRest, said } = props;
  const atEnd = useEnd(said, thread.comments);
  return (
    // Once the press is over, wherever it ends: focus that moves as it starts would undo the marking of text.
    <section
      className="kd-thread"
      aria-label={thread.title}
      onMouseDown={() => window.addEventListener("mouseup", onRest, { once: true })}
    >
      <header className="kd-thread-head">
        <div>
          <h2>{thread.title}</h2>
          <p className="kd-item-note">
            #{thread.id}, {standing(thread)}
          </p>
        </div>
        {thread.mention === "aside" && (
          <Button variant="quiet" kbd="X" onClick={onSetAside}>
            Put back
          </Button>
        )}
        <Button variant="secondary" kbd="↵" onClick={onOpen}>
          Open the item
        </Button>
      </header>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so it can take the focus. */}
      <ul ref={said} className="kd-thread-comments" aria-label="Discussion" tabIndex={0} onScroll={atEnd}>
        {thread.comments.map((c) =>
          waitsForYou(thread) && c.id === thread.comment.id ? (
            <Waiting key={c.id} thread={thread} comment={c} now={now} onNotNow={onSetAside} />
          ) : (
            <Comment key={c.id} comment={c} now={now} />
          ),
        )}
      </ul>
    </section>
  );
}

const PAGES: Record<string, number> = { PageDown: 0.8, PageUp: -0.8 };

/** N, X, PgUp and PgDn. `at` is the picked row's place among the `waiting` rows that wait for you, -1 for another. */
function useKeys(
  root: RefObject<HTMLElement | null>,
  said: RefObject<HTMLElement | null>,
  at: number,
  waiting: number,
  onSetAside: (() => void) | null,
) {
  // On the window: the focus can be in the discussion, which scrolls.
  useEffect(() => {
    const keys: Record<string, (() => void) | null> = {
      // The ones that wait for you are the first rows.
      n: () => {
        if (waiting > 0) root.current?.querySelectorAll<HTMLElement>(".kd-thread-title")[(at + 1) % waiting]?.focus();
      },
      x: onSetAside,
    };
    const onKey = (e: KeyboardEvent) => {
      const page = PAGES[e.key];
      const act = page ? () => said.current?.scrollBy({ top: page * said.current.clientHeight }) : keys[e.key];
      if (!act || !isOurs(e, root.current)) return;
      e.preventDefault();
      // The next one takes the place of the one set aside, so X held down would set them all aside.
      if (e.repeat && e.key === "x") return;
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

export function Threads(props: Picks & { threads: readonly Discussion[]; now: number; items: ItemsBridge }) {
  const { threads, now, items, picked, onPick, onOpen, onSetAside } = props;
  const { you, others, quiet } = groupThreads(threads);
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
  const shown = rows.find((d) => threadKey(d) === picked) ?? rows[0];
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
  useKeys(root, said, at, you.length, at >= 0 || shown?.mention === "aside" ? setAside : null);
  // A read can move the focused row to another group, which draws it anew: the picked row takes the focus back.
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    if (!focused.current || focused.current.isConnected || document.activeElement !== document.body) return;
    focused.current = null;
    root.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  });
  const rowOf = (d: Discussion) => (
    <Row
      key={threadKey(d)}
      thread={d}
      now={now}
      picked={d === shown}
      onPick={() => {
        focused.current = document.activeElement;
        onPick(threadKey(d));
      }}
      onOpen={() => onOpen(itemOf(d))}
    />
  );
  return (
    <div ref={root} className="kd-threads-view">
      <div className="kd-threads-list" data-nav-list=".kd-thread-title, .kd-threads-quiet">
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
            {open && <ul>{quiet.map(rowOf)}</ul>}
          </section>
        )}
      </div>
      {shown && (
        <ReadPicture value={readPicture}>
          <Picked
            key={threadKey(shown)}
            thread={shown}
            now={now}
            onOpen={() => onOpen(itemOf(shown))}
            onRest={() => root.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true })}
            onSetAside={setAside}
            said={said}
          />
        </ReadPicture>
      )}
    </div>
  );
}
