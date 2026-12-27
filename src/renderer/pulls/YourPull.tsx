import type {
  FixState,
  InboxPull,
  PostReply,
  PullThread,
  Reviewer,
  ThreadSuggestion,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { Spark } from "../../ui/components/Spark.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { CommentMarkdown, type OpenFileHandler } from "../chat/Markdown.js";
import { inCode, letGo } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { isMac, modKey, typing } from "../keys.js";
import { Avatar } from "../parts/Avatar.js";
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
import { useHoldsLinks, useLeft, useStays } from "./left.js";
import { NoCard, noFile, useLedToFile } from "./linked-place.js";
import { asksYou, isOpen } from "./open-threads.js";
import { ReReviewSheet } from "./ReReviewSheet.js";
import { reReviewDraft } from "./re-review.js";
import { useLate } from "./refused.js";
import { openWithError, useRepoOpener } from "./Threads.js";
import { arrowTab, endKey } from "./tab-keys.js";
import { useViewed } from "./viewed.js";

/** ⇧⌘R (Ctrl⇧R off the Mac) asks for re-review, wherever the focus is in the view. */
/** A key typed in a text field, or held with a modifier: not one of the view's single keys. */
const chord = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || e.shiftKey;
type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;
type Loading = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; threads: PullThread[] };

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

/**
 * What the author view does beyond reading: each is sent only when you press for it, and none writes to Azure DevOps
 * on its own (plan M6).
 */
export type YoursActions = {
  /** Sends the thread to the pull request's session to fix (YP3), once it runs; resolves with the session's id. */
  fix: (pull: InboxPull, thread: PullThread, oneLine: boolean) => Promise<string>;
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
  /** Ask for re-review (YP7): a note to every reviewer, posted only from its sheet. */
  askReReview: (pull: Ref, text: string) => Promise<void>;
  onOpenSession: (id: string) => void;
};

/**
 * What a card's main button does: fix in a session, fix it (the same session, asked for just a one-line change), or
 * open the reply box to answer or to push back.
 */
type Act = "fix" | "fixIt" | "reply" | "pushBack";
const ACT_OF: Record<ThreadSuggestion["step"], Act> = {
  fix: "fix",
  "one-line": "fixIt",
  answer: "reply",
  "push back": "pushBack",
};
const ACT_LABEL: Record<Act, string> = {
  fix: "Fix in a session",
  fixIt: "Fix it",
  reply: "Reply",
  pushBack: "Push back",
};
/** Cards in the order of what they need from you (board F-Author): fixes, then answers, push-backs, one-liners. */
const NO_RANK = 4;
const ORDER: Record<ThreadSuggestion["step"], number> = { fix: 0, answer: 1, "push back": 2, "one-line": 3 };
/** Claude's suggestions for the pull request: coming, there (by thread), or why there are none. */
type Suggesting =
  { state: "reading" } | { state: "ready"; by: Map<number, ThreadSuggestion> } | { state: "none"; why: string };

/** A thread's fix (YP3): on its way to the session, asked for in it, or why it couldn't be. */
type Fix = { state: "starting" } | { state: "started"; session: string } | { state: "failed"; error: string };
// Kept while the page lives, by pull request and thread, so going back to the inbox and opening the PR again keeps them.
const fixesByThread = new Map<string, Fix>();
const fixKey = (pull: InboxPull, t: PullThread) => `${pull.organization}/${pull.repositoryId}/${pull.id}/${t.id}`;

/** The view's tabs, as ⇥ steps through them. */
const YOUR_TABS = ["comments", "files"] as const;
const cardHints = (chips: Chips): readonly KeyHint[] => [
  [["J", "K"], "next, previous"],
  [["↵"], "act"],
  [[chips("ownPull.reply")], "reply"],
];
/** The keys at the foot: a card's or, on Files, the ones every review has, only while there is one to act on. */
const footOf = (
  shown: (typeof YOUR_TABS)[number],
  has: Record<typeof shown, boolean>,
  chips: Chips,
): readonly KeyHint[] => [
  ...(!has[shown] ? [] : (shown === "files" ? shellKeys : cardHints)(chips)),
  [["⇥"], "switch tab"],
  [["Esc"], "pull requests"],
];
const stepIndex = (at: number, by: number, len: number, wrap: boolean) =>
  wrap ? (at + by + len) % len : Math.min(len - 1, Math.max(0, at + by));

function YourHead({ pull, layout, onBack }: { pull: InboxPull; layout: ReactNode; onBack: () => void }) {
  return (
    <header className="kd-review-bar kd-pull-head">
      <Button variant="quiet" kbd="Esc" onClick={onBack}>
        Pull requests
      </Button>
      <span className="kd-pull-id">!{pull.id}</span>
      <h2 className="kd-pull-title">{pull.title}</h2>
      <span className="kd-pull-author">
        <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        You · {pull.target} ← {pull.source}
      </span>
      {layout}
      <a
        className="kd-button kd-yours-devops"
        data-variant="secondary"
        href={pull.url}
        target="_blank"
        rel="noreferrer"
      >
        Open in Azure DevOps ↗
      </a>
    </header>
  );
}

function YourTabBar(props: {
  shown: (typeof YOUR_TABS)[number];
  comments: number;
  files: number | null;
  commentsRef: RefObject<HTMLButtonElement | null>;
  filesRef: RefObject<HTMLButtonElement | null>;
  onTab: (tab: (typeof YOUR_TABS)[number]) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const { shown, comments, files, commentsRef, filesRef, onTab, onKeyDown } = props;
  return (
    <div className="kd-pull-tabs-bar">
      <div className="kd-tab-strip kd-pull-tabs" role="tablist" aria-label="Your PR" onKeyDown={onKeyDown}>
        <button
          ref={commentsRef}
          type="button"
          className="kd-tab"
          role="tab"
          aria-selected={shown === "comments"}
          tabIndex={shown === "comments" ? 0 : -1}
          onClick={() => onTab("comments")}
        >
          Comments · {comments}
        </button>
        <button
          ref={filesRef}
          type="button"
          className="kd-tab"
          role="tab"
          aria-selected={shown === "files"}
          tabIndex={shown === "files" ? 0 : -1}
          onClick={() => onTab("files")}
        >
          Files{files === null ? "" : ` · ${files}`}
        </button>
      </div>
      <Kbd keys="⇥" />
    </div>
  );
}

function Reviewers({ of }: { of: InboxPull["reviewers"] }) {
  return (
    <>
      <h3 className="kd-pulls-caps">Reviewers</h3>
      {of.length === 0 && <p className="kd-yours-none">No one is asked to review yet.</p>}
      <ul className="kd-yours-reviewers">
        {of.map((r) => (
          <li key={r.id} className="kd-yours-reviewer">
            <Avatar name={r.name} avatar={r.avatar} />
            <b>{r.name}</b>
            <span className="kd-yours-vote" data-tone={VOTE[r.vote].tone}>
              {VOTE[r.vote].text}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The card picked, and the thread whose reply box is open: one at a time, with what you had written over a link. */
function useWork(start: number | null) {
  const left = useLeft();
  const [picked, setPicked] = useState(start ?? left.replyTo);
  const [writing, setWriting] = useState<{ thread: number; pushBack: boolean; text?: string } | null>(
    left.replyTo === null || !left.replyText.trim()
      ? null
      : { thread: left.replyTo, pushBack: left.pushBack, text: left.replyText },
  );
  return { picked, setPicked, writing, setWriting };
}

/**
 * The author view of your own pull request (board F-Author, plan M6): the reviewers' threads to work through as cards,
 * beside the reviewers and their votes. N and J go to the next card, K to the one before, ↵ fixes the picked one in a
 * session on the PR's branch (YP3), Esc goes back to the inbox. Nothing here writes to Azure DevOps.
 */
export function YourPull(props: {
  pull: InboxPull;
  threads: (pull: Ref) => Promise<PullThread[]>;
  actions: YoursActions;
  /** The pull request's changes, for the Files tab. */
  diff: (pull: Ref) => Promise<FileDiff[]>;
  /** A file's lines by blob, for the unchanged lines between hunks. */
  lines: (blob: string) => Promise<string[]>;
  /** The thread to pick first, as Needs you asked; null for the first card. */
  start: number | null;
  /** The comment or the file a link is to. */
  place?: LinkPlace | undefined;
  onBack: () => void;
  /** Optional override for opening a file in Antigravity (otherwise wired from configured repo checkouts). */
  openFile?: (path: string, line: number | null) => Promise<void>;
  /** Whether its session is working: when it stops, it may have made commits to push. */
  busy?: boolean;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
}) {
  const { pull, threads, actions, start, place, onBack, busy = false, wrap = false } = props;
  const { first, led } = useLedToFile(place);
  const [tab, setTab] = useState<"comments" | "files" | null>(first);
  const pendingG = useRef(false);
  const [split, setSplit] = useSplit();
  const [hasFiles, setHasFiles] = useState(false);
  const commentsTab = useRef<HTMLButtonElement>(null);
  const filesTab = useRef<HTMLButtonElement>(null);
  const { onOpenSession } = actions;
  const chips = useKeys();
  const [loaded, setLoaded] = useState<Loading>({ state: "loading" });
  const { picked, setPicked, writing, setWriting } = useWork(start);
  const [seenError, setSeenError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [, setFixes] = useState(0);
  // Bumped after a reply goes out, so the threads are read again with it.
  const [replied, setReplied] = useState(0);
  const [asking, setAsking] = useState(false);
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

  const asked = loaded.state === "ready" ? loaded.threads.filter((t) => asksYou(pull, t)) : [];
  const suggestionOf = (t: PullThread) => (suggesting.state === "ready" ? suggesting.by.get(t.id) : undefined);
  const rank = (t: PullThread) => {
    const step = suggestionOf(t)?.step;
    return step ? ORDER[step] : NO_RANK;
  };
  // Oldest first among equals: Array.prototype.sort is stable.
  const open = asked.filter(isOpen).sort((a, b) => rank(a) - rank(b));
  const current = open.find((t) => t.id === picked) ?? open[0];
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
    return step ? ACT_OF[step] : "fix";
  };

  // A session that is gone took its fixes with it: the thread can be sent to the next one.
  const fixOf = (t: PullThread) => {
    const kept = fixesByThread.get(fixKey(pull, t)) ?? null;
    return kept?.state === "started" && actions.ringOf(kept.session) === null ? null : kept;
  };
  const setFix = (t: PullThread, fix: Fix) => {
    fixesByThread.set(fixKey(pull, t), fix);
    setFixes((n) => n + 1);
  };
  const fix = (t: PullThread, oneLine = false) => {
    if (fixOf(t)?.state === "starting") return;
    setFix(t, { state: "starting" });
    actions.fix(pull, t, oneLine).then(
      (session) => setFix(t, { state: "started", session }),
      (err: unknown) => setFix(t, { state: "failed", error: errorText(err) }),
    );
  };

  const goTo = (next: PullThread | undefined) => {
    if (!next) return;
    setPicked(next.id);
    document.getElementById(`kd-yours-thread-${next.id}`)?.scrollIntoView?.({ block: "nearest" });
  };
  const move = (by: number) => current && goTo(open[stepIndex(open.indexOf(current), by, open.length, wrap)]);
  const toFirst = () => goTo(open[0]);
  const toLast = () => goTo(open.at(-1));

  const cardKeys = (onButton: boolean): Record<string, (() => void) | undefined> => ({
    Escape: onBack,
    n: () => move(1),
    j: () => move(1),
    k: () => move(-1),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Home: toFirst,
    End: toLast,
    // ↵ on a focused button presses that button instead.
    Enter: current && !onButton ? () => press(current) : undefined,
  });

  const runCardKey = (e: KeyboardEvent) => {
    const target = e.target as Element;
    if (target.closest("input, textarea")) return;
    // The card keys act on cards you can see: on Files only Esc does.
    const keys: Record<string, (() => void) | undefined> =
      shown === "files" ? { Escape: onBack } : cardKeys(target.closest("a, button") !== null);
    const replies = shown === "comments" && current && isKey(e.nativeEvent, "ownPull.reply");
    const run = replies
      ? () => setWriting({ thread: current.id, pushBack: false })
      : !chord(e) && keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run) return;
    run();
    e.preventDefault();
    e.stopPropagation();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isKey(e.nativeEvent, "ownPull.askAgain")) {
      e.preventDefault();
      if (loaded.state === "ready") setAsking(true);
      return;
    }
    if (e.key === "Escape" && letGo(e)) return;
    // As in a review: from a text box or the code ⇥ goes to the next control, and the view takes the focus, so ↵ acts on
    // the picked card and not on the tab.
    if (!typing(e.target) && !inCode(e.target) && stepTabs(e, YOUR_TABS, shown, setTab)) {
      root.current?.focus();
      return;
    }
    if (shown === "comments" && endKey(e, pendingG, toFirst, toLast)) return;
    runCardKey(e);
  };

  const onTabKey = (e: KeyboardEvent) => {
    const next = arrowTab(e.key, YOUR_TABS, shown);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    // Files takes the focus as it opens, so the tab takes it back once it has.
    flushSync(() => setTab(next));
    (next === "comments" ? commentsTab : filesTab).current?.focus();
  };

  return (
    <section
      ref={root}
      className="kd-review kd-yours"
      aria-label={`Your PR !${pull.id}`}
      tabIndex={-1}
      {...(shown === "comments" ? { "data-view-focus": "" } : {})}
      onKeyDown={onKeyDown}
    >
      <YourHead
        pull={pull}
        onBack={onBack}
        layout={shown === "files" && <LayoutPick split={split} onSplit={setSplit} />}
      />
      <YourTabBar
        shown={shown}
        comments={open.length}
        files={"files" in pull.stats ? pull.stats.files : null}
        commentsRef={commentsTab}
        filesRef={filesTab}
        onTab={setTab}
        onKeyDown={onTabKey}
      />
      <WithSidePanel
        panel={REVIEWERS}
        className="kd-yours-body"
        aside={
          <aside className="kd-yours-side" aria-label="Reviewers">
            <Reviewers of={pull.reviewers} />
            <h3 className="kd-pulls-caps">When you are done</h3>
            <p className="kd-yours-done">
              Push the fixes, reply to the rest, then ask the reviewers for a new look. Nothing goes to Azure DevOps
              before you press.
            </p>
            <PushFixes pull={pull} actions={actions} busy={busy} />
            <Button
              variant="secondary"
              kbd={chips("ownPull.askAgain")}
              disabled={loaded.state !== "ready"}
              onClick={() => setAsking(true)}
            >
              Ask for re-review
            </Button>
          </aside>
        }
      >
        {shown === "files" && (
          <YourFiles
            pull={pull}
            diff={props.diff}
            lines={props.lines}
            openFile={openInCheckout}
            split={split}
            onFiles={setHasFiles}
            {...led}
          />
        )}
        {/* Kept while Files shows, with what you began to write; inert, so ⌘F is the diffs' alone there. */}
        <div className="kd-yours-comments" hidden={shown !== "comments"} inert={shown !== "comments"}>
          <Findable>
            <div className="kd-yours-main" role="tabpanel" aria-label="Comments">
              {loaded.state === "loading" && <p className="kd-pulls-note">Reading the reviewers' threads…</p>}
              {loaded.state === "error" && (
                <p className="kd-pulls-note" role="alert">
                  Couldn't read the threads from Azure DevOps: {loaded.message}
                </p>
              )}
              {loaded.state === "ready" && (
                <>
                  <div className="kd-yours-title">
                    <h3>{workLine(open.length)}</h3>
                    <span className="kd-pulls-tag">
                      {asked.length - open.length} of {asked.length} resolved
                    </span>
                    {open.length > 1 && (
                      <Button variant="secondary" kbd="N" onClick={() => move(1)}>
                        Next comment
                      </Button>
                    )}
                  </div>
                  {open.length > 0 && (
                    <p className="kd-yours-lede">
                      {ledeOf(suggesting)} Fixes go to its session; nothing is pushed or posted until you say so.
                    </p>
                  )}
                  <YoursAlerts seenError={seenError} openError={openError} />
                  <NoCard place={place} threads={loaded.threads} cards={open} />
                  <ul className="kd-yours-list">
                    {open.map((t) => (
                      <Card
                        key={t.id}
                        thread={t}
                        picked={t === current}
                        fix={fixOf(t)}
                        suggestion={suggestionOf(t) ?? null}
                        main={actOf(t)}
                        onPick={() => setPicked(t.id)}
                        picksBack={start === null}
                        onAct={(a) => act(t, a)}
                        onOpenSession={onOpenSession}
                        onOpenFile={openMarkdownFile}
                        ringOf={actions.ringOf}
                        writing={writing?.thread === t.id ? writing : null}
                        onCancel={() => setWriting(null)}
                        onReply={async (text, resolve) => {
                          await actions.reply(pull, { thread: t.id, text, resolve });
                          // You may be writing in another thread by now.
                          setWriting((w) => (w?.thread === t.id ? null : w));
                          setReplied((n) => n + 1);
                        }}
                      />
                    ))}
                  </ul>
                </>
              )}
            </div>
          </Findable>
        </div>
      </WithSidePanel>
      <KeysFooter hints={footOf(shown, { files: hasFiles, comments: current !== undefined }, chips)} />
      {asking && loaded.state === "ready" && (
        <ReReviewSheet
          pull={pull}
          reviewers={pull.reviewers.map((r) => r.name)}
          draft={reReviewDraft(pull.author.id, loaded.threads)}
          post={(text) => actions.askReReview(pull, text)}
          onClose={() => setAsking(false)}
        />
      )}
    </section>
  );
}

const NO_COMMENTS: ReadonlyMap<string, number> = new Map();
type FilesLoading = { state: "loading" } | { state: "ready"; files: FileDiff[] } | { state: "error"; message: string };

/**
 * Your pull request's files, read-only, in the shell every review has: read when the tab first opens and again after a
 * push. The marks are the ones its review keeps. You change code in a fix session, not here.
 */
function YourFiles(props: {
  pull: InboxPull;
  diff: (pull: Ref) => Promise<FileDiff[]>;
  lines: (blob: string) => Promise<string[]>;
  openFile?: ((path: string, line: number | null) => Promise<void>) | undefined;
  split: boolean;
  /** Told whether there are files to go through, for the keys at the foot. */
  onFiles: (any: boolean) => void;
  /** The file a link led to, which it goes to once read; it then says so (`onLed`). */
  ledTo: string | null;
  onLed: () => void;
}) {
  const { pull, diff, lines, openFile, split, onFiles, ledTo, onLed } = props;
  const { organization, repositoryId, id, head } = pull;
  const [loaded, setLoaded] = useState<FilesLoading>({ state: "loading" });
  const [viewedError, setViewedError] = useState<string | null>(null);
  const { viewed, mark } = useViewed(pull, setViewedError);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` is why it reads again.
  useEffect(() => {
    let current = true;
    setLoaded({ state: "loading" });
    diff({ organization, repositoryId, id }).then(
      (list) => current && setLoaded({ state: "ready", files: list }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, organization, repositoryId, id, head]);
  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  useEffect(() => onFiles(files.length > 0), [files, onFiles]);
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
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from Azure DevOps…</p>}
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
      {notThere && (
        <p className="kd-review-error" role="alert">
          {notThere}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <EmptyState scene="calm" line="This pull request changes no files." />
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

/**
 * One reviewer's thread: who started it, where, what they said, and how many replies followed; beside it, Fix in a
 * session and how that fix is going.
 */
function Card(props: {
  thread: PullThread;
  picked: boolean;
  fix: Fix | null;
  /** Claude's next step for this thread (YP5), if it gave one. */
  suggestion: ThreadSuggestion | null;
  /** What the main button does: Claude's step, or Fix in a session without one. */
  main: Act;
  onPick: () => void;
  /** Whether the link you come back to picks its card, as no thread was asked for. */
  picksBack: boolean;
  onAct: (act: Act) => void;
  onOpenSession: (id: string) => void;
  onOpenFile?: OpenFileHandler | undefined;
  ringOf: (session: string) => RingState | null;
  /** The reply box, when open on this card. */
  writing: { pushBack: boolean; text?: string } | null;
  onCancel: () => void;
  onReply: (text: string, resolve: boolean) => Promise<void>;
}) {
  const {
    thread,
    picked,
    fix,
    suggestion,
    main,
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
  // Fix it is Fix in a session with a shorter ask, so a card offers one or the other.
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;
  if (!first) return null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: J, K and N pick a card from the keyboard.
    <li
      id={`kd-yours-thread-${thread.id}`}
      className="kd-yours-card"
      aria-current={picked || undefined}
      aria-label={`${first.author} on ${placeOf(thread)}`}
      onClick={onPick}
      onFocus={(e) => picksBack && e.target.matches("a[data-view-focus]") && onPick()}
    >
      <Avatar name={first.author} avatar={first.avatar} />
      <div className="kd-yours-said">
        <p className="kd-yours-who">
          <b>{first.author}</b>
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
            <span className="kd-yours-place">{placeOf(thread)}</span>
          )}
        </p>
        <CommentMarkdown source={first.text} onOpenFile={onOpenFile} />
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
            onCancel={onCancel}
            onReply={onReply}
          />
        )}
      </div>
      <CardAction picked={picked} fix={fix} main={main} onAct={onAct} onOpenSession={onOpenSession} ringOf={ringOf} />
    </li>
  );
}

/** How the session a card's fix went to is going, from its ring: at work, waiting on you, or done (its turn ended). */
function sessionNote(ring: RingState | null): string {
  if (ring === "working") return "working in a session";
  if (ring === "waiting") return "the session waits on you";
  return "done in session";
}

/** A card's main button (Claude's step, or Fix in a session), and how its fix session is going. */
function CardAction(props: {
  picked: boolean;
  fix: Fix | null;
  main: Act;
  onAct: (act: Act) => void;
  onOpenSession: (id: string) => void;
  ringOf: (session: string) => RingState | null;
}) {
  const { picked, fix, main, onAct, onOpenSession, ringOf } = props;
  return (
    <div className="kd-yours-act">
      {/* One button, as the board draws it: once a fix session runs, it opens that session instead of a second. */}
      <Button
        variant={picked ? "primary" : "secondary"}
        {...(picked ? { kbd: "↵" } : {})}
        disabled={fix?.state === "starting" && (main === "fix" || main === "fixIt")}
        onClick={() => (fix?.state === "started" ? onOpenSession(fix.session) : onAct(main))}
      >
        {ACT_LABEL[main]}
      </Button>
      {fix?.state === "starting" && <span className="kd-yours-note">Checking out the branch…</span>}
      {fix?.state === "started" && <span className="kd-yours-note">{sessionNote(ringOf(fix.session))}</span>}
      {fix?.state === "failed" && (
        <span className="kd-yours-note" role="alert">
          Couldn't start the fix: {fix.error}
        </span>
      )}
    </div>
  );
}

/**
 * Writing a reply in a reviewer's thread: ⌘↵ posts it (Reply, or Push back, which leaves the thread active); Reply and
 * resolve also marks it resolved. Nothing is sent before one of those is pressed; a failure keeps the text.
 */
function ReplyBox(props: {
  thread: number;
  /** Whether its card is the picked one, so the box takes the focus as it opens. */
  focused: boolean;
  pushBack: boolean;
  /** Claude's draft reply (YP5), to edit; empty when there is none. */
  draft: string;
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
  useStays({ replyTo: thread, replyText: text, pushBack });
  // One on its way would come back as unsent and go out twice, or be lost if it is refused.
  useHoldsLinks(() => posting);
  const send = (resolve: boolean) => {
    if (!text.trim() || posting) return;
    setState({ state: "posting" });
    onReply(text, resolve).catch((err: unknown) => {
      late(err);
      setState({ state: "failed", error: errorText(err) });
    });
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: catches Esc and Cmd+Enter across buttons inside the reply box.
    <div
      className="kd-comment kd-review-box"
      onKeyDown={(e) => {
        // The view's own keys (Esc back, N, R, ↵ Fix) must not fire while a reply is being written.
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          send(false);
        }
      }}
    >
      <textarea
        className="kd-review-input"
        aria-label={`${pushBack ? "Push back" : "Reply"} in thread ${thread}`}
        // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to write in it.
        autoFocus={props.focused}
        value={text}
        disabled={posting}
        onChange={(e) => setText(e.target.value)}
      />
      {state.state === "failed" && (
        <p className="kd-yours-note" role="alert">
          {state.error}
        </p>
      )}
      <span className="kd-review-box-actions">
        <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onCancel}>
          Cancel
        </Button>
        {!pushBack && (
          <Button variant="secondary" disabled={!text.trim() || posting} onClick={() => send(true)}>
            Reply and resolve
          </Button>
        )}
        <Button
          variant="primary"
          kbd={modKey(isMac(), "↵")}
          disabled={!text.trim() || posting}
          onClick={() => send(false)}
        >
          {posting ? "Posting…" : pushBack ? "Push back" : "Reply"}
        </Button>
      </span>
    </div>
  );
}

type Pushing = { state: "reading" } | { state: "ready"; fix: FixState | null } | { state: "working" };

/**
 * The fix branch against Azure DevOps (YP4): the commits the fix sessions made, and Push, which sends them only when
 * pressed and never forced. When the PR's branch moved since, Push waits and Bring them in merges the new commits.
 */
function PushFixes(props: { pull: InboxPull; actions: YoursActions; busy: boolean }) {
  const { pull, actions, busy } = props;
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
      {at.state === "working" && <p className="kd-yours-none">Talking to Azure DevOps…</p>}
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
            {pull.source} moved on Azure DevOps: {fix.behind === 1 ? "1 new commit" : `${fix.behind} new commits`}.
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
