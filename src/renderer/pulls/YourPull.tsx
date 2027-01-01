import type {
  ExplainedBuild,
  FailedStep,
  FixState,
  InboxPull,
  PostReply,
  PullIteration,
  PullThread,
  PushRange,
  Reviewer,
  ThreadSuggestion,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { ContextMenu, type MenuAction, type MenuTop } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { SplitButton } from "../../ui/components/SplitButton.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { CommentMarkdown, type OpenFileHandler } from "../chat/Markdown.js";
import { ageOf } from "../clock.js";
import { inCode, letGo } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { FIELDS, isMac, modKey, typing } from "../keys.js";
import { useWritingBox } from "../markdown/Box.js";
import { Avatar } from "../parts/Avatar.js";
import { Picture } from "../parts/Picture.js";
import { WithCode } from "../parts/WithCode.js";
import { useSplit } from "../review/code-look.js";
import { Diffs, useDiffs } from "../review/Diffs.js";
import { FileList } from "../review/FileList.js";
import { REVIEWERS, WithSidePanel } from "../review/panels.js";
import { LayoutPick, ShellBody, shellKeys, useShell } from "../review/shell.js";
import { inListOrder } from "../review/tree.js";
import { isChanged, isViewed } from "../review/viewed.js";
import { stepTabs } from "../tabs.js";
import type { LinkPlace } from "../window/came-from.js";
import type { Asked } from "./asked.js";
import { type Act, CardAction, type Fix, mainOf, onCard, useFixes } from "./CardAction.js";
import { hostOf, numberOf, onGitHub, openThere } from "./host.js";
import { asksPush, useReadPush, useSeen, useSeePush } from "./late-push.js";
import { useHoldsLinks, useLeft, useStays, YOUR_TABS, type YourTab } from "./left.js";
import { NoCard, noFile, useLedToFile } from "./linked-place.js";
import { pushedLate } from "./next.js";
import { asksYou, isOpen, isTalk } from "./open-threads.js";
import { ReviewersTurn, useReviewersTurn } from "./ReviewersTurn.js";
import { useLate } from "./refused.js";
import { openWithError, useRepoOpener } from "./Threads.js";
import { arrowTab, endKey, walk } from "./tab-keys.js";
import { useViewed } from "./viewed.js";
import { useChecks, YourChecks } from "./YourChecks.js";
import { pushHints, usePushes, YourPushes } from "./YourPushes.js";

/** ⇧⌘R (Ctrl⇧R off the Mac) sets the tag Waiting for Reviewer or takes it off, wherever the focus is in the view. */
/** A key typed in a text field, or held with a modifier: not one of the view's single keys. */
const chord = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || e.shiftKey;
type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;
type Loading = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; threads: PullThread[] };

const threadsIn = (loaded: Loading) => (loaded.state === "ready" ? loaded.threads : []);

/** Where a thread is: its file and line, its file, or the whole pull request. */
const placeOf = (t: PullThread) =>
  t.path === null ? "The pull request" : t.line ? `${t.path.slice(t.path.lastIndexOf("/") + 1)}:${t.line}` : t.path;

/** A reviewer's vote in words, and its tone. */
const VOTE: Record<Reviewer["vote"], { text: string; tone?: "success" | "waiting" | "error" }> = {
  10: { text: "approved", tone: "success" },
  5: { text: "approved with suggestions", tone: "success" },
  0: { text: "no vote yet" },
  [-5]: { text: "wait for author", tone: "waiting" },
  [-10]: { text: "rejected", tone: "error" },
};
/** The same of a review on GitHub, where one who only commented took no side. */
const REVIEW: Record<Reviewer["vote"], { text: string; tone?: "success" | "waiting" | "error" }> = {
  ...VOTE,
  0: { text: "no review yet" },
  [-5]: { text: "requested changes", tone: "waiting" },
};
const standOf = (pull: InboxPull, r: Reviewer) =>
  onGitHub(pull) ? (r.declined ? { text: "commented" } : REVIEW[r.vote]) : VOTE[r.vote];

/**
 * What the author view does beyond reading: each is sent only when you press for it, and none writes to the host
 * on its own (plan M6).
 */
/** Files not committed and commits not pushed, in a folder on this computer. */
export type LeftHere = { files: number; commits: number };

export type YoursActions = {
  /** Sends the thread to the pull request's session to fix (YP3), once it runs; resolves with the session's id. */
  fix: (pull: InboxPull, thread: PullThread, oneLine: boolean) => Promise<string>;
  /** The failed builds on your branches, as last read. */
  failedBuilds: readonly ExplainedBuild[];
  /** Why some on the pull request's host may be missing from those; null when they all came. */
  buildsTrouble: (pull: InboxPull) => string | null;
  /** Sends a failed build of the pull request to its session to fix, as `fix` does a thread. */
  fixBuild: (pull: InboxPull, build: ExplainedBuild, step: FailedStep) => Promise<string>;
  /** You opened the pull request (YP8): its comments so far are seen, and Needs you stops listing them. */
  seen: (pull: Ref) => Promise<void>;
  /** You opened its review, as a teammate's (issue 584): Claude's first read of it, with chapters, comes next. */
  read: (pull: Ref) => Promise<void>;
  /** A session's ring now (YP6), so a card can say its fix is done; null for one that is gone. */
  ringOf: (session: string) => RingState | null;
  /** Posts your reply in the thread (YP2), resolving it if asked; rejects with what went out. */
  reply: (pull: Ref, reply: PostReply) => Promise<void>;
  /** The fix branch's commits to push and how many it lacks (YP4); null before a fix starts. */
  fixState: (pull: Ref) => Promise<FixState | null>;
  /** Sends the fix branch up to `head`, the commit its state was read at. */
  push: (pull: Ref, head: string) => Promise<void>;
  bringIn: (pull: Ref) => Promise<void>;
  /** Claude's next step for each reviewer's open thread (YP5), read-only; rejects with why there is none. */
  suggest: (pull: Ref) => Promise<ThreadSuggestion[]>;
  /** Sets the tag Waiting for Reviewer, or takes it off; rejects with whether it went out. */
  setWaiting: (pull: Ref, on: boolean) => Promise<void>;
  /** Marks your draft ready for review, which asks its reviewers; rejects with whether it went out. */
  markReady: (pull: Ref) => Promise<void>;
  /** What the session on its branch hasn't committed or pushed; null without one, or when that isn't known. */
  leftHere: (pull: InboxPull) => Promise<LeftHere | null>;
  onOpenSession: (id: string) => void;
};

const ACT_OF: Record<ThreadSuggestion["step"], Act> = {
  fix: "fix",
  "one-line": "fixIt",
  answer: "reply",
  "push back": "pushBack",
};
/** Cards in the order of what they need from you (board F-Author): fixes, then answers, push-backs, one-liners. */
const NO_RANK = 4;
const ORDER: Record<ThreadSuggestion["step"], number> = { fix: 0, answer: 1, "push back": 2, "one-line": 3 };
/** Claude's suggestions for the pull request: coming, there (by thread), or why there are none. */
type Suggesting =
  { state: "reading" } | { state: "ready"; by: Map<number, ThreadSuggestion> } | { state: "none"; why: string };

const TAB_NAME: Record<YourTab, string> = {
  comments: "Comments",
  files: "Files",
  checks: "Checks",
  iterations: "Iterations",
};
const cardHints = (chips: Chips): readonly KeyHint[] => [
  [["J", "K"], "next, previous"],
  [["↵"], "act"],
  [[chips("ownPull.reply")], "reply"],
];
const checkHints = ({ picked, press }: ReturnType<typeof useChecks>): readonly KeyHint[] => [
  ...(picked ? [[["J", "K"], "next, previous"] satisfies KeyHint] : []),
  ...(press ? [[["↵"], "act"] satisfies KeyHint] : []),
];
/** The keys at the foot: a card's or, on Files, the ones every review has, only while there is one to act on. */
const footOf = (shown: YourTab, keys: Record<YourTab, readonly KeyHint[]>): readonly KeyHint[] => [
  ...keys[shown],
  [["⇥"], "switch tab"],
  [["Esc"], "pull requests"],
];
type CardKeys = Record<string, (() => void) | null>;
type CardList = ReturnType<typeof walk> & {
  /** What ↵ does with the picked card. */
  press: (() => void) | null;
  /** What N does, on Comments alone. */
  next?: () => void;
};
/** What the keys do on a tab of cards; on Files and Iterations, which have none, only Esc is the view's. */
const cardKeys = (list: CardList | null, onButton: boolean, onBack: () => void): CardKeys => ({
  Escape: onBack,
  ...(list && {
    n: list.next ?? null,
    j: () => list.move(1),
    k: () => list.move(-1),
    ArrowDown: () => list.move(1),
    ArrowUp: () => list.move(-1),
    Home: list.first,
    End: list.last,
    // ↵ on a focused button presses that button instead.
    Enter: onButton ? null : list.press,
  }),
});
const filesIn = ({ stats }: InboxPull) => ("files" in stats ? stats.files : null);

/** Starting the pull request's session. `wait`: what it waits for, as its button says; null when it can be pressed. */
type Starts = { onStart: () => void; wait: string | null };

/** ⌘↵, unless you write a reply, which it posts; answers whether the key was for this. */
function startsOn(e: KeyboardEvent, starts: Starts | undefined): boolean {
  if (!starts || typing(e.target) || e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return false;
  e.preventDefault();
  if (starts.wait === null) starts.onStart();
  return true;
}

function YourHead(props: { pull: InboxPull; layout: ReactNode; starts: Starts | undefined; onBack: () => void }) {
  const { pull, layout, starts, onBack } = props;
  return (
    <header className="kd-review-bar kd-pull-head">
      <Button variant="quiet" kbd="Esc" onClick={onBack}>
        Pull requests
      </Button>
      <span className="kd-pull-id">{numberOf(pull)}</span>
      <h2 className="kd-pull-title">{pull.title}</h2>
      <span className="kd-pull-author">
        <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        You · {pull.target} ← {pull.source}
      </span>
      {layout}
      <span className="kd-yours-end">
        {starts && (
          <Button
            variant="secondary"
            kbd={modKey(isMac(), "↵")}
            disabled={starts.wait !== null}
            onClick={starts.onStart}
          >
            {starts.wait ?? "Start with Claude"}
          </Button>
        )}
        <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
          {openThere(pull)} ↗
        </a>
      </span>
    </header>
  );
}

function YourTabBar(props: {
  shown: YourTab;
  /** How many each holds; null before that is read. */
  counts: Record<YourTab, number | null>;
  tabs: RefObject<HTMLDivElement | null>;
  onTab: (tab: YourTab) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const { shown, counts, tabs, onTab, onKeyDown } = props;
  return (
    <div className="kd-pull-tabs-bar">
      <div ref={tabs} className="kd-tab-strip kd-pull-tabs" role="tablist" aria-label="Your PR" onKeyDown={onKeyDown}>
        {YOUR_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            className="kd-tab"
            role="tab"
            aria-selected={shown === tab}
            tabIndex={shown === tab ? 0 : -1}
            onClick={() => onTab(tab)}
          >
            {TAB_NAME[tab]}
            {counts[tab] !== null && ` · ${counts[tab]}`}
          </button>
        ))}
      </div>
      <Kbd keys="⇥" />
      <HelpMark part="yours.tabs" />
    </div>
  );
}

function Reviewers({ pull }: { pull: InboxPull }) {
  const of = pull.reviewers;
  return (
    <>
      <h3 className="kd-pulls-caps">Reviewers</h3>
      {of.length === 0 && <p className="kd-yours-none">No one is asked to review yet.</p>}
      <ul className="kd-yours-reviewers">
        {of.map((r) => (
          <li key={r.id} className="kd-yours-reviewer">
            <Avatar name={r.name} avatar={r.avatar} />
            <b>{r.name}</b>
            <span className="kd-yours-vote" data-tone={standOf(pull, r).tone}>
              {standOf(pull, r).text}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Where you are: the tab, the card picked, and the thread whose reply box is open, one at a time. As it was left (`left.tsx`). */
function useWork(start: number | null, first: YourTab | null, asked: Asked | null | undefined) {
  const left = useLeft();
  const [picked, setPicked] = useState(start ?? left.yours.picked ?? left.replyTo);
  const [writing, setWriting] = useState<{
    thread: number;
    pushBack: boolean;
    resolve?: boolean;
    text?: string;
  } | null>(
    left.replyTo === null || !left.replyText.trim()
      ? null
      : { thread: left.replyTo, pushBack: left.pushBack, resolve: left.resolve, text: left.replyText },
  );
  const [tab, setTab] = useState(asksPush(asked) ? "files" : (first ?? left.yours.tab));
  // The pushes compared in Files, from Open in Files; null: every change.
  const [range, setRange] = useState(left.range);
  useStays({ yours: { tab, picked }, range });
  return { picked, setPicked, writing, setWriting, tab, setTab, range, setRange };
}

/**
 * The author view of your own pull request (board F-Author, plan M6): the reviewers' threads to work through as cards,
 * beside the reviewers and their votes. N and J go to the next card, K to the one before, ↵ fixes the picked one in a
 * session on the PR's branch (YP3), Esc goes back to the inbox. Nothing here writes to the host.
 */
export function YourPull(props: {
  pull: InboxPull;
  threads: (pull: Ref) => Promise<PullThread[]>;
  actions: YoursActions;
  /** The pull request's changes, for the Files tab. */
  diff: (pull: Ref, range?: PushRange) => Promise<FileDiff[]>;
  iterations: (pull: Ref) => Promise<PullIteration[]>;
  /** A file's lines by blob, for the unchanged lines between hunks. */
  lines: (blob: string) => Promise<string[]>;
  /** The thread to pick first, as Needs you asked; null for the first card. */
  start: number | null;
  /** The comment or the file a link is to. */
  place?: LinkPlace | undefined;
  /** What the list asked it to show: what was pushed since the approval. */
  asked?: Asked | null | undefined;
  onBack: () => void;
  /** Optional override for opening a file in Antigravity (otherwise wired from configured repo checkouts). */
  openFile?: (path: string, line: number | null) => Promise<void>;
  /** Whether its session is working: when it stops, it may have made commits to push. */
  busy?: boolean;
  now: number;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
  /** What its session asks before it does anything, over the tabs; false while it asks nothing. */
  asks?: ReactNode;
  /** Absent where the page stands over its session. */
  starts?: Starts;
}) {
  const { pull, threads, actions, start, place, onBack, busy = false, now, wrap = false } = props;
  const { first, led } = useLedToFile(place);
  const pendingG = useRef(false);
  const [split, setSplit] = useSplit();
  const tabs = useRef<HTMLDivElement>(null);
  const { onOpenSession } = actions;
  const chips = useKeys();
  const [loaded, setLoaded] = useState<Loading>({ state: "loading" });
  const { picked, setPicked, writing, setWriting, tab, setTab, range, setRange } = useWork(start, first, props.asked);
  const [seenError, setSeenError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const fixes = useFixes(pull, actions.ringOf);
  const { fixOf, startFix } = fixes;
  // Bumped after a reply goes out, so the threads are read again with it.
  const [replied, setReplied] = useState(0);
  const turn = useReviewersTurn(pull, actions.setWaiting);
  const [suggesting, setSuggesting] = useState<Suggesting>({ state: "reading" });
  // The window makes `actions` afresh on each render, so the read follows the pull request, not the object.
  const suggest = useRef(actions.suggest);
  suggest.current = actions.suggest;
  const root = useRef<HTMLElement>(null);
  const { organization, repositoryId, id, head } = pull;
  const openInCheckout = useRepoOpener(`${organization}/${repositoryId}`, props.openFile);
  const openMarkdownFile = openWithError(openInCheckout, setOpenError);

  // Read again when the author pushes: the threads move with the lines they are on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` and `replied` are why it reads again.
  useEffect(() => {
    let current = true;
    threads({ organization, repositoryId, id }).then(
      (list) => current && setLoaded({ state: "ready", threads: list }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [threads, organization, repositoryId, id, head, replied]);
  useEffect(() => root.current?.focus(), []);
  // Opening the pull request sees its comments, and again after each reply or push while it stays open.
  const seen = useRef(actions.seen);
  seen.current = actions.seen;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` and `replied` are why it marks them again.
  useEffect(() => {
    seen.current({ organization, repositoryId, id }).then(
      () => setSeenError(null),
      (err: unknown) => setSeenError(`Needs you may still list this pull request's comments: ${errorText(err)}`),
    );
  }, [organization, repositoryId, id, head, replied]);
  // Claude's next steps: asked again with the threads, since a reply or a push can change them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` and `replied` are why it asks again.
  useEffect(() => {
    let current = true;
    suggest.current({ organization, repositoryId, id }).then(
      (list) => current && setSuggesting({ state: "ready", by: new Map(list.map((n) => [n.thread, n])) }),
      (err: unknown) => current && setSuggesting({ state: "none", why: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [organization, repositoryId, id, head, replied]);

  // What nobody can resolve on the whole pull request isn't asked of you: nothing says that it is done.
  const all = loaded.state === "ready" ? loaded.threads : [];
  const talk = all.filter(isTalk).reverse();
  const isYours = (t: PullThread) => !asksYou(pull, t);
  // A thread you started yourself isn't something the reviewers asked of you, so it has a part of its own and no count.
  const asked = all.filter((t) => !isTalk(t) && !isYours(t));
  const suggestionOf = (t: PullThread) => (suggesting.state === "ready" ? suggesting.by.get(t.id) : undefined);
  const rank = (t: PullThread) => {
    const step = suggestionOf(t)?.step;
    return step ? ORDER[step] : NO_RANK;
  };
  // Oldest first among equals: Array.prototype.sort is stable.
  const open = asked.filter(isOpen).sort((a, b) => rank(a) - rank(b));
  const own = all.filter((t) => isOpen(t) && isYours(t));
  const order = [...open, ...own, ...talk.filter((t) => !isYours(t))];
  const current = order.find((t) => t.id === picked) ?? order[0];
  // With nothing left to work through, the pull request opens on its files.
  const shown = tab ?? (loaded.state === "ready" && open.length === 0 && start === null ? "files" : "comments");
  const act = (t: PullThread, a: Act) => {
    if (a === "fix" || a === "fixIt") fix(t, a === "fixIt");
    else setWriting({ thread: t.id, pushBack: a === "pushBack" });
  };
  // The card's one button: its step, or its fix session once one runs.
  const press = (t: PullThread) => {
    const running = fixOf(t);
    if (running?.state === "started") onOpenSession(running.session);
    else act(t, actOf(t));
  };
  const actOf = (t: PullThread): Act => {
    const step = suggestionOf(t)?.step;
    return step ? ACT_OF[step] : isTalk(t) ? "reply" : "fix";
  };

  const fix = (t: PullThread, oneLine: boolean) => startFix(t, () => actions.fix(pull, t, oneLine));

  const goTo = (next: PullThread | undefined) => {
    if (!next) return;
    setPicked(next.id);
    document.getElementById(`kd-yours-thread-${next.id}`)?.scrollIntoView?.({ block: "nearest" });
  };
  const threadList = walk(order, current, wrap, goTo);
  const checkList = useChecks({
    pull,
    builds: actions.failedBuilds,
    fixes,
    wrap,
    onOpenSession,
    fix: actions.fixBuild,
  });
  const push = useSeePush({ pull, asked: props.asked, iterations: props.iterations, setRange });
  const files = useFilesRead(props.diff, pull, range, shown === "files", push.finding);
  useSeen(push, shown, files.state);
  const pushes = usePushes(props.iterations, pull, needsPushes(shown, pull) && shown);
  const next = () => threadList.move(1);
  const list: CardList | null = {
    comments: { ...threadList, press: current ? () => press(current) : null, next },
    files: null,
    checks: checkList,
    iterations: null,
  }[shown];

  const runCardKey = (e: KeyboardEvent) => {
    const target = e.target as Element;
    if (target.closest(FIELDS)) return;
    const keys = cardKeys(list, target.closest("a, button") !== null, onBack);
    const replies = shown === "comments" && current && isKey(e.nativeEvent, "ownPull.reply");
    const run = replies
      ? () => setWriting({ thread: current.id, pushBack: false })
      : !chord(e) && keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run) return;
    run();
    e.preventDefault();
    e.stopPropagation();
  };
  /** The keys that act from anywhere in the view; answers whether `e` was one. */
  const headKey = (e: KeyboardEvent): boolean => {
    if (!isKey(e.nativeEvent, "ownPull.askAgain")) return startsOn(e, props.starts);
    e.preventDefault();
    // Held down, it would set the tag and take it off in turns.
    if (!e.nativeEvent.repeat) turn.toggle();
    return true;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (headKey(e)) return;
    if (e.key === "Escape" && letGo(e)) return;
    // As in a review: from a text box or the code ⇥ goes to the next control, and the view takes the focus, so ↵ acts on
    // the picked card and not on the tab.
    if (!typing(e.target) && !inCode(e.target) && stepTabs(e, YOUR_TABS, shown, setTab)) {
      root.current?.focus();
      return;
    }
    if (list && endKey(e, pendingG, list.first, list.last)) return;
    runCardKey(e);
  };

  const onTabKey = (e: KeyboardEvent) => {
    const next = arrowTab(e.key, YOUR_TABS, shown);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    // Files takes the focus as it opens, so the tab takes it back once it has.
    flushSync(() => setTab(next));
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  };

  const focusView = () => {
    const el = root.current;
    if (!el) return;
    const target = el.matches("[data-view-focus]")
      ? el
      : ([...el.querySelectorAll<HTMLElement>("[data-view-focus]")].find((t) => !t.closest("[hidden], [inert]")) ?? el);
    target.focus({ preventScroll: true });
  };

  const card = (t: PullThread) => (
    <Card
      key={t.id}
      thread={t}
      picked={t === current}
      fix={fixOf(t)}
      asks={Boolean(props.asks)}
      suggestion={suggestionOf(t) ?? null}
      own={isYours(t)}
      main={isYours(t) && isTalk(t) ? null : actOf(t)}
      now={now}
      onPick={() => setPicked(t.id)}
      picksBack={start === null}
      onAct={(a) => act(t, a)}
      onOpenSession={onOpenSession}
      onOpenFile={openMarkdownFile}
      ringOf={actions.ringOf}
      writing={writing?.thread === t.id ? writing : null}
      onCancel={() => {
        setWriting(null);
        focusView();
      }}
      onReply={async (text, resolve) => {
        await actions.reply(pull, { thread: t.id, text, resolve, ...(isTalk(t) && { onWhole: true }) });
        // You may be writing in another thread by now.
        const keep =
          document.activeElement === document.body ||
          document.activeElement?.closest(`#kd-yours-thread-${t.id} .kd-review-box`) !== null;
        setWriting((w) => (w?.thread === t.id ? null : w));
        setReplied((n) => n + 1);
        if (keep) focusView();
      }}
    />
  );

  return (
    <section
      ref={root}
      className="kd-review kd-yours"
      aria-label={`Your PR ${numberOf(pull)}`}
      tabIndex={-1}
      {...(list && { "data-view-focus": "" })}
      onKeyDown={onKeyDown}
    >
      <YourHead
        pull={pull}
        onBack={onBack}
        starts={props.starts}
        layout={shown === "files" && <LayoutPick split={split} onSplit={setSplit} />}
      />
      {props.asks}
      <YourTabBar
        shown={shown}
        counts={{
          comments: open.length,
          files: filesIn(pull),
          checks: checkList.count,
          iterations: pushes.count,
        }}
        tabs={tabs}
        // The tab would keep the focus, and ↵ with it, which the picked card says is its own.
        onTab={(next) => {
          setTab(next);
          root.current?.focus();
        }}
        onKeyDown={onTabKey}
      />
      <WithSidePanel
        panel={REVIEWERS}
        className="kd-yours-body"
        aside={
          <aside className="kd-yours-side" aria-label="Reviewers">
            <Reviewers pull={pull} />
            <h3 className="kd-pulls-caps">
              When you are done
              <HelpMark part="yours.done" />
            </h3>
            {!turn.on && (
              <p className="kd-yours-done">
                Push the fixes, reply to the rest, then tell the reviewers it is their turn.
              </p>
            )}
            <PushFixes pull={pull} actions={actions} busy={busy} onFocusBack={focusView} />
            <ReviewersTurn turn={turn} kbd={chips("ownPull.askAgain")} />
          </aside>
        }
      >
        {shown === "files" && (
          <YourFiles
            pull={pull}
            loaded={files}
            range={range}
            onAll={() => setRange(null)}
            lines={props.lines}
            openFile={openInCheckout}
            split={split}
            trouble={push.trouble}
            pushes={pushes.loaded}
            onTrouble={push.onTrouble}
            {...led}
          />
        )}
        {shown === "checks" && (
          <YourChecks
            {...{ pull, now, fixOf, ringOf: actions.ringOf, asks: Boolean(props.asks) }}
            of={checkList}
            trouble={actions.buildsTrouble(pull)}
          />
        )}
        {shown === "iterations" && (
          <YourPushes
            {...{ pull, now, wrap }}
            pushes={pushes.loaded}
            threads={threadsIn(loaded)}
            changes={(r) => props.diff({ organization, repositoryId, id }, r)}
            onOpen={(r) => {
              setRange(r);
              setTab("files");
            }}
          />
        )}
        {/* Kept while another tab shows, with what you began to write; inert, so ⌘F is the diffs' alone there. */}
        <div className="kd-yours-comments" hidden={shown !== "comments"} inert={shown !== "comments"}>
          <Findable>
            <div className="kd-yours-main" role="tabpanel" aria-label="Comments">
              <ThreadsState of={loaded} host={hostOf(pull)} />
              {loaded.state === "ready" && (
                <>
                  <CommentsHead open={open.length} asked={asked.length} suggesting={suggesting} onNext={next} />
                  <YoursAlerts seenError={seenError} openError={openError} />
                  <NoCard pull={pull} place={place} threads={loaded.threads} cards={[...open, ...own, ...talk]} />
                  <ul className="kd-yours-list">{open.map(card)}</ul>
                  <Part name="Your own open comments">{own.map(card)}</Part>
                  {/* What nobody can resolve, yours too, newest first (board GH-yours). */}
                  <Part name="Comments on the whole pull request">{talk.map(card)}</Part>
                </>
              )}
            </div>
          </Findable>
        </div>
      </WithSidePanel>
      <HelpKeys
        hints={footOf(shown, {
          comments: current ? cardHints(chips) : [],
          files: fileHints(files, chips),
          checks: checkHints(checkList),
          iterations: pushHints(pushes.count, chips),
        })}
      />
    </section>
  );
}

/** Cards under those to work through, with a name of their own; nothing without any. */
function Part({ name, children }: { name: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <>
      <h3 className="kd-pulls-caps">{name}</h3>
      <ul className="kd-yours-list">{children}</ul>
    </>
  );
}

const NO_COMMENTS: ReadonlyMap<string, number> = new Map();
type FilesLoading =
  /** `of`: which push and which pushes they are of. */
  { state: "loading" } | { state: "ready"; files: FileDiff[]; of: string } | { state: "error"; message: string };

const fileHints = (of: FilesLoading, chips: Chips) =>
  of.state === "ready" && of.files.length > 0 ? shellKeys(chips) : [];

/** Files needs the pushes only to tell whether you have read what came after the approval. */
const needsPushes = (shown: YourTab, pull: InboxPull) =>
  shown === "iterations" || (shown === "files" && pushedLate(pull) !== null);

/** The files, read when their tab first opens and again after a push or for other pushes; kept while another tab shows. */
function useFilesRead(
  diff: (pull: Ref, range?: PushRange) => Promise<FileDiff[]>,
  pull: InboxPull,
  range: PushRange | null,
  open: boolean,
  /** Which pushes to compare isn't known yet. */
  finding: boolean,
): FilesLoading {
  const { organization, repositoryId, id, head, target } = pull;
  const [loaded, setLoaded] = useState<FilesLoading>({ state: "loading" });
  const asked = useRef<string | null>(null);
  const what = JSON.stringify([organization, repositoryId, id, head, target, range]);
  useEffect(() => {
    if (!open || finding || asked.current === what) return;
    asked.current = what;
    setLoaded({ state: "loading" });
    diff({ organization, repositoryId, id }, ...(range ? [range] : [])).then(
      (files) => asked.current === what && setLoaded({ state: "ready", files, of: what }),
      (err: unknown) => {
        if (asked.current !== what) return;
        // Opening the tab again tries again.
        asked.current = null;
        setLoaded({ state: "error", message: errorText(err) });
      },
    );
  }, [diff, organization, repositoryId, id, range, open, finding, what]);
  // For one render after other pushes are asked for, it still has the ones before.
  return loaded.state === "ready" && loaded.of !== what ? { state: "loading" } : loaded;
}

/**
 * Your pull request's files, read-only, in the shell every review has. The marks are the ones its review keeps. You change code in a fix session, not here.
 */
function YourFiles(props: {
  pull: InboxPull;
  loaded: FilesLoading;
  /** The pushes compared; null for every change. */
  range: PushRange | null;
  onAll: () => void;
  lines: (blob: string) => Promise<string[]>;
  openFile?: ((path: string, line: number | null) => Promise<void>) | undefined;
  split: boolean;
  /** Why it isn't only what See the push asked for, or that isn't kept; null when nothing is wrong. */
  trouble: string | null;
  pushes: ReturnType<typeof usePushes>["loaded"];
  /** Why it couldn't be kept that you read what was pushed after the approval. */
  onTrouble: (why: string) => void;
  /** The file a link led to, which it goes to once read; it then says so (`onLed`). */
  ledTo: string | null;
  onLed: () => void;
}) {
  const { pull, loaded, range, onAll, lines, openFile, split, ledTo, onLed } = props;
  const [viewedError, setViewedError] = useState<string | null>(null);
  const { viewed, mark } = useViewed(pull, setViewedError);
  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  const inFiles = { range, files, viewed, onFiles: true, active: true, state: loaded.state, stale: false };
  useReadPush(pull, props.pushes, inFiles, props.onTrouble);
  const diffs = useDiffs(files, viewed);
  const [notThere, setNotThere] = useState<string | null>(null);
  useEffect(() => {
    if (ledTo === null || loaded.state !== "ready") return;
    onLed();
    if (files.some((f) => f.path === ledTo)) diffs.go({ path: ledTo, line: null });
    else setNotThere(noFile(ledTo, "this pull request doesn't change it"));
  });
  const toggle = (f: FileDiff) => mark([f], !isViewed(viewed, f));
  const root = useRef<HTMLDivElement>(null);
  const shell = useShell(
    root,
    diffs,
    (at) => {
      const file = diffs.fileForV(at);
      if (file) toggle(file);
    },
    isMac(),
  );
  // The review's keys act from here. The threads can open this tab late, by when you may be elsewhere.
  useEffect(() => {
    const view = root.current?.closest(".kd-yours");
    if (document.activeElement === document.body || view?.contains(document.activeElement)) root.current?.focus();
  }, []);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a tab's page has no element of its own.
    <div
      ref={root}
      className="kd-yours-files"
      role="tabpanel"
      aria-label="Files"
      data-narrow={shell.narrow || undefined}
      tabIndex={-1}
      data-view-focus=""
      onKeyDown={shell.onKey}
    >
      {range && (
        // Over the list and not in it, which a narrow window hides, and which isn't there when nothing changed.
        <p className="kd-pull-walk-chapter kd-yours-range">
          Iteration {range.from === 0 ? pull.target : range.from} → {range.to}
          <Button
            variant="quiet"
            onClick={() => {
              onAll();
              root.current?.focus();
            }}
          >
            All changes
          </Button>
        </p>
      )}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from {hostOf(pull)}…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {loaded.message}
        </p>
      )}
      {viewedError && (
        <p className="kd-review-error" role="alert">
          {viewedError}
        </p>
      )}
      {props.trouble && (
        <p className="kd-review-error" role="alert">
          {props.trouble}
        </p>
      )}
      {notThere && (
        <p className="kd-review-error" role="alert">
          {notThere}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <EmptyState
          scene="calm"
          line={range ? "Nothing changed between these pushes." : "This pull request changes no files."}
        />
      )}
      {files.length > 0 && (
        <ShellBody
          shell={shell}
          of={diffs}
          list={
            <FileList
              files={files}
              here={diffs.inView.file?.path}
              isViewed={(f) => isViewed(viewed, f)}
              isChanged={(f) => isChanged(viewed, f)}
              onToggleViewed={toggle}
              onMarkAll={mark}
              comments={NO_COMMENTS}
              onPick={(f) => diffs.go({ path: f.path, line: null })}
              {...(openFile ? { onOpen: (f: FileDiff) => openFile(f.path, f.hunks[0]?.newStart ?? null) } : {})}
              filter={shell.filter}
            />
          }
        >
          <div className="kd-review-main">
            <Diffs
              of={diffs}
              acts={{ onToggle: toggle, lines: (f) => lines(f.blob ?? "") }}
              writing={null}
              notes={[]}
              file={(f) => ({ folded: isViewed(viewed, f), drafts: [], onOpen: openFile, split })}
            />
          </div>
        </ShellBody>
      )}
    </div>
  );
}

/** Why there are no threads to show yet. */
function ThreadsState({ of: loaded, host }: { of: Loading; host: string }) {
  return (
    <>
      {loaded.state === "loading" && <p className="kd-pulls-note">Reading the reviewers' threads…</p>}
      {loaded.state === "error" && (
        <p className="kd-pulls-note" role="alert">
          Couldn't read the threads from {host}: {loaded.message}
        </p>
      )}
    </>
  );
}

/** How many comments there are to work through, and how the cards are sorted. */
function CommentsHead(props: { open: number; asked: number; suggesting: Suggesting; onNext: () => void }) {
  const { open, asked, suggesting, onNext } = props;
  return (
    <>
      <div className="kd-yours-title">
        <h3>
          {workLine(open)}
          <HelpMark part="yours.comments" />
        </h3>
        <span className="kd-pulls-tag">
          {asked - open} of {asked} resolved
        </span>
        {open > 1 && (
          <Button variant="secondary" kbd="N" onClick={onNext}>
            Next comment
          </Button>
        )}
      </div>
      {open > 0 && (
        <p className="kd-yours-lede">
          {ledeOf(suggesting)} Fixes go to its session; nothing is pushed or posted until you say so.
        </p>
      )}
    </>
  );
}

function YoursAlerts({ seenError, openError }: { seenError: string | null; openError: string | null }) {
  return (
    <>
      {seenError && (
        <p className="kd-yours-lede" role="alert">
          {seenError}
        </p>
      )}
      {openError && (
        <p className="kd-review-error" role="alert">
          {openError}
        </p>
      )}
    </>
  );
}

/** How the cards are ordered, and why Claude gave no next steps if it didn't. */
function ledeOf(suggesting: Suggesting): string {
  if (suggesting.state === "reading") return "Claude is reading the threads for a next step on each.";
  if (suggesting.state === "none") return `Oldest first; no next steps from Claude: ${suggesting.why}.`;
  return suggesting.by.size > 0 ? "Claude sorted them by what they need from you." : "Oldest first.";
}

function workLine(n: number): string {
  if (n === 0) return "Nothing to work through";
  return n === 1 ? "1 comment to work through" : `${n} comments to work through`;
}

/** What a thread's card offers on a right-click: its button, a reply, and its file. */
function useCardMenu(card: ComponentProps<typeof Card>): { top: MenuTop; groups: MenuAction[][] } {
  const chips = useKeys();
  const { thread, picked, fix, asks, main, onPick, onOpenSession, onOpenFile } = card;
  const { path, line } = thread;
  // As a press on its button does: what it opens, such as the reply box, is on the picked card.
  const onAct = (a: Act) => {
    onPick();
    card.onAct(a);
  };
  const does = main && mainOf({ picked, fix, asks, main, onAct, onOpenSession });
  const reply = { label: "Reply", ...(picked && { keys: chips("ownPull.reply") }), onSelect: () => onAct("reply") };
  const top: MenuTop = { kind: "title", title: path ?? "The pull request", ...(line ? { at: `line ${line}` } : {}) };
  const groups = [
    [...(does ? [does] : []), ...(main === "reply" ? [] : [reply])],
    ...(onOpenFile && path ? [[{ label: "Open in Antigravity", onSelect: () => onOpenFile(path, line) }]] : []),
  ];
  return { top, groups };
}

/**
 * One thread: who started it, where, what they said, and how many replies followed; beside it, Fix in a
 * session and how that fix is going.
 */
function Card(props: {
  thread: PullThread;
  picked: boolean;
  fix: Fix | null;
  /** Its session asks on this page. */
  asks: boolean;
  /** Claude's next step for this thread (YP5), if it gave one. */
  suggestion: ThreadSuggestion | null;
  /** You started it. */
  own: boolean;
  /** What the main button does: Claude's step, or Fix in a session without one. Null on what you said yourself on the whole. */
  main: Act | null;
  now: number;
  onPick: () => void;
  /** Whether the link you come back to picks its card, as no thread was asked for. */
  picksBack: boolean;
  onAct: (act: Act) => void;
  onOpenSession: (id: string) => void;
  onOpenFile?: OpenFileHandler | undefined;
  ringOf: (session: string) => RingState | null;
  /** The reply box, when open on this card. */
  writing: { pushBack: boolean; resolve?: boolean; text?: string } | null;
  onCancel: () => void;
  onReply: (text: string, resolve: boolean) => Promise<void>;
}) {
  const {
    thread,
    picked,
    fix,
    suggestion,
    main,
    now,
    onPick,
    onAct,
    onOpenSession,
    onOpenFile,
    ringOf,
    writing,
    picksBack,
    onCancel,
    onReply,
  } = props;
  const menu = useCardMenu(props);
  // Fix it is Fix in a session with a shorter ask, so a card offers one or the other.
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;
  if (!first) return null;
  const who = props.own ? "You" : first.author;
  return (
    <ContextMenu
      render={<li />}
      {...menu}
      id={`kd-yours-thread-${thread.id}`}
      className="kd-yours-card"
      aria-current={picked || undefined}
      aria-label={`${who} on ${placeOf(thread)}`}
      onClick={(e) => onCard(e) && onPick()}
      onFocus={(e) => picksBack && e.target.matches("a[data-view-focus]") && onPick()}
    >
      <Avatar name={first.author} avatar={first.avatar} />
      <div className="kd-yours-said">
        <p className="kd-yours-who">
          <b>{who}</b>
          {onOpenFile && thread.path ? (
            <button
              type="button"
              className="kd-yours-place kd-file-link"
              aria-label={`Open in Antigravity: ${placeOf(thread)}`}
              onClick={(e) => {
                e.stopPropagation();
                if (thread.path) onOpenFile(thread.path, thread.line);
              }}
            >
              {placeOf(thread)} <span aria-hidden="true">↗</span>
            </button>
          ) : (
            <span className="kd-yours-place">
              {isTalk(thread) ? ageOf(Math.max(0, now - Date.parse(first.published))) : placeOf(thread)}
            </span>
          )}
        </p>
        <CommentMarkdown source={first.text} onOpenFile={onOpenFile} picture={Picture} />
        {replies > 0 && <p className="kd-yours-replies">{replies === 1 ? "1 reply" : `${replies} replies`}</p>}
        {suggestion && (
          <p className="kd-yours-claude">
            <Spark size={12} label="Claude" />
            <span>
              <span className="kd-yours-step" data-step={suggestion.step}>
                suggest: {suggestion.step}
              </span>{" "}
              <WithCode text={suggestion.reply ? `Draft: "${suggestion.reply}"` : suggestion.why} />
            </span>
          </p>
        )}
        {writing && (
          <ReplyBox
            thread={thread.id}
            focused={picked}
            pushBack={writing.pushBack}
            draft={writing.text ?? suggestion?.reply ?? ""}
            resolves={!isTalk(thread)}
            resolve={writing.resolve ?? false}
            onCancel={onCancel}
            onReply={onReply}
          />
        )}
      </div>
      {main && (
        <CardAction
          picked={picked}
          fix={fix}
          asks={props.asks}
          main={main}
          onAct={onAct}
          onOpenSession={onOpenSession}
          ringOf={ringOf}
        />
      )}
    </ContextMenu>
  );
}

type ReplyWay = "reply" | "resolve";
const REPLY: { value: ReplyWay; label: string } = { value: "reply", label: "Reply" };
const RESOLVES: typeof REPLY = { value: "resolve", label: "Reply and resolve" };

/**
 * Writing a reply in a reviewer's thread: ⌘↵ does what its button says (Reply; Reply and resolve, which also marks the
 * thread resolved; or Push back, which leaves it active). Nothing is sent before that; a failure keeps the text.
 */
function ReplyBox(props: {
  thread: number;
  /** Whether its card is the picked one, so the box takes the focus as it opens. */
  focused: boolean;
  pushBack: boolean;
  /** Claude's draft reply (YP5), to edit; empty when there is none. */
  draft: string;
  /** Whether it can resolve what it answers. */
  resolves: boolean;
  /** Whether it starts as Reply and resolve, picked before a link was followed. */
  resolve: boolean;
  onCancel: () => void;
  onReply: (text: string, resolve: boolean) => Promise<void>;
}) {
  const { thread, pushBack, draft, onCancel, onReply } = props;
  const [text, setText] = useState(draft);
  const [state, setState] = useState<{ state: "writing" } | { state: "posting" } | { state: "failed"; error: string }>({
    state: "writing",
  });
  const late = useLate();
  const posting = state.state === "posting";
  const [picked, setPicked] = useState<ReplyWay>(props.resolve ? "resolve" : "reply");
  // The open box can turn into Push back, which leaves the thread active whatever was picked before.
  const way = pushBack || !props.resolves ? "reply" : picked;
  useStays({ replyTo: thread, replyText: text, pushBack, resolve: way === "resolve" });
  // One on its way would come back as unsent and go out twice, or be lost if it is refused.
  useHoldsLinks(() => posting);
  const send = () => {
    if (!text.trim() || posting) return;
    setState({ state: "posting" });
    onReply(text, way === "resolve").catch((err: unknown) => {
      late(err);
      setState({ state: "failed", error: errorText(err) });
    });
  };
  const ways = pushBack ? [{ ...REPLY, label: "Push back" }] : props.resolves ? [REPLY, RESOLVES] : [REPLY];
  const { written, markdownSwitch, onKeyDown } = useWritingBox({
    ...{ value: text, onChange: setText, disabled: posting, quiet: !props.focused },
    label: `${pushBack ? "Push back" : "Reply"} in thread ${thread}`,
    ...{ onSend: send, onLeave: onCancel },
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: catches Esc and Cmd+Enter across buttons inside the reply box.
    <div className="kd-comment kd-review-box" onKeyDown={onKeyDown}>
      {written}
      {state.state === "failed" && (
        <p className="kd-yours-note" role="alert">
          {state.error}
        </p>
      )}
      <span className="kd-review-box-actions">
        <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onCancel}>
          Cancel
        </Button>
        <SplitButton
          ways={{ name: "Ways to reply", all: ways, way, onWay: setPicked }}
          kbd={modKey(isMac(), "↵")}
          busy={posting ? "Posting…" : null}
          waits={!text.trim()}
          onPress={send}
        />
        {markdownSwitch}
      </span>
    </div>
  );
}

type Pushing = { state: "reading" } | { state: "ready"; fix: FixState | null } | { state: "working" };

/**
 * The fix branch against the host (YP4): the commits the fix sessions made, and Push, which sends them only when
 * pressed and never forced. When the PR's branch moved since, Push waits and Bring them in merges the new commits.
 */
function PushFixes(props: { pull: InboxPull; actions: YoursActions; busy: boolean; onFocusBack: () => void }) {
  const { pull, actions, busy, onFocusBack } = props;
  const [at, setAt] = useState<Pushing>({ state: "reading" });
  const [error, setError] = useState<string | null>(null);
  // Bumped after Push or Bring them in, so the branch is read again.
  const [done, setDone] = useState(0);
  const { organization, repositoryId, id, head } = pull;
  // The window makes `actions` afresh on each render, so the read follows the pull request, not the object.
  const fixState = useRef(actions.fixState);
  fixState.current = actions.fixState;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head`, `done` and `busy` are why it reads again.
  useEffect(() => {
    let current = true;
    fixState.current({ organization, repositoryId, id }).then(
      (fix) => current && setAt({ state: "ready", fix }),
      (err: unknown) => {
        if (!current) return;
        setAt({ state: "ready", fix: null });
        setError(`Couldn't read the fix branch: ${errorText(err)}`);
      },
    );
    return () => {
      current = false;
    };
  }, [organization, repositoryId, id, head, done, busy]);

  const late = useLate();
  const run = (act: (pull: Ref) => Promise<void>) => {
    // The button unmounts while the push runs, which would drop the focus to the page.
    onFocusBack();
    setAt({ state: "working" });
    setError(null);
    act({ organization, repositoryId, id }).then(
      () => setDone((n) => n + 1),
      (err: unknown) => {
        late(err);
        setError(errorText(err));
        setDone((n) => n + 1);
      },
    );
  };

  const fix = at.state === "ready" ? at.fix : null;
  const n = fix?.ahead.length ?? 0;
  return (
    <section className="kd-yours-push" aria-label="Push">
      {at.state === "reading" && <p className="kd-yours-none">Reading the fix branch…</p>}
      {at.state === "working" && <p className="kd-yours-none">Talking to {hostOf(pull)}…</p>}
      {fix && n === 0 && fix.behind === 0 && (
        <p className="kd-yours-none">Nothing to push: the fix branch matches {pull.source}.</p>
      )}
      {fix && n > 0 && (
        <ul className="kd-yours-commits" aria-label="Commits to push">
          {fix.ahead.map((subject, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two commits can share a subject line.
            <li key={i}>{subject}</li>
          ))}
        </ul>
      )}
      {fix && fix.behind > 0 && (
        <>
          <p className="kd-yours-moved">
            {pull.source} moved on {hostOf(pull)}: {fix.behind === 1 ? "1 new commit" : `${fix.behind} new commits`}.
            Bring them in before you push.
          </p>
          <span>
            <Button variant="secondary" onClick={() => run(actions.bringIn)}>
              Bring them in
            </Button>
          </span>
        </>
      )}
      {fix && n > 0 && fix.behind === 0 && (
        <span>
          <Button variant="secondary" onClick={() => run((p) => actions.push(p, fix.head))}>
            {n === 1 ? "Push 1 commit" : `Push ${n} commits`}
          </Button>
        </span>
      )}
      {error && (
        <p className="kd-yours-note" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
