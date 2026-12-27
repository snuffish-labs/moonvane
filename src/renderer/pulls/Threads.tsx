import type { PostSettle, PullIteration, PullThread, PushRange, PushRead } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Button } from "../../ui/components/Button.js";
import { Code, DiffLine, numbersTo } from "../../ui/components/Diff.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu, type MenuAction, type MenuTop } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { actOf, useKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { commentPreview } from "../chat/markdown-profiles.js";
import { ageOf } from "../clock.js";
import { useColours } from "../code/highlight.js";
import { errorText } from "../error-text.js";
import { linesOf } from "../review/comments.js";
import { LIST, useSidePanel } from "../review/panels.js";
import { nextTab } from "../tabs.js";
import { type PullDraft, type PullSettle, readSettles, signed, writeSettles } from "./drafts.js";
import { type PushReading, startRange, usePushRead } from "./Iterations.js";
import { useLeftList, useStays } from "./left.js";
import { isOpen, isSettled, stateOf } from "./open-threads.js";
import { endKey } from "./tab-keys.js";

/**
 * Returns an opener for files inside the configured local checkout of `repoKey` ("organization/repository id"),
 * subscribing to `bridge().pulls.onRepoCheckouts` so Settings changes take effect live. Returns undefined when
 * no checkout is configured for this repository.
 */
export function useRepoOpener(
  repoKey: string,
  override?: (path: string, line: number | null) => Promise<void>,
): ((path: string, line: number | null) => Promise<void>) | undefined {
  const [hasCheckout, setHasCheckout] = useState(false);
  useEffect(() => {
    if (override) return;
    const pulls = typeof window !== "undefined" ? bridge()?.pulls : undefined;
    if (typeof pulls?.onRepoCheckouts !== "function") {
      setHasCheckout(false);
      return;
    }
    return pulls.onRepoCheckouts(
      (checkouts) => setHasCheckout(Object.hasOwn(checkouts, repoKey)),
      () => setHasCheckout(false),
    );
  }, [repoKey, override]);
  return useMemo(() => {
    if (override) return override;
    if (!hasCheckout) return undefined;
    const pulls = typeof window !== "undefined" ? bridge()?.pulls : undefined;
    if (typeof pulls?.openFile !== "function") return undefined;
    return (path: string, line: number | null) => pulls.openFile(repoKey, path, line);
  }, [override, hasCheckout, repoKey]);
}

/** Wraps an async repo file opener into a sync click handler that reports rejections via `onError`. */
export function openWithError(
  openFile: ((path: string, line: number | null) => Promise<void>) | undefined,
  onError: (message: string | null) => void,
): ((path: string, line: number | null) => void) | undefined {
  if (!openFile) return undefined;
  return (path, line) => {
    onError(null);
    openFile(path, line).catch((err: unknown) => onError(`Couldn't open ${path} in Antigravity: ${errorText(err)}`));
  };
}

function OpenRowButton({
  path,
  line,
  onOpen,
}: {
  path: string | null;
  line: number | null;
  onOpen: ((path: string, line: number | null) => void) | undefined;
}) {
  if (!onOpen || !path) return null;
  const place = placeOf(path, line);
  return (
    <Button
      variant="quiet"
      aria-label={`Open in Antigravity: ${place}`}
      title={`Open ${place} in Antigravity`}
      onClick={() => onOpen(path, line)}
    >
      <span aria-hidden="true">↗</span>
    </Button>
  );
}

function OpenHeaderActions({
  thread,
  onOpen,
  onShow,
}: {
  thread: PullThread;
  onOpen: ((path: string, line: number | null) => void) | undefined;
  onShow: (path: string, thread?: number) => void;
}) {
  const { path } = thread;
  if (!path) return null;
  return (
    <span className="kd-threads-open-actions">
      {onOpen && (
        <Button variant="quiet" aria-label={`Open in Antigravity: ${path}`} onClick={() => onOpen(path, thread.line)}>
          Open in Antigravity <span aria-hidden="true">↗</span>
        </Button>
      )}
      <Button variant="secondary" kbd="↵" onClick={() => onShow(path, thread.id)}>
        Show in Files
      </Button>
    </span>
  );
}

/**
 * Whether a thread's file changed in a push after the one it was written on (plan M3 PC1): what it says about may be
 * different code now.
 */
export const changedSince = (t: PullThread, pushes: PullIteration[]) =>
  t.iteration !== null &&
  t.path !== null &&
  pushes.some((p) => p.id > (t.iteration ?? 0) && t.path !== null && p.paths.includes(t.path));

/** The "changed since" tag, on a thread whose file changed after it was written. */
export const ChangedSince = () => (
  <span className="kd-pulls-tag" data-group="updated">
    changed since
  </span>
);

/** "Not answered yet." and the rest of Claude's note on a thread, as the board starts it. */
const ANSWERED = { yes: "Answered.", partly: "Partly answered.", no: "Not answered yet." } as const;

/** Claude's note on a thread from its read of the latest push, once the read is in. */
const noteOn = (reading: PushReading, thread: PullThread) =>
  reading.state === "read" ? reading.read.threads.find((n) => n.thread === thread.id) : undefined;

/**
 * Claude's note on the open thread from its read of the latest push (board PRD-Threads): whether the push answers it,
 * and Turn into a reply, which makes its suggested reply your draft.
 */
function ThreadNoteView(props: {
  reading: PushReading;
  thread: PullThread;
  pushes: PullIteration[];
  onReplyWith: (t: PullThread, text: string) => void;
}) {
  const { reading, thread, pushes, onReplyWith } = props;
  const note = noteOn(reading, thread);
  if (!note) return null;
  return (
    <section className="kd-push-note" aria-label="Claude's note on this thread">
      <p className="kd-push-note-head">
        <Spark size={12} />
        <b>Claude</b>
        {/* On a thread written on the latest push, there is no push it could have read. */}
        {thread.iteration !== pushes.at(-1)?.id && (
          <span className="kd-threads-meta">read the latest push against this thread</span>
        )}
      </p>
      <p className="kd-push-note-text">
        <b>{ANSWERED[note.answered]}</b> {note.note}
      </p>
      {note.reply && (
        <span>
          <Button variant="primary" onClick={() => onReplyWith(thread, note.reply)}>
            Turn into a reply
          </Button>
        </span>
      )}
    </section>
  );
}

/** A thread state waiting for Post, as its row's tag says it. */
const SETTLE_WORDS: Record<PostSettle["status"], string> = { fixed: "resolving", wontFix: "won't fix" };

/** Resolve and Won't fix, which GitHub doesn't have, on an open thread, or what Post will do with it and Undo. */
function Settle(props: {
  status: PostSettle["status"] | undefined;
  onSettle: (s: PostSettle["status"] | null) => void;
  host: string;
}) {
  const { status, onSettle, host } = props;
  const chips = useKeys();
  if (status)
    return (
      <p className="kd-threads-settle">
        {status === "fixed" ? "Resolved when you post." : "Marked won't fix when you post."}
        <Button variant="quiet" onClick={() => onSettle(null)}>
          Undo
        </Button>
      </p>
    );
  return (
    <p className="kd-threads-settle">
      <Button variant="quiet" kbd={chips("pull.discard")} onClick={() => onSettle("fixed")}>
        Resolve
      </Button>
      {host !== "GitHub" && (
        <Button variant="quiet" onClick={() => onSettle("wontFix")}>
          Won't fix
        </Button>
      )}
      <span className="kd-threads-meta">syncs to {host === "GitHub" ? host : "DevOps"} when you post</span>
    </p>
  );
}

/** The list's filter tabs, in the order they show, which [ and ] step through. */
const FILTERS = ["open", "resolved", "all"] as const;
export type Filter = (typeof FILTERS)[number];

/** Where a thread is: its file and line, its file, or the whole pull request. */
export const placeOf = (path: string | null, line: number | string | null) =>
  path === null ? "The pull request" : line ? `${path.slice(path.lastIndexOf("/") + 1)}:${line}` : path;

/** The title line of a thread's menu: its file and line, or the label the view shows for the whole pull request. */
const menuTop = (t: PullThread): MenuTop => ({
  kind: "title",
  title: t.path ?? "The pull request",
  ...(t.line ? { at: `line ${t.line}` } : {}),
});

/** The lines of the diff around the one a thread is on, as the pull request has them now; none when it `isLost`. */
function linesAround(files: FileDiff[], t: PullThread, isLost: (t: PullThread) => boolean) {
  const file = files.find((f) => f.path === t.path);
  if (!file || t.line === null || isLost(t)) return [];
  const line = t.line;
  return file.hunks
    .flatMap((h) => h.lines)
    .filter((l) => {
      const at = t.removed ? l.old : l.new;
      return at !== undefined && Math.abs(at - line) <= 2;
    });
}

/** What keeps a key for itself: a field does each, and a link or a button ↵. */
const ownKeys = (key: string) => (key === "Enter" ? "input, textarea, a, button" : "input, textarea");

/**
 * The Threads tab of a pull request's review (board PRD-Threads, plan M3 TT1): every thread in one list, open and
 * resolved, and your drafts not yet posted, beside the picked thread with its lines and its comments. J and K move,
 * ↵ shows the thread in Files, R replies.
 */
export function ThreadsTab(props: {
  threads: PullThread[];
  /** The thread a link led to, which it picks whatever its filter; it then says so (`onLed`). */
  ledTo?: number | null;
  onLed?: () => void;
  /** Your drafts of new threads; replies show in their thread. */
  drafts: PullDraft[];
  files: FileDiff[];
  /** Whether `files` has other lines under this thread's number: it is on a line removed between two pushes. */
  isLost: (t: PullThread) => boolean;
  /** The pull request's pushes, for "changed since"; none while they are read. */
  pushes: PullIteration[];
  /** Claude's read of a push (PC3): for each open thread, whether the latest push answers it. */
  pushRead: (range: PushRange) => Promise<PushRead>;
  /** Adds a draft reply in a thread: Claude's suggested one, as Turn into a reply puts it. */
  onReplyWith: (t: PullThread, text: string) => void;
  now: number;
  /** Where the pull request is: "GitHub" or "Azure DevOps". */
  host: string;
  /** Your id, for Mine. */
  me: string;
  /** The thread as the review draws it: its comments, your draft replies and the reply box. */
  thread: (t: PullThread) => ReactNode;
  onReply: (t: PullThread) => void;
  /** The threads you resolved or marked won't fix, sent with Post. */
  settles: PostSettle[];
  /** Resolves or marks won't fix on Post, or takes that back (null). */
  onSettle: (t: PullThread, status: PostSettle["status"] | null) => void;
  /**
   * Show in Files: the file, and the thread to bring forward where the threads sit in a sheet (below 960px). Throws why
   * Files doesn't show the file.
   */
  onShow: (path: string, thread?: number) => void;
  /** Opens a file inside the repository's configured local checkout in Antigravity; undefined when unconfigured. */
  onOpenFile?: ((path: string, line: number | null) => Promise<void>) | undefined;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
}) {
  const {
    threads,
    ledTo = null,
    onLed,
    drafts,
    files,
    pushes,
    now,
    host,
    me,
    thread,
    onReply,
    settles,
    onSettle,
    onShow,
    onOpenFile,
    wrap = false,
  } = props;
  // Against the push you reviewed, or the whole pull request, as the Iterations tab opens.
  const reading = usePushRead(props.pushRead, startRange(pushes));
  const pending = (t: PullThread) => settles.find((s) => s.thread === t.id)?.status;
  const left = useLeftList();
  const [filter, setFilter] = useState(left.filter);
  const [mine, setMine] = useState(left.mine);
  const [picked, setPicked] = useState(left.thread);
  const [openError, setOpenError] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const pendingG = useRef(false);
  const chips = useKeys();
  const list = useSidePanel(root, LIST);
  useEffect(() => root.current?.focus(), []);
  // Before it is painted, so no other thread shows first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `onLed` is new on every draw.
  useLayoutEffect(() => {
    if (ledTo === null) return;
    setFilter("all");
    setMine(false);
    setPicked(ledTo);
    onLed?.();
  }, [ledTo]);

  const openInEditor = openWithError(onOpenFile, setOpenError);
  const show = (path: string, thread?: number) => {
    setOpenError(null);
    try {
      onShow(path, thread);
    } catch (err) {
      setOpenError(`Couldn't open ${path} in Files: ${errorText(err)}.`);
    }
  };

  const yours = (t: PullThread) => t.comments.some((c) => c.authorId === me);
  const isIn = (t: PullThread, f: Filter) => f === "all" || (f === "open" ? isOpen(t) : isSettled(t));
  const fits = (t: PullThread) => isIn(t, filter) && (!mine || yours(t));
  const shown = threads.filter(fits);
  const open = shown.filter(isOpen);
  const settled = shown.filter(isSettled);
  const comments = shown.filter((t) => t.status === "comment");
  const order = [...open, ...settled, ...comments];
  const current = order.find((t) => t.id === picked) ?? order[0];
  useStays({ thread: current?.id, filter, mine });
  const newThreads = drafts.filter((d) => d.thread === undefined);

  const move = (step: number) => {
    if (order.length === 0) return;
    const i = current ? order.indexOf(current) : -1;
    const next = wrap ? (i + step + order.length) % order.length : Math.min(order.length - 1, Math.max(0, i + step));
    setPicked(order[next]?.id ?? null);
  };
  // What each key does to the picked thread.
  const keys: Record<string, () => void> = {
    j: () => move(1),
    k: () => move(-1),
    arrowdown: () => move(1),
    arrowup: () => move(-1),
    home: () => setPicked(order[0]?.id ?? null),
    end: () => setPicked(order.at(-1)?.id ?? null),
    enter: () => current?.path && show(current.path, current.id),
  };
  const acts: Partial<Record<ShortcutId, () => void>> = {
    "pull.reply": () => current && onReply(current),
    "pull.discard": () => current && isOpen(current) && !pending(current) && onSettle(current, "fixed"),
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      endKey(
        e,
        pendingG,
        () => setPicked(order[0]?.id ?? null),
        () => setPicked(order.at(-1)?.id ?? null),
      )
    )
      return;
    const target = e.target as Element;
    // [ and ] step the filter tabs, since ⇥ steps the review's tabs around them. ⌥ is let through: Swerty types [ and ]
    // with it.
    if ((e.key === "[" || e.key === "]") && !target.closest("input, textarea") && !e.metaKey && !e.ctrlKey) {
      setFilter(nextTab(FILTERS, filter, e.key === "["));
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const plain = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    const act = actOf(e.nativeEvent, acts) ?? (plain ? keys[e.key.toLowerCase()] : undefined);
    if (!act || target.closest(ownKeys(e.key))) return;
    act();
    e.preventDefault();
    e.stopPropagation();
  };

  // The right-click menu of board B3 for a row's thread. Its keys show on the picked thread only, since they act on it.
  const menu = (t: PullThread): MenuAction[][] => {
    const here = t === current;
    const key = (k: string) => (here ? { keys: k } : {});
    const reply = noteOn(reading, t)?.reply;
    // Turn into a reply and Reply put the draft in the thread the right pane shows, so they pick it first.
    const pick = (then: () => void) => () => {
      setPicked(t.id);
      then();
    };
    const path = t.path;
    return [
      [
        ...(reply ? [{ label: "Turn into a reply", onSelect: pick(() => props.onReplyWith(t, reply)) }] : []),
        ...(isOpen(t) && !pending(t)
          ? [
              { label: "Resolve", ...key(chips("pull.discard")), onSelect: () => onSettle(t, "fixed") },
              ...(host === "GitHub" ? [] : [{ label: "Won't fix", onSelect: () => onSettle(t, "wontFix") }]),
            ]
          : []),
      ],
      [
        ...(path ? [{ label: "Show in Files", ...key("↵"), onSelect: () => show(path, t.id) }] : []),
        ...(path && openInEditor ? [{ label: "Open in Antigravity", onSelect: () => openInEditor(path, t.line) }] : []),
        { label: "Reply", ...key(chips("pull.reply")), onSelect: pick(() => onReply(t)) },
      ],
    ].filter((group) => group.length > 0);
  };

  const row = (t: PullThread) => {
    const first = t.comments[0];
    const last = t.comments.at(-1);
    return (
      <li key={t.id}>
        <ContextMenu className="kd-threads-menu" top={menuTop(t)} groups={menu(t)}>
          <button
            type="button"
            className="kd-threads-row"
            aria-current={t === current || undefined}
            onClick={() => setPicked(t.id)}
          >
            <span className="kd-threads-row-head">
              <span className="kd-threads-place">{placeOf(t.path, t.line)}</span>
              {changedSince(t, pushes) && <ChangedSince />}
              <span className="kd-pulls-tag" data-status={t.status} data-draft={pending(t) ? "" : undefined}>
                {pending(t) ? SETTLE_WORDS[pending(t) ?? "fixed"] : stateOf(t)}
              </span>
            </span>
            {first && (
              <span className="kd-threads-said">
                <b>{first.author}</b> {commentPreview(first.text)}
              </span>
            )}
            <span className="kd-threads-meta">
              {t.comments.length === 1 ? "1 comment" : `${t.comments.length} comments`}
              {last?.published && ` · ${ageOf(Math.max(0, now - Date.parse(last.published)))}`}
            </span>
          </button>
          <OpenRowButton path={t.path} line={t.line} onOpen={openInEditor} />
        </ContextMenu>
      </li>
    );
  };

  const group = (title: string, list: PullThread[]) =>
    list.length > 0 && (
      <section className="kd-threads-group" aria-label={title}>
        <h3 className="kd-pulls-caps">
          {title}
          <span>{list.length}</span>
        </h3>
        <ul>{list.map(row)}</ul>
      </section>
    );

  const error = openError && (
    <p className="kd-review-error" role="alert">
      {openError}
    </p>
  );
  const count = (f: Filter) => threads.filter((t) => isIn(t, f)).length;
  const around = current ? linesAround(files, current, props.isLost) : [];
  // Coloured as Files colours them: from the hunks, as the whole file isn't read here.
  const colours = useColours(files.find((f) => f.path === current?.path) ?? null, null);
  return (
    <section
      ref={root}
      className="kd-threads"
      style={list.style}
      aria-label="Threads tab"
      tabIndex={-1}
      data-view-focus=""
      onKeyDown={onKeyDown}
    >
      <nav className="kd-threads-list" aria-label="Threads">
        <div className="kd-threads-filters">
          <fieldset className="kd-review-scopes">
            <legend className="kd-sr-only">Show</legend>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className="kd-review-scope"
                onClick={() => setFilter(f)}
              >
                {{ open: "Open", resolved: "Resolved", all: "All" }[f]} · {count(f)}
              </button>
            ))}
          </fieldset>
          <Kbd keys="[ ]" />
          <button type="button" aria-pressed={mine} className="kd-review-scope" onClick={() => setMine(!mine)}>
            Mine
          </button>
        </div>
        {group("Open", open)}
        {group("Resolved", settled)}
        {group("Comments", comments)}
        {newThreads.length > 0 && (
          <section className="kd-threads-group" aria-label="Your drafts">
            <h3 className="kd-pulls-caps">
              Your drafts<span>{newThreads.length}</span>
            </h3>
            <ul>
              {newThreads.map((d) => (
                <li key={`${d.path} ${linesOf(d)} ${d.text}`} className="kd-threads-menu">
                  <button type="button" className="kd-threads-row" onClick={() => show(d.path)}>
                    <span className="kd-threads-row-head">
                      <span className="kd-threads-place">{placeOf(d.path, linesOf(d))}</span>
                      <span className="kd-pulls-tag" data-draft="">
                        draft
                      </span>
                    </span>
                    <span className="kd-threads-said">
                      <b>You</b> {d.text}
                    </span>
                    <span className="kd-threads-meta">not posted</span>
                  </button>
                  <OpenRowButton path={d.path} line={d.line} onOpen={openInEditor} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown.length === 0 && newThreads.length === 0 && <EmptyState scene="calm" line="No threads here." />}
        {!current && error}
      </nav>
      {list.divider}
      {current && (
        <section className="kd-threads-open" aria-label={`Thread on ${placeOf(current.path, current.line)}`}>
          <header className="kd-threads-open-head">
            <span className="kd-threads-open-place">{current.path ?? "The pull request"}</span>
            {current.line !== null && <span className="kd-threads-meta">line {current.line}</span>}
            {changedSince(current, pushes) && <ChangedSince />}
            <OpenHeaderActions thread={current} onOpen={openInEditor} onShow={show} />
          </header>
          {error}
          {around.length > 0 && (
            <div
              className="kd-threads-lines"
              style={numbersTo(Math.max(...around.map((l) => Math.max(l.old ?? 0, l.new ?? 0))))}
            >
              <p className="kd-threads-meta">As it is now</p>
              {colours.error && (
                <p className="kd-review-error" role="alert">
                  {colours.error}
                </p>
              )}
              {around.map((l) => (
                <div
                  key={`${l.old} ${l.new}`}
                  data-here={(current.removed ? l.old : l.new) === current.line || undefined}
                >
                  <DiffLine kind={l.kind === "context" ? "ctx" : l.kind} oldNo={l.old} newNo={l.new}>
                    {colours.tokensOf(l).map((t, j) =>
                      t.role ? (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
                        <Code key={j} kind={t.role}>
                          {t.text}
                        </Code>
                      ) : (
                        t.text
                      ),
                    )}
                  </DiffLine>
                </div>
              ))}
            </div>
          )}
          {thread(current)}
          <ThreadNoteView reading={reading} thread={current} pushes={pushes} onReplyWith={props.onReplyWith} />
          {isOpen(current) && <Settle host={host} status={pending(current)} onSettle={(s) => onSettle(current, s)} />}
        </section>
      )}
    </section>
  );
}

/** The review's tabs (boards PRD-Threads and PRD-Iterations). */
export type ReviewTab = "overview" | "files" | "threads" | "iterations";

/** The review's tab, `first` as it opens, and the way from any of them to Ask Claude. */
export function useTabs(root: RefObject<HTMLElement | null>, first: ReviewTab) {
  const [tab, setTab] = useState(first);
  // ⌘L: Files, with the focus in Ask Claude's box at the walkthrough's foot once it is drawn.
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (tab !== "files" || !asking) return;
    root.current?.querySelector<HTMLInputElement>(".kd-ask-input")?.focus();
    setAsking(false);
  }, [root, tab, asking]);
  const ask = () => {
    setTab("files");
    setAsking(true);
  };
  return { tab, setTab, ask };
}

/** The thread states waiting for Post on one pull request, kept like your drafts; `onError` says when they can't be. */
export function useSettles(key: string, me: string, onError: (message: string) => void) {
  const [settles, setNow] = useState<PullSettle[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only for another pull request.
  useEffect(() => {
    try {
      setNow(readSettles(key));
    } catch (err) {
      onError(`Couldn't read your thread states: ${errorText(err)}`);
    }
  }, [key]);
  const set = (all: PullSettle[]) => {
    const next = signed(settles, all, me);
    try {
      writeSettles(key, next);
    } catch (err) {
      onError(`Couldn't keep your thread states: ${errorText(err)}`);
    }
    setNow(next);
  };
  const settle = (t: PullThread, status: PostSettle["status"] | null) =>
    set([...settles.filter((s) => s.thread !== t.id), ...(status ? [{ thread: t.id, status }] : [])]);
  return { settles, set, settle };
}
