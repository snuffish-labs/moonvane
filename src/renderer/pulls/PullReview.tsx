import type {
  Chapter,
  Definitions,
  InboxPull,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
  ThreadStatus,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Comment } from "../../ui/components/Comment.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import { CommentMarkdown, type OpenFileHandler } from "../chat/Markdown.js";
import { isMac, modKey, typing } from "../keys.js";
import { backToCode, goToTop, inCode, isSelecting, land, letGo, useCursor } from "../review/code-field.js";
import {
  commentsByFile,
  type DraftComment,
  lastLine,
  linesOf,
  placeKey,
  type Spot,
  suggestionOf,
} from "../review/comments.js";
import { type FileComments, Quote, SuggestedChange } from "../review/Drafts.js";
import { type FileDiffHandle, ReviewedFile, useFileActs } from "../review/FileDiffView.js";
import { useFileFilter } from "../review/FileFilter.js";
import { articleOf, pathAt } from "../review/file-at.js";
import { generatedLast, isGenerated } from "../review/generated.js";
import { ReviewBody } from "../review/panels.js";
import { selectionKeys } from "../review/ReviewView.js";
import { WithRuler } from "../review/Ruler.js";
import { backToWriting, commentOnSelection } from "../review/range.js";
import type { RulerNote } from "../review/ruler-marks.js";
import { SelectionComment } from "../review/SelectionComment.js";
import { isChanged, isViewed, type Viewed } from "../review/viewed.js";
import type { SessionClient } from "../session/session-client.js";
import { stepTabs } from "../tabs.js";
import { ageOf } from "../window/sessions.js";
import { useAskLines } from "./AskLines.js";
import { Avatar } from "./Avatar.js";
import { type Asked, useAsked } from "./asked.js";
import { ChapterBlock, useChapterInView, useChapters } from "./Chapters.js";
import { ContextRail, useChecks, useRail } from "./ContextRail.js";
import type { Reviewing } from "./count.js";
import { draftsKey, type PullDraft, readDrafts, writeDrafts } from "./drafts.js";
import { useFileOrder } from "./file-order.js";
import { type Place, useGoTo } from "./GoTo.js";
import { IterationsTab } from "./Iterations.js";
import { useListKeys } from "./list-keys.js";
import { useMotions } from "./motions.js";
import { AskSheet, NarrowBar, useNarrowReview, WalkSlot } from "./Narrow.js";
import { OverviewTab } from "./Overview.js";
import { isOpen } from "./open-threads.js";
import { usePeek } from "./Peek.js";
import { FinishReview, PostSheet, type SheetSettle } from "./PostSheet.js";
import { progressOf } from "./progress.js";
import { type Pushed, pushedSince } from "./pushed.js";
import { AskBox, changedOnly, useAskedComments, useAskPlaces, useChanged, useQuestion } from "./ReviewChat.js";
import { inReadOrder } from "./read-order.js";
import { useSuggestions } from "./Suggestions.js";
import { openWithError, placeOf, type ReviewTab, ThreadsTab, useRepoOpener, useSettles, useTabs } from "./Threads.js";
import { ViewedRing } from "./ViewedRing.js";
import { useViewed } from "./viewed.js";
import { Walkthrough } from "./Walkthrough.js";
import { useZen, ZenHead } from "./zen.js";

type Loading<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };
type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** ⇧⌘↵, Finish review's key, opens it; so does ⌘↵, which opened Post before it (Ctrl for ⌘ off the Mac). */
const isPostKey = (e: KeyboardEvent) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.altKey;
/** ⌘B (Ctrl+B off the Mac) hides or shows the walkthrough. */
const isTreeKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
/** ⌘\ (Ctrl+\ off the Mac) hides or shows the context rail. */
// Some layouts (Swedish, German) type \ with ⌥ or ⇧, so with ⌘ held those may come along; the key's place counts too.
const isRailKey = (e: KeyboardEvent) =>
  (e.metaKey || e.ctrlKey) && (e.key === "\\" || (e.code === "Backslash" && !e.altKey && !e.shiftKey));

/** A key alone, not typed in the file list's filter: there V is text, and Esc leaves it as it leaves every text field. */
const isPlain = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e.target));

/** Why Files has no such file, for a link to one. `stale` while it still shows other pushes than those asked for. */
const notShown = (state: string, stale: boolean, range: PushRange | null) => {
  if (state !== "ready" || stale) return "the changes haven't been read";
  return range ? "the pushes shown in Files don't change it" : "this pull request doesn't change it";
};

/** The Files tab with no files to walk (none, or not read): Ask Claude shows on its own. */
const askAlone = (box: ReactNode, tab: string, files: number, state: string) =>
  tab === "files" && files === 0 && state !== "loading" ? box : null;

/** What a suggested change of yours says of where it goes. */
const SUGGESTED_NOTE = "the author can apply it in Azure DevOps";

/** Azure DevOps counts a removed line in the target branch's file, and between two pushes it is an earlier push's. */
const isLost = (spot: { removed?: boolean } | null, range: PushRange | null) =>
  spot?.removed === true && (range?.from ?? 0) > 0;
/** Why such a line takes no comment. */
const REMOVED_BETWEEN =
  "This line was removed between two pushes, so Azure DevOps would put the comment somewhere else. Comment on a line beside it, or show all changes first.";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const NO_CHAPTERS: Chapter[] = [];
/** What Files goes by in Claude's order; null without a read. One kept from before reads had chapters still orders them. */
const suggestedOf = ({ firstRead }: InboxPull) =>
  firstRead?.state === "read" ? (firstRead.read.chapters ?? NO_CHAPTERS) : null;

/** The head each review first opened at in this window: what was pushed after it is new to you. */
const openedAt = new Map<string, string | null>();
function useOpenedAt(key: string, head: string | null): string | null {
  const [opened] = useState(() => {
    const at = openedAt.has(key) ? (openedAt.get(key) ?? null) : head;
    openedAt.set(key, at);
    return at;
  });
  return opened;
}

/** A thread's state as Azure DevOps names it; the resolved ones are the quiet ones. */
const THREAD_STATUS: Record<ThreadStatus, string> = {
  active: "Active",
  pending: "Pending",
  fixed: "Resolved",
  wontFix: "Won't fix",
  closed: "Closed",
  byDesign: "By design",
  unknown: "Unknown",
};

const spotKey = (path: string, line: number, removed: boolean) => `${removed ? "-" : "+"}${line} ${path}`;

/**
 * Where a thread on each shown line goes: the spot of the line it shows under. An unchanged line is on both sides,
 * so a thread on either side of it shows under it; a folded (viewed) file shows no lines, so its threads go above.
 */
function shownSpots(files: FileDiff[], folded: (f: FileDiff) => boolean): Map<string, string> {
  const shown = new Map<string, string>();
  for (const f of files) if (!folded(f)) for (const h of f.hunks) for (const l of h.lines) addLine(shown, f.path, l);
  return shown;
}

function addLine(shown: Map<string, string>, path: string, l: FileDiff["hunks"][number]["lines"][number]) {
  const at = l.kind === "del" ? spotKey(path, l.old ?? 0, true) : spotKey(path, l.new ?? 0, false);
  shown.set(at, at);
  if (l.kind === "context" && l.old) shown.set(spotKey(path, l.old, true), at);
}

const threadSpot = (t: PullThread) => (t.path && t.line ? spotKey(t.path, t.line, t.removed) : null);

/** Where a thread not under a line is: the whole pull request, a file, or a line the diff doesn't show. */
function whereOf(t: PullThread): string | null {
  if (!t.path) return null;
  return t.line ? `${t.path}, line ${t.line}` : t.path;
}

/** Why a draft waits above the files: its line after a push, or its thread not shown. */
function otherDraftWhere(d: PullDraft, head: string | null): string {
  if (d.thread !== undefined) return "Reply in a thread that isn't shown: deleted, or the comments couldn't be read";
  return `${d.path}, ${d.end === undefined ? "line" : "lines"} ${linesOf(d)}${d.head !== head ? " · written before the latest push" : ""}`;
}

/** Where you are, for the status bar: the lines being commented on, while there are several, else the last motion's end. */
const pickedOr = (writing: Spot | null, landed: string | null) =>
  writing?.end === undefined ? landed : `lines ${linesOf(writing)} picked`;

/** Your draft replies in a thread, and the box being written in it (T3b). */
type Replies = {
  drafts: PullDraft[];
  writing: boolean;
  /** The words of the reply being written. */
  text: string;
  onText: (text: string) => void;
  takesFocus: boolean;
  onWrite: (open: boolean) => void;
  onAdd: (text: string) => void;
  onDiscard: (draft: PullDraft) => void;
};

/**
 * Below 960px (board F-Narrow-pr), the threads under lines sit in a sheet at the bottom, one at a time: who, where and
 * what they said, then the whole thread with its replies once opened.
 */
function ThreadSheet(props: {
  narrow: boolean;
  threads: PullThread[];
  thread: (t: PullThread) => ReactNode;
  /** The thread shown, by id; null, or one no longer here, is the first. */
  at: number | null;
  onAt: (thread: number) => void;
  /** Whether the whole thread shows, with its replies. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  const { threads, thread, onAt, open, onOpen, onOpenFile } = props;
  const t = threads.find((x) => x.id === props.at) ?? threads[0];
  if (!props.narrow || !t) return null;
  const first = t.comments[0];
  const n = threads.indexOf(t) + 1;
  // Round the ends, so the buttons never turn off under the focus.
  const step = (by: number) => onAt((threads[(n - 1 + by + threads.length) % threads.length] ?? t).id);
  return (
    <section className="kd-pull-sheet kd-pull-thread-sheet" aria-label="Threads on lines">
      <header className="kd-pull-sheet-head">
        {first && <Avatar name={first.author} avatar={first.avatar} />}
        {first && <b>{first.author}</b>}
        <span className="kd-pull-said-when">{t.line ? `line ${t.line}` : nameOf(t.path ?? "")}</span>
        <button type="button" className="kd-pull-sheet-count" aria-expanded={open} onClick={() => onOpen(!open)}>
          {n} of {threads.length} threads {open ? "▾" : "▴"}
        </button>
      </header>
      {open ? (
        <>
          {thread(t)}
          <span className="kd-pull-sheet-steps">
            <Button variant="quiet" onClick={() => step(-1)}>
              Previous thread
            </Button>
            <Button variant="quiet" onClick={() => step(1)}>
              Next thread
            </Button>
          </span>
        </>
      ) : (
        first && <CommentMarkdown source={first.text} onOpenFile={onOpenFile} />
      )}
    </section>
  );
}

function Thread({
  thread,
  now,
  where,
  before = null,
  replies,
  onOpenFile,
}: {
  thread: PullThread;
  now: number;
  where?: string | null;
  /** The lines the thread is on as the diff shows them, for a suggested change in it; null where they aren't known. */
  before?: string[] | null;
  replies: Replies;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  return (
    // Focusable, so ]t and [t land on it.
    <section className="kd-review-thread kd-pull-thread" aria-label={`Thread ${thread.id}`} tabIndex={-1}>
      {where && <p className="kd-review-thread-where">{where}</p>}
      {thread.comments.map((c, i) => (
        <article key={c.id} className="kd-pull-said">
          <header className="kd-pull-said-head">
            <Avatar name={c.author} avatar={c.avatar} />
            <b>{c.author}</b>
            <span className="kd-pull-said-when">
              in DevOps · {c.published ? ageOf(Math.max(0, now - Date.parse(c.published))) : "—"}
            </span>
            {i === 0 && (
              <span className="kd-pulls-tag" data-status={thread.status}>
                {THREAD_STATUS[thread.status]}
              </span>
            )}
          </header>
          <SaidText text={c.text} before={before} onOpenFile={onOpenFile} />
        </article>
      ))}
      {replies.drafts.map((d) => (
        <Comment key={d.text} author="You" when="draft reply">
          <p className="kd-review-comment">{d.text}</p>
          <span>
            <Button variant="quiet" onClick={() => replies.onDiscard(d)}>
              Discard
            </Button>
          </span>
        </Comment>
      ))}
      {replies.writing ? (
        <ReplyBox thread={thread.id} replies={replies} />
      ) : (
        <span>
          <Button variant="quiet" onClick={() => replies.onWrite(true)}>
            Reply
          </Button>
        </span>
      )}
    </section>
  );
}

/** A teammate's comment, with a suggested change in it as a mini diff, as your own drafts show one (RX17). */
function SaidText(props: { text: string; before: string[] | null; onOpenFile?: OpenFileHandler | undefined }) {
  const suggested = suggestionOf(props.text);
  if (!suggested) return <CommentMarkdown source={props.text} onOpenFile={props.onOpenFile} />;
  return (
    <>
      {suggested.prose && <CommentMarkdown source={suggested.prose} onOpenFile={props.onOpenFile} />}
      <SuggestedChange before={props.before} after={suggested.after} />
    </>
  );
}

/** Writing one reply: ⌘↵ adds it as a draft, Escape drops it. */
function ReplyBox({ thread, replies }: { thread: number; replies: Replies }) {
  const { text } = replies;
  const onCancel = () => replies.onWrite(false);
  const add = () => {
    if (text.trim()) replies.onAdd(text);
  };
  return (
    <div className="kd-comment kd-review-box">
      <textarea
        className="kd-review-input"
        aria-label={`Reply in thread ${thread}`}
        // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to write in it.
        autoFocus={replies.takesFocus}
        value={text}
        onChange={(e) => replies.onText(e.target.value)}
        onKeyDown={(e) => {
          // The review's own keys (Esc back, V, ⌘↵ Post) must not fire while a reply is being written.
          e.stopPropagation();
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            add();
          }
        }}
      />
      <span className="kd-review-box-actions">
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!text.trim()} onClick={add}>
          Add reply
        </Button>
      </span>
    </div>
  );
}

/**
 * Reads `load` again whenever `key` changes, dropping an answer that comes after a newer ask. What it read last stays
 * shown while it reads again, so a refresh doesn't blank the view; `key` in what it returns says which ask it answers.
 */
function useLoad<T>(load: () => Promise<T>, key: string): Loading<T> & { key: string } {
  const [loaded, setLoaded] = useState<Loading<T> & { key: string }>({ state: "loading", key });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names everything `load` reads.
  useEffect(() => {
    let current = true;
    load().then(
      (value) => current && setLoaded({ state: "ready", value, key }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err), key }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return loaded;
}

/** The pushes the diff on screen is of: `range`, or the ones before it while that one is still being read. */
function useShownRange(range: PushRange | null, stale: boolean): PushRange | null {
  const last = useRef(range);
  if (!stale) last.current = range;
  return last.current;
}

/** What V marks: the file the focus is in, else the first not viewed. In the walkthrough it is the row's own key. */
function fileForV(at: Element, files: FileDiff[], isSeen: (f: FileDiff) => boolean) {
  const path = pathAt(at);
  return files.find((f) => f.path === path) ?? files.find((f) => !isSeen(f));
}

/**
 * A teammate's pull request in the review view (plan M3 R4b, T1, T2): its latest iteration's files and diff, read-only,
 * with teammates' threads, and your own draft comments on its lines that only you see until they are posted.
 */
export function PullReview({
  pull,
  now,
  syncedAt,
  diff,
  iterations,
  pushRead,
  claude,
  stopped,
  lines,
  definitions,
  threads,
  post,
  onReviewing,
  readYours,
  readAgain,
  onBack,
  openFile,
  asked = null,
  active = true,
  wrap = false,
}: {
  pull: InboxPull;
  now: number;
  /** When the inbox last synced, ISO: each sync reads the threads again. */
  syncedAt: string;
  /** The bridge's `moonvane.pulls.diff`. */
  diff: (pull: Ref, range?: PushRange) => Promise<FileDiff[]>;
  /** The bridge's `moonvane.pulls.iterations`: the pull request's pushes. */
  iterations: (pull: Ref) => Promise<PullIteration[]>;
  /** The bridge's `moonvane.pulls.pushRead`: Claude's read of a push against another. */
  pushRead: (pull: Ref, range: PushRange) => Promise<PushRead>;
  /** The conversation of the pull request's session, which ⌘L asks in; without a session there is no one to ask. */
  claude?: SessionClient;
  /** The review session isn't running, so it takes no question. */
  stopped?: boolean | undefined;
  /** The bridge's `moonvane.pulls.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.pulls.definitions`, for the peek; without it no name can be looked up. */
  definitions?: ((pull: Ref, name: string, path: string) => Promise<Definitions>) | undefined;
  /** The bridge's `moonvane.pulls.threads`: teammates' comment threads. */
  threads: (pull: Ref) => Promise<PullThread[]>;
  /** The bridge's `moonvane.pulls.post`: your comments and vote to Azure DevOps. */
  post: (pull: Ref, comments: PostComment[], settles: PostSettle[], vote: PostVote) => Promise<PostOutcome>;
  /** Tells the window what is open and how many drafts it has, for its breadcrumb and status bar; null once closed. */
  onReviewing: (r: Reviewing | null) => void;
  /**
   * The bridge's `moonvane.pulls.read`, for your own pull request only: no sync reads it, so the review asks for its
   * first read and chapters (issue 584).
   */
  readYours: ((pull: Ref) => Promise<void>) | undefined;
  /** The bridge's `moonvane.pulls.readAgain`, for a first read that failed. */
  readAgain?: ((pull: Ref) => Promise<void>) | undefined;
  /** Back to the inbox. */
  onBack: () => void;
  /** Optional override for opening a file in Antigravity (otherwise wired from configured repo checkouts). */
  openFile?: (path: string, line: number | null) => Promise<void>;
  /** What the list asked it to show: only what was pushed since your review, or every change. */
  asked?: Asked | null;
  /** False in a review session that isn't the one shown: it takes no window keys, and no focus as it opens. */
  active?: boolean;
  /** Settings › Vim's Wrap at the ends: ]c and the other motions go round the ends of the diffs. */
  wrap?: boolean;
}) {
  const key = draftsKey(pull);
  const { organization, repositoryId, id, head } = pull;
  const openInCheckout = useRepoOpener(`${organization}/${repositoryId}`, openFile);
  const [split, setSplit] = useState(false);
  // ⌘B: the walkthrough hides, so the diffs take its width.
  const [treeHidden, setTreeHidden] = useState(false);
  const opened = useOpenedAt(key, head);
  // Review changes unmounts the button that had focus: take it here, so Esc and V work at once.
  const root = useRef<HTMLElement>(null);
  useFocusOnOpen(root, active);
  const [drafts, setDraftsNow] = useState<PullDraft[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const { viewed, mark } = useViewed(pull, setDraftError);
  const [writing, setWriteSpot] = useState<Spot | null>(null);
  const [replyTo, setReplyTo] = useState<number | null>(null);
  // The reply's words, kept here so they last while its thread moves between its line and the sheet.
  const [replyText, setReplyText] = useState("");
  // Finish review while open, with the vote picked from its ▾, if any.
  const [posting, setPosting] = useState<Posting | null>(null);
  // What has the focus, for the keys the foot lists on Files.
  const [focusOn, setFocusOn] = useFocusOn(root);
  // A draft Finish review's Jump asked for, shown once Files draws it.
  const [jumping, setJumping] = useState<PostComment | PostSettle | null>(null);
  // The review's tab (board PRD-Threads): the files, or every thread in one list.
  const { tab, setTab, show, ask: askClaude } = useTabs(root, goToFile);
  // Below 960px or in a narrow pane (board F-Narrow-pr): the walkthrough and Ask Claude open over the diffs instead of
  // beside them.
  const question = useQuestion();
  const narrow = useNarrowReview(root, askClaude, { asking: question.text !== "", replying: replyTo });
  const zen = useZen(key, narrow.small, active, () => refocus());
  // Show in Files: in a narrow review, the thread comes forward in the sheet too.
  const showThread = (path: string, thread?: number) => {
    narrow.setSheet(thread ?? null);
    show(path);
  };
  // Resolve and Won't fix (plan M3 TT2): kept like your drafts until Post sends them.
  const settling = useSettles(key, setDraftError);
  useEffect(() => {
    try {
      setDraftsNow(readDrafts(key));
    } catch (err) {
      setDraftError(`Couldn't read your drafts: ${errorText(err)}`);
    }
  }, [key]);
  // Where the last motion landed (RX13), such as "change 3 of 9", for the status bar.
  const [landed, setLanded] = useState<string | null>(null);
  const at = pickedOr(writing, landed);
  // Asked once per push: main reads a head only once, and the read shows when the inbox hands over the pull request.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` is why it asks again.
  useEffect(() => {
    readYours?.({ organization, repositoryId, id }).catch((err: unknown) =>
      setDraftError(`Claude couldn't start reading this pull request: ${errorText(err)}`),
    );
  }, [readYours, organization, repositoryId, id, head]);
  // Overview's own section takes the focus there: its keys (J, K, C) are not the review's.
  const overview = () => root.current?.querySelector<HTMLElement>(".kd-overview");
  const focusReview = () => (overview() ?? root.current)?.focus({ preventScroll: true });
  // The box, its buttons and a draft's Discard go away when used; the cursor goes back to its line, or else the
  // review takes the focus, so Esc and V still work.
  const refocus = () => {
    if (overview() || !backToCode(root.current)) focusReview();
  };
  // Keeps the drafts without moving the focus, which stays in Finish review when it removes one.
  const keepDrafts = (next: PullDraft[]) => {
    try {
      writeDrafts(key, next);
    } catch (err) {
      // Shown, and the draft stays on screen so its text can be copied out.
      setDraftError(`Couldn't keep your drafts: ${errorText(err)}`);
    }
    setDraftsNow(next);
  };
  const setDrafts = (next: PullDraft[]) => {
    keepDrafts(next);
    refocus();
  };
  const setWriting = (spot: Spot | null) => {
    if (spot !== null && backToWriting(root.current)) return;
    const lost = isLost(spot, range);
    setRangeError(lost ? REMOVED_BETWEEN : null);
    if (lost) return;
    setWriteSpot(spot);
    if (spot === null) refocus();
  };

  // Read again only when the branch moves, not on every sync that hands over a new copy of the same pull request.
  // The pushes compared in Files (plan M3 IT3), from the Iterations tab's Open in Files; null: every change.
  const [range, setRangeNow] = useState<PushRange | null>(null);
  // What went wrong with the pushes shown, until others are.
  const [rangeError, setRangeError] = useState<string | null>(null);
  const setRange = (r: PushRange | null) => {
    setRangeNow(r);
    setRangeError(null);
  };
  // Overview is about the whole pull request, and its steps' line numbers are the head's: it ends a comparison.
  const openTab = (to: ReviewTab) => {
    if (to === "overview") setRange(null);
    setTab(to);
  };
  const diffKey = `${key}@${head} ${rangeKey(range)}`;
  const loaded = useLoad(() => diff({ organization, repositoryId, id }, ...rangeArgs(range)), diffKey);
  // Until the diff asked for is read, Files shows the one before, which may be of other pushes.
  const stale = loaded.key !== diffKey;
  // What threads and drafts on removed lines go by (`isLost`).
  const shownRange = useShownRange(range, stale);
  const [reads, setReads] = useState(0);
  const pushesKey = `${key}@${head} ${reads}`;
  const pushes = useLoad(() => iterations({ organization, repositoryId, id }), pushesKey);
  // Teammates write between pushes too, so the threads are read again on every sync.
  const talk = useLoad(() => threads({ organization, repositoryId, id }), `${key}@${head} ${syncedAt}`);

  // The same list until the diff or Claude's read changes, so the peek counts a name's uses once.
  const files = useMemo(
    () => (loaded.state === "ready" ? generatedLast(inReadOrder(loaded.value, pull.firstRead)) : []),
    [loaded, pull.firstRead],
  );
  const chapters = pull.firstRead?.state === "read" ? pull.firstRead.read.chapters : null;
  const reading = useChapters(chapters, files, (f) => isViewed(viewed, f), {
    onNarrow: () => order.keepPlace(),
    refocus: () => focusReview(),
  });
  const order = useFileOrder(root, reading.listed, suggestedOf(pull), reading.reading);
  const listed = order.files;
  const filter = useFileFilter(listed);
  const peek = usePeek({
    root,
    pull: { organization, repositoryId, id },
    find: definitions,
    files,
    narrowed: range !== null,
    go: (place) => goTo.to(place),
  });
  const motions = useMotions({
    diffs: () => root.current?.querySelector(".kd-review-diffs") ?? null,
    diff: diffKey,
    onFiles: tab === "files",
    wrap,
    onChapter: (by) => reading.step(by, order.chapters === null, listKeys.toChapter),
    onDefinition: peek.lookUp,
    onLanded: setLanded,
  });
  // In a narrow review there is no room beside the diffs, and the rail isn't shown.
  const rail = useRail(listed, narrow);
  useChapterInView({ chapters, file: rail.current, open: reading.setAt });
  const checks = useChecks(key, setDraftError);
  useEffect(() => {
    if (tab !== "files" || jumping === null) return;
    if (!goToDraft(root.current, jumping, shownRange)) root.current?.focus({ preventScroll: true });
    setJumping(null);
  }, [tab, jumping, shownRange]);
  const openPushes = (r: PushRange | null) => {
    setRange(r);
    reading.narrow(null);
    setTab("files");
  };
  const pushed = pushedSince(readyOr(pushes, []), opened);
  const waitsFor = useAsked({
    asked,
    pushes,
    push: pushesKey,
    readAgain: () => setReads((n) => n + 1),
    boxes: [writing, replyTo],
    show: openPushes,
    onError: setRangeError,
  });
  const [step, setStep] = useStep(pull, pushed);
  const jumpToDraft = (to: PostComment | PostSettle) => {
    setTab("files");
    setJumping(to);
  };
  const diffViews = useRef(new Map<string, FileDiffHandle>());
  const jump = useRef<Place | null>(null);
  // ⌘P: the palette over this pull request. The file it went to stays open and drawn there, even one marked viewed.
  const goTo = useGoTo({
    active,
    tab,
    show: ({ path, line }) => {
      reading.show(path);
      if (line !== null) motions.unfold(path);
      setTab("files");
    },
    go: (place, keep) => goToPlace(root.current, place, keep, diffViews.current.get(place.path), jump),
  });
  const isFolded = (f: FileDiff) => goTo.folded(f.path, isViewed(viewed, f));
  // Only the files shown count: a chapter's files alone after Read this chapter, so what the others hold goes above.
  const shown = shownSpots(listed, isFolded);
  const underOf = (t: PullThread) => {
    const at = isLost(t, shownRange) ? null : threadSpot(t);
    return at === null ? undefined : shown.get(at);
  };
  // Until the diff is read, nobody knows which threads go under a line: none shows, rather than all above then moving.
  const all = talk.state === "ready" && loaded.state !== "loading" ? talk.value : [];
  const above = all.filter((t) => underOf(t) === undefined);
  // A draft shows under its line only on the push it was written on, and while its file is open; else above the files.
  const inlineDraft = (d: PullDraft) =>
    d.thread === undefined &&
    d.head === head &&
    !isLost(d, shownRange) &&
    shown.get(spotKey(d.path, lastLine(d), d.removed)) === spotKey(d.path, lastLine(d), d.removed);
  // A reply shows in its thread; one whose thread isn't shown (deleted in Azure DevOps, or the threads couldn't be
  // read) waits above the files, and Post leaves it out rather than fail on it.
  const strayReply = (d: PullDraft) =>
    d.thread !== undefined && !(talk.state === "ready" && talk.value.some((t) => t.id === d.thread));
  // Post sends the drafts written on this push, since ones from an earlier push may point at other code now, and the
  // replies whose thread is shown, whatever push they were written on.
  const sendable = drafts.filter((d) => (d.thread === undefined ? d.head === head : !strayReply(d)));
  const draftsAbove =
    loaded.state === "loading"
      ? []
      : drafts.filter((d) => (d.thread === undefined && !inlineDraft(d)) || strayReply(d));
  const repliesOf = (t: PullThread): Replies => ({
    drafts: drafts.filter((d) => d.thread === t.id),
    writing: replyTo === t.id,
    text: replyText,
    onText: setReplyText,
    // Not when it is drawn again elsewhere with its words, or in a pane you aren't in.
    takesFocus: active && replyText === "",
    onWrite: (open) => {
      setReplyTo(open ? t.id : null);
      setReplyText("");
      if (!open) refocus();
    },
    onAdd: (text) => {
      setDrafts([...drafts, { path: t.path ?? "", line: t.line ?? 0, removed: t.removed, text, head, thread: t.id }]);
      setReplyTo(null);
    },
    onDiscard: (d) => setDrafts(drafts.filter((x) => x !== d)),
  });
  const changed = useChanged(readyOr(loaded, null), loaded.key === `${key}@${head} ${rangeKey(null)}`);
  const fromChat = useAskedComments(claude).filter((c) => changed?.has(c.path));
  const onGo = changedOnly(files, notShown(loaded.state, stale, range), goTo.to);
  const askLines = useAskLines({
    claude,
    stopped,
    files,
    changed,
    onGo,
    onDraft: (d) => setDrafts([...drafts, { ...d, head }]),
    refocus,
  });
  const suggestions = useSuggestions({
    pull,
    asked: fromChat,
    pullKey: key,
    ready: loaded.state !== "loading",
    isShown: (path, line) => shown.get(spotKey(path, line, false)) === spotKey(path, line, false),
    onAdd: (c) =>
      setDrafts([
        ...drafts,
        { path: c.path, line: c.line, removed: false, text: c.text, head: c.head === undefined ? head : c.head },
      ]),
    onError: setDraftError,
    refocus,
  });
  // A thread on the whole file, or a draft whose lines are an earlier push's, has no place along the file.
  const rulerNotes: RulerNote[] = [
    ...all.flatMap((t) =>
      t.path && t.line ? [{ kind: "thread" as const, path: t.path, line: t.line, removed: t.removed }] : [],
    ),
    ...suggestions.placed.map((c) => ({ kind: "suggestion" as const, path: c.path, line: c.line, removed: false })),
    ...drafts.filter((d) => d.thread === undefined && d.head === head).map((d) => ({ ...d, kind: "draft" as const })),
  ].filter((n) => !isLost(n, shownRange));
  const commentActs = {
    onWrite: setWriting,
    onAdd: (d: DraftComment) => {
      setDrafts([...drafts, { ...d, head }]);
      setWriteSpot(null);
    },
    onDiscard: (d: DraftComment) => setDrafts(drafts.filter((x) => x !== d)),
  };
  const commentsOn = (path: string, on: PullDraft[]): FileComments => ({
    drafts: on,
    writing: writing?.path === path ? writing : null,
    ...commentActs,
    suggestedNote: SUGGESTED_NOTE,
  });
  const openMarkdownFile = openWithError(openInCheckout, setDraftError);
  const notesAt = (spot: Spot, linesAt: (from: number, to: number) => string[] | null) => (
    <>
      {narrow
        .inline(all)
        .filter((t) => underOf(t) === spotKey(spot.path, spot.line, spot.removed))
        .map((t) => (
          <Thread
            key={t.id}
            thread={t}
            now={now}
            before={t.line && !t.removed ? linesAt(t.from ?? t.line, t.line) : null}
            replies={repliesOf(t)}
            onOpenFile={openMarkdownFile}
          />
        ))}
      {suggestions.inline(spot)}
      {askLines.under(spot, linesAt)}
    </>
  );
  /** Whether `notesAt` has something for a line of the file. */
  const hasNotes = (path: string) =>
    askLines.at?.path === path ||
    suggestions.paths.has(path) ||
    narrow.inline(all).some((t) => t.path === path && underOf(t) !== undefined);
  const markAll = (marked: FileDiff[], on: boolean) => {
    mark(marked, on);
    // Marked viewed where the palette went: it folds as any other does.
    for (const f of marked) goTo.leave(f.path);
  };
  const toggle = (f: FileDiff) => markAll([f], !isViewed(viewed, f));

  const acts = useFileActs({
    onToggle: toggle,
    ...commentActs,
    lines: (f) => lines(f.blob ?? ""),
    onRead: rail.onRead,
  });

  const asks = useAskPlaces({
    root,
    claude,
    rail,
    narrow,
    onLines: askLines.open,
    showFiles: zen.leave,
  });
  const suggest = () => {
    order.onFolders(false);
    reading.setAt(reading.at);
  };
  const listKeys = useListKeys(
    root,
    tab === "files",
    () => {
      zen.leave();
      setTreeHidden(false);
      narrow.setWalkOpen(narrow.narrow);
    },
    suggestedOf(pull) && suggest,
    reading.at,
  );
  // V: as in a session's review, the file the focus is in, else the first one not viewed yet. Escape: the inbox.
  const withMod = [
    // Not from a text field, whose box would unmount with what was typed in it.
    {
      is: (e: KeyboardEvent) => isTreeKey(e) && !typing(e.target),
      // Hiding the tree unmounts what had the focus in it; the review keeps it, so its keys still work.
      act: () => {
        setTreeHidden(!treeHidden);
        refocus();
      },
    },
    { is: isPostKey, act: () => setPosting({ vote: null }) },
    { is: isRailKey, act: asks.toggleRail },
    ...asks.keys,
    ...listKeys.keys,
  ];
  const onKeyDown = (e: KeyboardEvent) => {
    const act = withMod.find((k) => k.is(e))?.act;
    if (act) {
      e.preventDefault();
      act();
      return;
    }
    if (!isPlain(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onBack();
      return;
    }
    if (e.key.toLowerCase() !== "v") return;
    e.preventDefault();
    const file = fileForV(e.target as Element, listed, (f) => isViewed(viewed, f));
    if (file) toggle(file);
  };
  // ⇥ and ⇧⇥ step the tabs, but from the code they go to the next control. The tab shown may unmount the element with
  // focus, so the review takes it and Tab keeps stepping.
  const onTabKey = (e: KeyboardEvent) => {
    if (!typing(e.target) && !inCode(e.target) && stepTabs(e, REVIEW_TABS, tab, openTab)) focusReview();
    else onKeyDown(e);
  };

  const mac = isMac();
  // Generated files leave the count (decision 0037): "n of m viewed" counts only the files to read.
  const seen = listed.filter((f) => !isGenerated(f) && isViewed(viewed, f)).length;
  // Overview counts every file in the pull request, even while Files is narrowed to one chapter.
  const totalSeen = progressOf(files, null, viewed, false).seen;
  useReport(onReviewing, {
    id,
    title: pull.title,
    drafts: drafts.length,
    viewed: totalSeen,
    all: toView(loaded, range),
    landed: at,
    zen: zen.on,
  });
  // What has no line in the diff (your other drafts, Claude's other suggestions, threads on the whole pull request):
  // at the top of the diffs, so the walkthrough and the files stay where they are.
  const aboveFiles = (
    <>
      {draftsAbove.length > 0 && (
        <section className="kd-review-conversation" aria-label="Your other drafts">
          {draftsAbove.map((d) => (
            <Comment key={`${d.thread} ${d.path} ${placeKey(d)} ${d.text}`} author="You" when="draft">
              <p className="kd-review-thread-where">{otherDraftWhere(d, head)}</p>
              <Quote part={d.part} />
              <p className="kd-review-comment">{d.text}</p>
              <span>
                <Button variant="quiet" onClick={() => setDrafts(drafts.filter((x) => x !== d))}>
                  Discard
                </Button>
              </span>
            </Comment>
          ))}
        </section>
      )}
      {suggestions.above}
      {above.length > 0 && (
        <section className="kd-review-conversation" aria-label="Conversation">
          {above.map((t) => (
            <Thread
              key={t.id}
              thread={t}
              now={now}
              where={whereOf(t)}
              replies={repliesOf(t)}
              onOpenFile={openMarkdownFile}
            />
          ))}
        </section>
      )}
    </>
  );
  const onZenKey = zen.keys((e) => askLines.onKey(e) || commentOnSelection(e, root.current, setWriting) || onTabKey(e));
  const chapterBlock = (
    <ChapterBlock
      {...{ chapters, files, reading: reading.reading, ticked: checks.ticked, onTick: checks.toggle }}
      openAt={reading.openAt}
      inList={order.chapters !== null}
      file={rail.current}
      isViewed={(f) => isViewed(viewed, f)}
      onRead={(at) => {
        reading.narrow(at);
        if (!narrow.walkOpen) return;
        narrow.setWalkOpen(false);
        refocus();
      }}
    />
  );
  const askBox = <AskBox claude={claude} stopped={stopped} question={question} changed={changed} onGo={onGo} />;
  const walk = (
    <Walkthrough
      pull={pull}
      files={listed}
      filter={filter}
      here={rail.current?.path}
      chapters={order.chapters}
      onFolders={order.onFolders}
      turned={order.turned}
      onTurn={order.onTurn}
      onFoldAll={order.onFoldAll}
      hideViewed={reading.hideViewed}
      onHideViewed={reading.onHideViewed}
      at={reading.openAt}
      onAt={reading.setAt}
      isViewed={(f) => isViewed(viewed, f)}
      isChanged={(f) => isChanged(viewed, f)}
      onToggle={toggle}
      onMarkAll={markAll}
      suggested={suggestions.paths}
      comments={commentsByFile([...all.filter(isOpen), ...drafts])}
      split={split}
      onSplit={setSplit}
      narrowed={narrowedBy(reading.chapter, range, pull.target, () => setRange(null))}
      onPick={(path) => {
        goToFile(root.current, path);
        narrow.setWalkOpen(false);
      }}
      chapter={narrow.narrow && chapterBlock}
      asked={listKeys.asked}
      ask={narrow.wide(asks.atFoot)}
    />
  );
  return (
    <section
      ref={root}
      className="kd-review kd-pull-review"
      aria-label={`Review !${pull.id}`}
      data-view-focus=""
      data-narrow={narrow.narrow || undefined}
      data-room={narrow.room}
      tabIndex={-1}
      onKeyDown={motions.keys(
        peek.keys(
          suggestions.keys(
            // Esc lets a selection go before it leaves zen.
            (e) => letGo(e) || onZenKey(e),
          ),
        ),
      )}
      onFocus={(e) => {
        peek.onFocus();
        setFocusOn(focusOf(e.target));
      }}
      onKeyDownCapture={peek.onKeyDownCapture}
      {...peek.pointer}
    >
      <ZenHead
        zen={zen.on}
        id={id}
        title={pull.title}
        files={readyOr(loaded, null)}
        viewed={viewed}
        chapters={chapters}
        at={reading.at}
        onLeave={zen.toggle}
      />
      {zen.outside(
        <>
          <header className="kd-review-bar kd-pull-head">
            <Button variant="quiet" kbd="Esc" onClick={onBack}>
              Pull requests
            </Button>
            <span className="kd-pull-id">!{pull.id}</span>
            <h2 className="kd-pull-title">{pull.title}</h2>
            <span className="kd-pull-author" title={pull.author.name}>
              <Avatar name={pull.author.name} avatar={pull.author.avatar} />
              <span className="kd-pull-author-name">{pull.author.name}</span>
            </span>
            <HeadEnd
              onOverview={tab === "overview"}
              progress={<Progress loaded={loaded} narrowed={range !== null} chapters={chapters} viewed={viewed} />}
              drafts={sendable.length + settling.settles.length}
              mac={mac}
              onFinish={(vote) => setPosting({ vote })}
            />
          </header>
          <ReviewTabs
            tab={tab}
            onTab={openTab}
            files={files.length}
            threads={countOf(talk)}
            iterations={countOf(pushes)}
          />
        </>,
      )}
      {tab === "iterations" && (
        <PushesTab
          pushes={pushes}
          target={pull.target}
          now={now}
          threads={all}
          changes={(r) => diff({ organization, repositoryId, id }, r)}
          pushRead={(r) => pushRead({ organization, repositoryId, id }, r)}
          onOpen={openPushes}
        />
      )}
      {tab === "overview" && (
        <OverviewTab
          pull={pull}
          files={files}
          viewed={viewed}
          drafts={sendable}
          older={drafts.length - sendable.length}
          now={now}
          step={step}
          onStep={setStep}
          lines={lines}
          commentsOn={(path) =>
            commentsOn(
              path,
              drafts.filter((d) => isOn(d, path, head)),
            )
          }
          mac={mac}
          onShow={(path, line) => goTo.to({ path, line: line ?? null })}
          onJump={jumpToDraft}
          readAgain={readAgain}
          pushed={pushed}
          onNew={openPushes}
          onFinish={() => setPosting({ vote: null })}
        />
      )}
      {tab === "threads" && (
        <ThreadsTab
          threads={all}
          drafts={drafts}
          files={files}
          isLost={(t) => isLost(t, shownRange)}
          pushes={readyOr(pushes, [])}
          pushRead={(r) => pushRead({ organization, repositoryId, id }, r)}
          onReplyWith={(t, text) => repliesOf(t).onAdd(text)}
          now={now}
          me={pull.reviewers.find((r) => r.id === pull.me)?.name ?? null}
          thread={(t) => <Thread thread={t} now={now} replies={repliesOf(t)} onOpenFile={openMarkdownFile} />}
          onReply={(t) => repliesOf(t).onWrite(true)}
          settles={settling.settles}
          onSettle={settling.settle}
          onShow={showThread}
          onOpenFile={openInCheckout}
        />
      )}
      <Notices
        waitsFor={waitsFor}
        rangeError={rangeError}
        talk={talk.state === "error" ? talk.message : null}
        draftError={draftError}
        loaded={loaded}
        empty={files.length === 0}
        onFiles={tab === "files"}
        above={aboveFiles}
      />
      {/* Without files there is no walkthrough to hold Ask Claude, so ⌘L would find nothing to focus. */}
      {askAlone(askBox, tab, files.length, loaded.state)}
      {tab === "files" && files.length > 0 && (
        <>
          <ReviewBody
            files={
              <WalkSlot
                narrow={narrow.narrow}
                open={narrow.walkOpen}
                hidden={treeHidden}
                onClose={() => {
                  narrow.setWalkOpen(false);
                  refocus();
                }}
                onLeave={() => narrow.setWalkOpen(false)}
              >
                {zen.outside(walk)}
              </WalkSlot>
            }
            filesShown={isBeside(narrow.narrow, treeHidden, zen.on)}
            railShown={isBeside(narrow.narrow, rail.file === undefined, zen.on)}
            rail={zen.outside(
              <ContextRail
                file={rail.file}
                ask={asks.inRail(askBox)}
                // The files shown, so every use it lists has a file to go to while Files reads one chapter.
                files={listed}
                firstRead={pull.firstRead}
                threads={all}
                now={now}
                chapter={chapterBlock}
                onGo={(path, line) => goToLine(root.current, path, line)}
                onThread={(id) => goToThread(root.current, id)}
              />,
            )}
          >
            {zen.outside(
              <NarrowBar
                narrow={narrow.narrow}
                seen={seen}
                files={listed.filter((f) => !isGenerated(f)).length}
                onFiles={() => narrow.setWalkOpen(true)}
                onAsk={asks.open}
              />,
            )}
            <WithRuler file={rail.current} notes={rulerNotes} whole={rail.whole}>
              <section
                ref={rail.onShown}
                className="kd-review-diffs"
                aria-label="Diffs"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
                tabIndex={0}
                onScroll={rail.onScroll}
                onFocus={rail.onFocus}
              >
                {aboveFiles}
                {listed.map((f) => {
                  const noted = hasNotes(f.path);
                  const inline = drafts.filter((d) => d.path === f.path && inlineDraft(d));
                  return (
                    <ReviewedFile
                      key={f.path}
                      file={f}
                      views={diffViews}
                      folded={isFolded(f)}
                      viewed={isViewed(viewed, f)}
                      changed={isChanged(viewed, f)}
                      shut={motions.shut.get(f.path)}
                      drafts={inline}
                      writing={writing?.path === f.path ? writing : null}
                      asked={askLines.at?.path === f.path ? askLines.at : null}
                      suggestedNote={SUGGESTED_NOTE}
                      acts={acts}
                      onOpen={openInCheckout}
                      keepDrawn={noted || goTo.at === f.path || inline.length > 0}
                      split={split}
                      // They are other ones at each draw, so only a file that has notes takes them.
                      {...(noted && { notesAt, markAt: suggestions.mark })}
                    />
                  );
                })}
                <SelectionComment onWrite={setWriting} />
              </section>
            </WithRuler>
            <ThreadSheet
              narrow={narrow.narrow}
              threads={all.filter((t) => underOf(t) !== undefined)}
              thread={(t) => <Thread thread={t} now={now} replies={repliesOf(t)} onOpenFile={openMarkdownFile} />}
              at={narrow.sheet}
              onAt={narrow.setSheet}
              open={narrow.sheetOpen}
              onOpen={narrow.setSheetOpen}
              onOpenFile={openMarkdownFile}
            />
          </ReviewBody>
          <AskSheet
            open={asks.inSheet}
            onClose={() => {
              narrow.setAskOpen(false);
              refocus();
            }}
          >
            {askBox}
          </AskSheet>
          <Tally left={suggestions.left} drafts={drafts.length} />
        </>
      )}
      {peek.view}
      {goTo.palette({ files, chapters, current: rail.current, lines })}
      <PostFoot
        active={active}
        pull={pull}
        drafts={drafts}
        sendable={sendable}
        posting={posting}
        setPosting={setPosting}
        post={(comments, settles, vote) => post({ organization, repositoryId, id }, comments, settles, vote)}
        setDrafts={setDrafts}
        keepDrafts={keepDrafts}
        settles={settling.settles.map((s) => ({ ...s, where: whereSettled(all, s) }))}
        onSettled={(gone) => settling.set(settling.settles.filter((s) => !gone.some((g) => g.thread === s.thread)))}
        onJump={(to) => {
          setPosting(null);
          jumpToDraft(to);
        }}
        refocus={refocus}
        keys={keysOf(
          tab,
          { chapters: chapters !== null, stepped: steppedIn(pull), ask: claude !== undefined },
          focusOn,
          mac,
          zen.on,
        )}
      />
    </section>
  );
}

/**
 * What the review says above its tab: what couldn't be read, and on Files the notes with no file while there are no
 * files. The Threads tab lists those itself.
 */
function Notices(props: {
  /** What the changes asked for wait for, in words. */
  waitsFor: string | null;
  rangeError: string | null;
  talk: string | null;
  draftError: string | null;
  loaded: Loading<FileDiff[]>;
  empty: boolean;
  /** Whether the Files tab is shown. */
  onFiles: boolean;
  above: ReactNode;
}) {
  const { waitsFor, rangeError, talk, draftError, loaded, empty, onFiles, above } = props;
  return (
    <>
      {waitsFor && (
        <p className="kd-review-note" role="status">
          {waitsFor}
        </p>
      )}
      {rangeError && (
        <p className="kd-review-error" role="alert">
          {rangeError}
        </p>
      )}
      {talk !== null && (
        <p className="kd-review-error" role="alert">
          Couldn't read the comments: {talk}
        </p>
      )}
      {draftError && (
        <p className="kd-review-error" role="alert">
          {draftError}
        </p>
      )}
      {/* The diffs' scroll, so a long conversation scrolls under the tabs instead of squeezing them. */}
      {empty && onFiles && <div className="kd-review-diffs">{above}</div>}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from Azure DevOps…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && empty && <p className="kd-review-note">This pull request changes no files.</p>}
    </>
  );
}

/** Where a thread Post settles is, for the sheet: as the Threads tab names it, or its id when it isn't shown. */
function whereSettled(threads: PullThread[], s: PostSettle): string {
  const t = threads.find((x) => x.id === s.thread);
  return t ? placeOf(t.path, t.line) : `thread ${s.thread}`;
}

/**
 * The walkthrough's open step (plan WO3), kept while another tab is shown; a new push has other steps. Until you go to
 * one, it is the first about what was pushed since you looked, else the first.
 */
function useStep(pull: InboxPull, pushed: Pushed | null): [number, (at: number) => void] {
  const { head } = pull;
  const [step, setStep] = useState<{ head: string | null; at: number } | null>(null);
  const steps = (pull.firstRead?.state === "read" && pull.firstRead.read.walk?.steps) || [];
  const first = Math.max(
    0,
    steps.findIndex((s) => pushed?.paths.has(s.path)),
  );
  return [step?.head === head ? step.at : first, (at) => setStep({ head, at })];
}

/** Whether a draft is a comment on this file as this push has it. */
const isOn = (d: PullDraft, path: string, head: string | null) =>
  d.path === path && d.thread === undefined && d.head === head;

/** What Overview steps through: the walkthrough, the files while Claude hasn't read them, or nothing. */
type Stepped = "steps" | "files" | "failed" | null;
function steppedIn(pull: InboxPull): Stepped {
  if (pull.firstRead?.state === "failed") return "failed";
  if (pull.firstRead?.state !== "read") return "files";
  return pull.firstRead.read.walk && "steps";
}

/** The keys the Overview tab answers to (board PRD-Overview). */
const overviewKeys = (mac: boolean, stepped: Stepped): [string, string][] => [
  ...(stepped
    ? ([
        ["J K", stepped === "steps" ? "step" : "file"],
        ["↵", "Files"],
        ...(stepped === "steps" ? ([["C", "comment"]] satisfies [string, string][]) : []),
        ["S", "start"],
        ...(stepped === "failed" ? ([["R", "read again"]] satisfies [string, string][]) : []),
      ] satisfies [string, string][])
    : ([["↵", "riskiest file"]] satisfies [string, string][])),
  [modKey(mac, "↵", true), "finish review"],
  ["Esc", "pull requests"],
];

/** The keys the Iterations tab answers to (board PRD-Iterations). */
const ITERATION_KEYS: [string, string][] = [
  ["J K", "move"],
  ["F", "from"],
  ["T", "to"],
  ["↵", "Files"],
  ["A", "all changes"],
  ["Esc", "pull requests"],
];

/** The keys the foot lists for the tab shown. */
function keysOf(
  tab: ReviewTab,
  has: { chapters: boolean; stepped: Stepped; ask: boolean },
  focus: FocusOn,
  mac: boolean,
  zen: boolean,
): [string, string][] {
  const keys = keysIn(tab, has, focus, mac);
  // In zen mode Esc leaves zen before it leaves the review.
  return zen ? keys.map(([k, what]) => [k, k === "Esc" ? "leave zen" : what]) : keys;
}

function keysIn(
  tab: ReviewTab,
  has: { chapters: boolean; stepped: Stepped; ask: boolean },
  focus: FocusOn,
  mac: boolean,
): [string, string][] {
  if (tab === "overview") return overviewKeys(mac, has.stepped);
  if (tab === "threads") return threadKeys(mac);
  return tab === "iterations" ? ITERATION_KEYS : keysFor(has, focus, mac);
}

/** The keys the Threads tab answers to (board PRD-Threads). */
const threadKeys = (mac: boolean): [string, string][] => [
  ["J K", "move"],
  ["[ ]", "filter"],
  ["↵", "Files"],
  ["R", "reply"],
  ["X", "resolve"],
  [modKey(mac, "↵", true), "finish review"],
  ["Esc", "pull requests"],
];

/** Tells `onReviewing` what the open review says of itself, each time that changes, and null once it closes. */
function useReport(
  onReviewing: (r: Reviewing | null) => void,
  r: Omit<Reviewing, "files"> & { viewed: number; all: number | null },
): void {
  const { id, title, drafts, viewed, all, landed, zen } = r;
  useEffect(() => {
    onReviewing({ id, title, drafts, files: all === null ? null : { viewed, all }, landed, zen });
  }, [onReviewing, id, title, drafts, viewed, all, landed, zen]);
  useEffect(() => () => onReviewing(null), [onReviewing]);
}

/** How many files there are to view, which only the whole diff says; generated files don't count. */
const toView = (read: Loading<FileDiff[]>, range: PushRange | null) =>
  read.state === "ready" && range === null ? read.value.filter((f) => !isGenerated(f)).length : null;

/**
 * Gives a review the focus as it opens, if the window's keys act on it and the focus is nowhere in particular: a review
 * session's opens when a sync ends, which may be while you type in a sheet. Later the window moves the focus.
 */
export function useFocusOnOpen(root: RefObject<HTMLElement | null>, active: boolean): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens.
  useEffect(() => {
    const at = document.activeElement;
    if (active && (at === null || at.contains(root.current))) root.current?.focus();
  }, []);
}

/** What a read holds, or `none` until it is read (or when it can't be). */
const readyOr = <T,>(read: Loading<T>, none: T) => (read.state === "ready" ? read.value : none);
/**
 * The header's end: how far you are, and Finish review. Overview says how far in its right column, where the one
 * primary action is until no file is `left`.
 */
function HeadEnd(props: {
  onOverview: boolean;
  progress: ReactNode;
  drafts: number;
  mac: boolean;
  onFinish: (vote: PostVote | null) => void;
}) {
  const { onOverview, progress, ...finish } = props;
  return (
    <>
      {!onOverview && progress}
      <FinishReview {...finish} variant={onOverview ? "secondary" : "primary"} />
    </>
  );
}

/** How far through the review you are (plan RX9), in the header: a ring filled by the share of files viewed, in words. */
function Progress(props: {
  loaded: Loading<FileDiff[]>;
  narrowed: boolean;
  chapters: Chapter[] | null;
  viewed: Viewed;
}) {
  const { loaded, narrowed, chapters, viewed } = props;
  if (loaded.state !== "ready") return null;
  const { seen, files, minutes } = progressOf(loaded.value, chapters, viewed, narrowed);
  return (
    <span className="kd-pull-progress">
      <ViewedRing seen={seen} files={files} />
      {seen} of {files} viewed{minutes && ` · ~${minutes.left} min left`}
    </span>
  );
}

/** How many a read holds, once it is read. */
const countOf = (read: Loading<unknown[]>) => (read.state === "ready" ? read.value.length : null);
/** The diff's range argument: none for every change. */
const rangeArgs = (range: PushRange | null): [] | [PushRange] => (range ? [range] : []);
const rangeKey = (range: PushRange | null) => (range ? `${range.from}-${range.to}` : "all");

/** Whether a panel stands beside the diffs: there is room, it isn't `hidden`, and zen mode is off. */
const isBeside = (narrow: boolean, hidden: boolean, zen: boolean) => !narrow && !hidden && !zen;

/**
 * What narrowed the files in the walkthrough: the chapter being read, else "Iteration 1 → 2" while Files shows two
 * pushes compared, with the way back to every change.
 */
function narrowedBy(
  chapter: { label: string; onAll: () => void } | null,
  range: PushRange | null,
  target: string,
  onAll: () => void,
) {
  if (chapter || !range) return chapter;
  return { label: `Iteration ${range.from === 0 ? target : range.from} → ${range.to}`, onAll };
}

/** The Iterations tab once the pushes are read; until then, or when they can't be, it says so. */
function PushesTab(props: Omit<Parameters<typeof IterationsTab>[0], "pushes"> & { pushes: Loading<PullIteration[]> }) {
  const { pushes, ...rest } = props;
  if (pushes.state === "loading") return <p className="kd-review-note">Reading the pushes from Azure DevOps…</p>;
  if (pushes.state === "error")
    return (
      <p className="kd-review-error" role="alert">
        Couldn't read the pushes: {pushes.message}
      </p>
    );
  return <IterationsTab pushes={pushes.value} {...rest} />;
}

/** The review's tabs in the order they show, which ⇥ and ⇧⇥ step through. */
const REVIEW_TABS: readonly ReviewTab[] = ["overview", "files", "threads", "iterations"];

/** The review's tabs (boards PRD-Threads and PRD-Iterations), each with how many it holds once they are read. */
function ReviewTabs(props: {
  tab: ReviewTab;
  onTab: (tab: ReviewTab) => void;
  files: number;
  threads: number | null;
  iterations: number | null;
}) {
  const { tab, onTab, files, threads, iterations } = props;
  return (
    <div className="kd-pull-tabs" role="tablist" aria-label="Review">
      <button type="button" role="tab" aria-selected={tab === "overview"} onClick={() => onTab("overview")}>
        Overview
      </button>
      <button type="button" role="tab" aria-selected={tab === "files"} onClick={() => onTab("files")}>
        Files · {files}
      </button>
      <button type="button" role="tab" aria-selected={tab === "threads"} onClick={() => onTab("threads")}>
        Threads{threads === null ? "" : ` · ${threads}`}
      </button>
      <button type="button" role="tab" aria-selected={tab === "iterations"} onClick={() => onTab("iterations")}>
        Iterations{iterations === null ? "" : ` · ${iterations}`}
      </button>
      <Kbd keys="⇥" />
    </div>
  );
}

/** Brings a file of the diffs into view and gives it the focus, so V marks it. */
/** The review `root`, not the page, is searched: other review sessions stay in the page, hidden or beside this one. */
function goToFile(root: HTMLElement | null, path: string) {
  const file = articleOf(root, path);
  if (file) goToTop(file);
}

/** A use from the context rail: its line, when its file draws it (not viewed, near enough to be drawn), else the file. */
function goToLine(root: HTMLElement | null, path: string, line: number) {
  goToFile(root, path);
  const file = articleOf(root, path);
  const row = lineIn(file, line);
  if (row) land(row);
}

/** The row of a line of `file` that takes a comment: of its lines now, or with `removed`, of those it lost. */
const lineIn = (file: HTMLElement | undefined, line: number, removed = false) =>
  file?.querySelector<HTMLElement>(`.kd-review-row[data-side="${removed ? "old" : "new"}"][data-at="${line}"]`);

/**
 * Where the palette went: the line, which takes the focus so the review's keys go on from there, else the file's
 * top. A line the diff hides is gone to from there, once its file's `view` has opened the gap; the top is where the
 * file says so if it can't. With `keep` the palette stays open and keeps the focus.
 */
function goToPlace(
  root: HTMLElement | null,
  going: Place,
  keep: boolean,
  view: FileDiffHandle | undefined,
  jump: RefObject<Place | null>,
) {
  const { path, line } = going;
  jump.current = going;
  const file = articleOf(root, path);
  const arrive = (row: HTMLElement) => {
    if (keep) row.scrollIntoView?.({ block: "center" });
    else land(row);
  };
  const row = line === null ? null : lineIn(file, line);
  if (row) {
    arrive(row);
    return;
  }
  if (line === null && file && !keep) {
    goToTop(file);
    return;
  }
  // The file itself holds the focus while its line is read, which says that the focus hasn't moved on.
  file?.scrollIntoView?.({ block: "start" });
  if (!keep) file?.focus({ preventScroll: true });
  // Reading the file can take a while: by then the focus may have moved on, or ⌘P gone elsewhere.
  const stayed = () => (keep ? jump.current === going : file?.contains(document.activeElement));
  if (line !== null) view?.goTo(line, (opened) => stayed() && arrive(opened));
}

/** A thread's card in the context rail: the thread, under its line or above the files, wherever it is drawn. */
function goToThread(root: HTMLElement | null, id: number) {
  const thread = threadCard(root, id);
  thread?.scrollIntoView?.({ block: "center" });
  thread?.querySelector("button")?.focus({ preventScroll: true });
}

const threadCard = (root: HTMLElement | null, id: number) =>
  root?.querySelector<HTMLElement>(`.kd-pull-thread[aria-label="Thread ${id}"]`);

/**
 * Brings a draft from Finish review into view (Jump): a reply or a thread state at its thread, a comment at its line
 * with its file focused, so V marks it. One that waits above the files shows there. False when there is nothing to show.
 */
function goToDraft(root: HTMLElement | null, to: PostComment | PostSettle, range: PushRange | null): boolean {
  const thread = to.thread === undefined ? undefined : threadCard(root, to.thread);
  if (thread || !("path" in to)) {
    thread?.scrollIntoView?.({ block: "center" });
    return false;
  }
  const file = articleOf(root, to.path);
  const line = isLost(to, range) ? null : lineIn(file, lastLine(to), to.removed);
  // A comment whose line isn't drawn (its file viewed, or outside the chapter or pushes shown) waits in Your other
  // drafts; a thread not under a shown line is drawn above the files, so the lookup above finds it there.
  const other = root?.querySelector<HTMLElement>('[aria-label="Your other drafts"]');
  if (line) land(line);
  else {
    (other ?? file)?.scrollIntoView?.({ block: "start" });
    file?.focus({ preventScroll: true });
  }
  return file !== undefined;
}

/** Where the focus is on Files, which picks the keys the foot lists (board V-PR, RX6). */
type FocusOn = "suggestion" | "line" | "selection" | "files" | "diffs";

function focusOf(target: EventTarget): FocusOn {
  if (!(target instanceof Element) || typing(target)) return "diffs";
  if (target.closest("[data-suggestion]")) return "suggestion";
  if (inCode(target)) return "line";
  return target.closest(".kd-pull-walk") ? "files" : "diffs";
}

function useFocusOn(root: RefObject<HTMLElement | null>): [FocusOn, (on: FocusOn) => void] {
  const selecting = useCursor(isSelecting);
  const [on, setOn] = useState<FocusOn>("diffs");
  // A card that A or X took away leaves the focus on the page, and no focus event says so: checked after each draw.
  useEffect(() => {
    if (on !== "diffs" && !root.current?.contains(document.activeElement)) setOn("diffs");
  });
  return [selecting && on === "line" ? "selection" : on, setOn];
}

const ALL_KEYS: [string, string] = ["?", "all keys"];

/** At most six keys for what has the focus on Files, ending with `?`, whose sheet lists them all. */
function keysFor(has: { chapters: boolean; ask: boolean }, focus: FocusOn, mac: boolean): [string, string][] {
  const ask: [string, string][] = has.ask ? [[modKey(mac, "L"), "ask Claude"]] : [];
  const keys: Record<FocusOn, [string, string][]> = {
    suggestion: [
      ["A", "add"],
      ["E", "edit"],
      ["X", "discard"],
      ["N", "next"],
    ],
    selection: selectionKeys(mac),
    line: [
      ["↵", "comment on the line"],
      ["⇧+arrows", "select"],
      ["N", "next suggestion"],
      ["]c", "next change"],
      ["V", "viewed"],
    ],
    files: [
      ["↑ ↓", "move"],
      ["↵", "open"],
      ["V", "viewed"],
      [modKey(mac, "P"), "go to file"],
      ...(has.chapters ? [["⇧C", "chapters"] as [string, string]] : []),
    ],
    diffs: [
      ["V", "viewed"],
      ["N", "next suggestion"],
      ...ask,
      [modKey(mac, "↵", true), "finish review"],
      ["Esc", "pull requests"],
    ],
  };
  return focus === "selection" ? keys.selection : [...keys[focus], ALL_KEYS];
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Under the diffs (board V-PR): how many of Claude's suggestions are left, and what your review holds so far. */
function Tally({ left, drafts }: { left: number; drafts: number }) {
  return (
    <p className="kd-pull-tally">
      {left > 0 && (
        <span className="kd-pull-tally-left">
          <Spark size={12} />
          Claude has {left} {left === 1 ? "suggestion" : "suggestions"} in this PR · <b>N</b> next suggestion
        </span>
      )}
      <span className="kd-pull-tally-yours">
        Your review: {drafts} {drafts === 1 ? "comment" : "comments"} drafted
      </span>
    </p>
  );
}

/** Finish review while open, with the vote picked from its ▾, if any. */
type Posting = { vote: PostVote | null };

/** The review's foot: the keys it answers to, and Finish review while open. */
function PostFoot({
  active,
  keys,
  settles,
  onSettled,
  pull,
  drafts,
  sendable,
  posting,
  setPosting,
  post,
  setDrafts,
  keepDrafts,
  onJump,
  refocus,
}: {
  /** Whether the review shows with the window's keys: Finish review covers the window, so it waits until it does. */
  active: boolean;
  pull: InboxPull;
  drafts: PullDraft[];
  /** The drafts Post sends; the rest wait in Your other drafts. */
  sendable: PullDraft[];
  posting: Posting | null;
  setPosting: (open: Posting | null) => void;
  post: (comments: PostComment[], settles: PostSettle[], vote: PostVote) => Promise<PostOutcome>;
  setDrafts: (next: PullDraft[]) => void;
  /** Keeps the drafts without taking the focus out of the sheet. */
  keepDrafts: (next: PullDraft[]) => void;
  onJump: (to: PostComment | PostSettle) => void;
  refocus: () => void;
  keys: [string, string][];
  /** The thread states Post sends, and what to do with the ones that went. */
  settles: SheetSettle[];
  onSettled: (gone: SheetSettle[]) => void;
}) {
  return (
    <>
      {/* Board V-PR: the keys this view answers to, at its foot. */}
      <footer className="kd-review-foot kd-pull-keys">
        {keys.map(([keys, what]) => (
          <span key={what}>
            {keys} {what}
          </span>
        ))}
      </footer>
      {active && posting && (
        <PostSheet
          pull={pull}
          picked={posting.vote}
          comments={sendable}
          settles={settles}
          older={drafts.length - sendable.length}
          post={post}
          onPosted={(gone, settled) => {
            setDrafts(drafts.filter((d) => !gone.includes(d)));
            if (settled.length > 0) onSettled(settled);
          }}
          onJump={onJump}
          onRemove={(d) => keepDrafts(drafts.filter((x) => x !== d))}
          onRemoveSettle={(s) => onSettled([s])}
          onClose={() => {
            setPosting(null);
            refocus();
          }}
        />
      )}
    </>
  );
}
