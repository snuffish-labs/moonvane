import {
  type Chapter,
  type Definitions,
  type InboxPull,
  isShown,
  type PostAt,
  type PostComment,
  type PostOutcome,
  type PostSettle,
  type PullIteration,
  type PullThread,
  type PushRange,
  type PushRead,
  type Step,
  type ThreadStatus,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { hostOfKey } from "@moonvane/pulls/protocol";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../ui/components/Button.js";
import { Comment } from "../../ui/components/Comment.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { Spark } from "../../ui/components/Spark.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { CommentMarkdown, type OpenFileHandler } from "../chat/Markdown.js";
import { ageOf } from "../clock.js";
import { inCode, isSelecting, letGo, reveal, useCursor } from "../code/code-field.js";
import { articleOf } from "../code/file-at.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { isMac, modKey, typing } from "../keys.js";
import { fieldIn, useWritingBox } from "../markdown/Box.js";
import { Avatar } from "../parts/Avatar.js";
import { Picture } from "../parts/Picture.js";
import { useAskLines } from "../review/ask-lines.js";
import { useSplit } from "../review/code-look.js";
import {
  codeOf,
  commentsByFile,
  type DraftComment,
  lastLine,
  linesOf,
  placeKey,
  type Spot,
  suggestionOf,
} from "../review/comments.js";
import { Diffs, type Place, rowAt, useDiffs } from "../review/Diffs.js";
import {
  CommentText,
  DraftEditing,
  DraftLook,
  DraftMenu,
  EditableDraft,
  type FileComments,
  Quote,
  SuggestedChange,
} from "../review/Drafts.js";
import { useFileFilter } from "../review/FileFilter.js";
import { generatedLast, isGenerated } from "../review/generated.js";
import { ReviewBody } from "../review/panels.js";
import { selectionKeys } from "../review/ReviewView.js";
import { backToWriting, commentOnSelection } from "../review/range.js";
import type { RulerNote } from "../review/ruler-marks.js";
import { lineWords, Said } from "../review/Said.js";
import { LayoutPick, ListSlot, NarrowBar } from "../review/shell.js";
import { isChanged, isViewed, type Viewed } from "../review/viewed.js";
import { ZenMap } from "../review/ZenStage.js";
import { useZen, type ZenKeys } from "../review/zen.js";
import type { SessionClient } from "../session/session-client.js";
import { stepTabs } from "../tabs.js";
import { isApplied, maybeApplied, saidKey } from "./applied.js";
import { type Asked, tabFor, useAsked } from "./asked.js";
import { hasSoFar } from "./by-claude.js";
import { ChapterBlock, useChapterInView, useChapters } from "./Chapters.js";
import { ContextRail, useChecks, useRail } from "./ContextRail.js";
import type { Reviewing } from "./count.js";
import {
  draftsKey,
  type PullDraft,
  readDrafts,
  readUnsure,
  readVoted,
  signed,
  writeDrafts,
  writeUnsure,
  writeVoted,
} from "./drafts.js";
import { useDraftEdits } from "./edit-draft.js";
import { useFileOrder } from "./file-order.js";
import { isOlder, linesWord, pushesToFollow, type Stand, standOf } from "./follow.js";
import { useGoTo } from "./GoTo.js";
import { hostOf, numberOf, onGitHub } from "./host.js";
import { IterationsTab } from "./Iterations.js";
import { useReadPush } from "./late-push.js";
import { backToWords, useHoldsLinks, useLeft, useStays } from "./left.js";
import { threadWith, useGoesOn } from "./linked-place.js";
import { useListKeys } from "./list-keys.js";
import { useMotions } from "./motions.js";
import { AskSheet, useNarrowReview } from "./Narrow.js";
import { keyOf } from "./next.js";
import { OverviewTab } from "./Overview.js";
import { isOpen } from "./open-threads.js";
import { usePeek } from "./Peek.js";
import { FinishReview, PostSheet, type SheetSettle, type Vote } from "./PostSheet.js";
import { progressOf } from "./progress.js";
import { type Pushed, pushedSince, stepsInFiles, stepsInLines } from "./pushed.js";
import {
  AskBox,
  askUnder,
  changedOnly,
  useAskedComments,
  useAskPlaces,
  useChanged,
  useQuestion,
} from "./ReviewChat.js";
import { ReviewsBeside, ReviewsButton } from "./ReviewsPanel.js";
import { inReadOrder } from "./read-order.js";
import { useSuggestions } from "./Suggestions.js";
import { openWithError, placeOf, type ReviewTab, ThreadsTab, useRepoOpener, useSettles, useTabs } from "./Threads.js";
import { arrowTab } from "./tab-keys.js";
import { useFindings, useReported } from "./use-findings.js";
import { useReviewsPanel } from "./use-reviews-panel.js";
import { ViewedRing } from "./ViewedRing.js";
import { useViewed } from "./viewed.js";
import { Walkthrough } from "./Walkthrough.js";
import { inClaudeRead, WhatClaudeRead } from "./WhatClaudeRead.js";
import { ZenBelow } from "./ZenBelow.js";

export type Loading<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };
type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** A key alone, not typed in the file list's filter: there V is text, and Esc leaves it as it leaves every text field. */
/** ⇧⌘↵, Finish review's key, opens it; so does ⌘↵, which opened Post before it (Ctrl for ⌘ off the Mac). */
const isPostKey = (e: KeyboardEvent) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.altKey;
const isPlain = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e.target));

/** Why Files has no such file, for a link to one. `stale` while it still shows other pushes than those asked for. */
const notShown = (state: string, stale: boolean, range: PushRange | null) => {
  if (state !== "ready" || stale) return "the changes haven't been read";
  return range ? "the pushes shown in Files don't change it" : "this pull request doesn't change it";
};

/** The Files tab with files to walk. */
const walksFiles = (tab: string, files: number) => tab === "files" && files > 0;

/** The Files tab with no files to walk (none, or not read): Ask Claude shows on its own. */
const askAlone = (box: ReactNode, tab: string, files: number, state: string) =>
  tab === "files" && files === 0 && state !== "loading" ? box : null;

/** What a suggested change of yours says of where it goes. */
const suggestedNote = (pull: InboxPull) =>
  `the author can apply it ${onGitHub(pull) ? "on GitHub" : "in Azure DevOps"}`;

/** The host counts a removed line in the target branch's file, and between two pushes it is an earlier push's. */
const isLost = (spot: { removed?: boolean } | null, range: PushRange | null) =>
  spot?.removed === true && (range?.from ?? 0) > 0;
/** Why such a line takes no comment. */
const removedBetween = (pull: InboxPull) =>
  `This line was removed between two pushes, so ${hostOf(pull)} would put the comment somewhere else. Comment on a line beside it, or show all changes first.`;

const NO_CHAPTERS: Chapter[] = [];
/** What Files goes by in Claude's order; null without a read. One kept from before reads had chapters still orders them. */
const suggestedOf = ({ firstRead }: InboxPull) => {
  const read = hasSoFar(firstRead);
  return read && (read.chapters ?? NO_CHAPTERS);
};

const chaptersOf = (pull: InboxPull) => hasSoFar(pull.firstRead)?.chapters ?? null;
const readOf = ({ firstRead }: InboxPull) => (firstRead?.state === "read" ? firstRead.read : null);

/** The key of Read again for a chapter Claude couldn't read, while Files shows that button. */
function readAgainKey(mac: boolean, tab: ReviewTab, root: RefObject<HTMLElement | null>) {
  const button = () =>
    root.current?.querySelector<HTMLButtonElement>(".kd-pull-rail-chapter [data-read-again]") ?? null;
  return {
    is: (e: KeyboardEvent) =>
      tab === "files" && isKey(e.nativeEvent, "pull.reply", mac) && !typing(e.target) && button() !== null,
    act: () => button()?.click(),
  };
}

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

/** A thread's state as its host names it; the resolved ones are the quiet ones. */
const THREAD_STATUS: Record<ThreadStatus, string> = {
  active: "Active",
  pending: "Pending",
  fixed: "Resolved",
  wontFix: "Won't fix",
  closed: "Closed",
  byDesign: "By design",
  comment: "Comment",
  unknown: "Unknown",
};

const spotKey = (path: string, line: number, removed: boolean) => `${removed ? "-" : "+"}${line} ${path}`;

/** Where a thread on a line goes: the spot of the line it shows under, or undefined when that line isn't shown. */
type Shown = (path: string, line: number, removed: boolean) => string | undefined;

/** The spots of a file's lines, read once: a review draws at each key, and a large one has tens of thousands of lines. */
const spotsRead = new WeakMap<FileDiff, Map<string, string>>();

function spotsOf(file: FileDiff): Map<string, string> {
  const known = spotsRead.get(file);
  if (known) return known;
  const spots = new Map<string, string>();
  for (const h of file.hunks) for (const l of h.lines) addLine(spots, file.path, l);
  spotsRead.set(file, spots);
  return spots;
}

/**
 * Where threads go in `files`. An unchanged line is on both sides, so a thread on either side of it shows under it; a
 * folded (viewed) file shows no lines, so its threads go above.
 */
function shownSpots(files: FileDiff[], folded: (f: FileDiff) => boolean): Shown {
  const open = files.filter((f) => !folded(f));
  return (path, line, removed) => {
    const spot = spotKey(path, line, removed);
    // A file that became a link is two with one path: the old one deleted, the new one added.
    return open
      .filter((f) => f.path === path)
      .map((f) => spotsOf(f).get(spot))
      .findLast((at) => at !== undefined);
  };
}

function addLine(shown: Map<string, string>, path: string, l: FileDiff["hunks"][number]["lines"][number]) {
  const at = l.kind === "del" ? spotKey(path, l.old ?? 0, true) : spotKey(path, l.new ?? 0, false);
  shown.set(at, at);
  if (l.kind === "context" && l.old) shown.set(spotKey(path, l.old, true), at);
}

/** Where a thread not under a line is: the whole pull request, a file, or a line the diff doesn't show. */
function whereOf(t: PullThread): string | null {
  if (!t.path) return null;
  return t.line ? `${t.path}, line ${t.line}` : t.path;
}

/** Where a draft above the files is, and why it waits there: its line after a push, or its thread not shown. */
function OtherDraftWhere({ draft, stand }: { draft: PullDraft; stand: Stand }) {
  if (draft.thread !== undefined)
    return "Reply in a thread that isn't shown: deleted, or the comments couldn't be read";
  const on = stand.state === "here" ? stand.shown : draft;
  return (
    <>
      {on.path}, {linesWord(on)} {linesOf(on)}
      {stand.state === "here" && stand.was !== null && ` · was ${stand.was}`}
      {stand.state === "waits" && (
        <>
          {" · "}
          <span className="kd-post-changed">{stand.why}</span>
        </>
      )}
    </>
  );
}

/** Where a comment on a changed line goes: main puts it on the version it was written on, or in the review's text. */
function changedGoes(pull: InboxPull): string {
  if (onGitHub(pull)) return "Goes in the review's own text, with the file and line.";
  const who = pull.group === "yours" ? "others see" : `${pull.author.name} sees`;
  return `Goes on the version you read, so ${who} what it was about.`;
}

/** Your drafts that stand under no line, each with why, the code it was written on and what you can do with it. */
function OtherDrafts(props: {
  drafts: PullDraft[];
  stand: (d: PullDraft) => Stand;
  pull: InboxPull;
  /** Shows a line in Files; undefined where Files doesn't have it. */
  onShow: (stand: Stand) => (() => void) | undefined;
  onDiscard: (d: PullDraft) => void;
}) {
  const { drafts, stand, pull, onShow, onDiscard } = props;
  if (drafts.length === 0) return null;
  return (
    <section className="kd-review-conversation" aria-label="Your other drafts">
      {drafts.map((d) => {
        const at = stand(d);
        const show = onShow(at);
        // A suggested change says itself what it was written on.
        const code = at.state === "waits" && !suggestionOf(d.text) ? codeOf(d) : null;
        return (
          <DraftMenu
            key={`${d.thread} ${d.path} ${placeKey(d)} ${d.text}`}
            className="kd-draft-menu"
            draft={d}
            onDiscard={() => onDiscard(d)}
            also={show ? [{ label: "Show the line now", onSelect: show }] : []}
          >
            <Comment author="You" when="draft">
              <p className="kd-review-thread-where">
                <OtherDraftWhere draft={d} stand={at} />
              </p>
              {code === null ? <Quote part={d.part} /> : <pre className="kd-draft-was">{code}</pre>}
              <EditableDraft
                draft={d}
                acts={(edit) => (
                  <span className="kd-draft-acts">
                    {edit}
                    {show && (
                      <Button variant="quiet" onClick={show}>
                        Show the line now
                      </Button>
                    )}
                    <Button variant="quiet" onClick={() => onDiscard(d)}>
                      Discard
                    </Button>
                  </span>
                )}
              >
                <CommentText text={d.text} before={d.before ?? null} note={suggestedNote(pull)} />
                {at.state === "waits" && at.changed && <p className="kd-draft-note">{changedGoes(pull)}</p>}
              </EditableDraft>
            </Comment>
          </DraftMenu>
        );
      })}
    </section>
  );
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
        first && <CommentMarkdown source={first.text} onOpenFile={onOpenFile} picture={Picture} />
      )}
    </section>
  );
}

function Thread({
  thread,
  host,
  now,
  where,
  before = null,
  applied,
  replies,
  replyKey = false,
  said = false,
  onOpenFile,
}: {
  thread: PullThread;
  /** Where the pull request is: "GitHub" or "Azure DevOps". */
  host: string;
  now: number;
  where?: string | null;
  /** The lines the thread is on as the diff shows them, for a suggested change in it; null where they aren't known. */
  before?: string[] | null;
  /** The comments whose suggested change the author has applied, by `saidKey`. */
  applied: ReadonlySet<string>;
  replies: Replies;
  replyKey?: boolean;
  /** Under the change in zen mode (board ZM-change). */
  said?: boolean;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  const chips = useKeys();
  if (said) return <SaidThread {...{ thread, before, applied, replies, onOpenFile }} />;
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
              {host === "GitHub" ? "on GitHub" : "in DevOps"} ·{" "}
              {c.published ? ageOf(Math.max(0, now - Date.parse(c.published))) : "—"}
            </span>
            {i === 0 && (
              <span className="kd-pulls-tag" data-status={thread.status}>
                {THREAD_STATUS[thread.status]}
              </span>
            )}
          </header>
          <SaidText text={c.text} before={before} applied={applied.has(saidKey(thread, c))} onOpenFile={onOpenFile} />
        </article>
      ))}
      {replies.drafts.map((d) => (
        <DraftMenu key={d.text} className="kd-draft-menu" draft={d} onDiscard={() => replies.onDiscard(d)}>
          <Comment author="You" when="draft reply">
            <EditableDraft
              draft={d}
              acts={(edit) => (
                <span className="kd-draft-acts">
                  {edit}
                  <Button variant="quiet" onClick={() => replies.onDiscard(d)}>
                    Discard
                  </Button>
                </span>
              )}
            >
              <CommentMarkdown source={d.text} />
            </EditableDraft>
          </Comment>
        </DraftMenu>
      ))}
      {replies.writing ? (
        <ReplyBox thread={thread.id} replies={replies} />
      ) : (
        <span>
          <Button
            variant="quiet"
            {...(replyKey ? { kbd: chips("pull.reply") } : {})}
            onClick={() => replies.onWrite(true)}
          >
            Reply
          </Button>
        </span>
      )}
    </section>
  );
}

/**
 * A thread under the change in zen mode (board ZM-change): its line at its first comment and who answered at the others.
 * What it is in Azure DevOps shows only once it isn't active, and R replies to it.
 */
function SaidThread(props: {
  thread: PullThread;
  before: string[] | null;
  applied: ReadonlySet<string>;
  replies: Replies;
  onOpenFile: OpenFileHandler | undefined;
}) {
  const { thread, before, applied, replies, onOpenFile } = props;
  const chips = useKeys();
  const { line, from, removed } = thread;
  const at = line && { removed, ...(from && from !== line ? { line: from, end: line } : { line }) };
  return (
    <section className="kd-pull-thread kd-zen-said" aria-label={`Thread ${thread.id}`} tabIndex={-1}>
      {thread.comments.map((c, i) => (
        <Said
          key={c.id}
          who={<Avatar name={c.author} avatar={c.avatar} />}
          at={
            i === 0 && at ? (
              <>
                {lineWords(at)}
                <span className="kd-sr-only">, {c.author}</span>
              </>
            ) : (
              c.author
            )
          }
        >
          <SaidText text={c.text} before={before} applied={applied.has(saidKey(thread, c))} onOpenFile={onOpenFile} />
          {i === 0 && thread.status !== "active" && (
            <span className="kd-pulls-tag" data-status={thread.status}>
              {THREAD_STATUS[thread.status]}
            </span>
          )}
        </Said>
      ))}
      {replies.drafts.map((d) => (
        <DraftMenu key={d.text} className="kd-draft-menu" draft={d} onDiscard={() => replies.onDiscard(d)}>
          <Said at="You">
            <EditableDraft
              draft={d}
              acts={(edit) => (
                <p className="kd-draft-note">
                  Draft reply, only you see it {edit}{" "}
                  <Button variant="quiet" onClick={() => replies.onDiscard(d)}>
                    Discard
                  </Button>
                </p>
              )}
            >
              <CommentMarkdown source={d.text} />
            </EditableDraft>
          </Said>
        </DraftMenu>
      ))}
      <Said at={null}>
        {replies.writing ? (
          <ReplyBox thread={thread.id} replies={replies} />
        ) : (
          <Button data-reply variant="secondary" kbd={chips("pull.reply")} onClick={() => replies.onWrite(true)}>
            Reply
          </Button>
        )}
      </Said>
    </section>
  );
}

/** R in zen mode replies to the thread the focus is in, else to the first one under the change; whether there is one. */
function replyInZen(e: KeyboardEvent, root: HTMLElement | null): boolean {
  if (!isKey(e.nativeEvent, "pull.reply") || typing(e.target)) return false;
  const shown = ".kd-review-file:not([hidden]) .kd-review-hunk:not([hidden]) .kd-pull-thread";
  const thread = (e.target as Element).closest(".kd-pull-thread") ?? root?.querySelector(shown);
  const reply = thread?.querySelector<HTMLElement>("[data-reply]");
  if (!reply) return false;
  e.preventDefault();
  reply.click();
  return true;
}

/** A teammate's comment, with a suggested change in it as a mini diff, as your own drafts show one (RX17). */
function SaidText(props: {
  text: string;
  before: string[] | null;
  applied: boolean;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  const { before, applied } = props;
  const suggested = suggestionOf(props.text);
  if (!suggested) return <CommentMarkdown source={props.text} onOpenFile={props.onOpenFile} picture={Picture} />;
  // The lines the comment is on are read from the code as it is now, so they can already be what it asks for.
  const isSame = applied || before?.join("\n") === suggested.after.join("\n");
  return (
    <>
      {suggested.prose && <CommentMarkdown source={suggested.prose} onOpenFile={props.onOpenFile} picture={Picture} />}
      <SuggestedChange before={isSame ? null : before} after={suggested.after} applied={applied} />
    </>
  );
}

const drawn = (words: string) => <CommentMarkdown source={words} />;

/** Writing one reply: ⌘↵ adds it as a draft, Escape drops it. */
function ReplyBox({ thread, replies }: { thread: number; replies: Replies }) {
  const { text } = replies;
  const onCancel = () => replies.onWrite(false);
  const add = () => {
    if (text.trim()) replies.onAdd(text);
  };
  const { written, markdownSwitch, onKeyDown } = useWritingBox({
    ...{ value: text, onChange: replies.onText, label: `Reply in thread ${thread}`, quiet: !replies.takesFocus },
    ...{ onSend: add, onLeave: onCancel },
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: catches Esc and Cmd+Enter across buttons inside the reply box.
    <div className="kd-comment kd-review-box" onKeyDown={onKeyDown}>
      {written}
      <span className="kd-review-box-actions">
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!text.trim()} onClick={add}>
          Add reply
        </Button>
        {markdownSwitch}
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

/** Tabs about the whole pull request, whose line numbers are the head's: opening one ends a comparison. */
const OF_THE_WHOLE: readonly ReviewTab[] = ["overview", "findings"];

/** The commit at the end of `range`, or the `latest` one for every change; undefined when the pushes don't have it. */
const headOf = (range: PushRange | null, pushes: PullIteration[], latest: string | null) =>
  range ? pushes.find((p) => p.id === range.to)?.head : latest;

/** What the diff on screen is of: `asked`, or what was asked before it while that one is still being read. */
function useShown<T>(asked: T, stale: boolean): T {
  const last = useRef(asked);
  if (!stale) last.current = asked;
  return last.current;
}

/** Whether anything is written on the pull request that ⌘F has to look through, also what has no mark on the ruler. */
const anyNotes = (
  rulerNotes: readonly RulerNote[],
  all: readonly PullThread[],
  drafts: readonly PullDraft[],
  suggested: ReadonlySet<string>,
) => rulerNotes.length > 0 || all.length > 0 || drafts.length > 0 || suggested.size > 0;
/** How many files there are to read: generated ones leave the count (decision 0037). */
const nonGeneratedCount = (files: readonly FileDiff[]) => files.filter((f) => !isGenerated(f)).length;
/** On Files a lost focus comes back to the review; each other tab takes it itself. */
const viewFocusOf = (tab: ReviewTab) => (tab === "files" ? { "data-view-focus": "" } : {});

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
  post: (pull: Ref, comments: PostComment[], settles: PostSettle[], vote: Vote, at: PostAt) => Promise<PostOutcome>;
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
  const host = hostOf(pull);
  const openInCheckout = useRepoOpener(`${organization}/${repositoryId}`, openFile);
  const [split, setSplit] = useSplit();
  // The walkthrough hides, so the diffs take its width.
  const [treeHidden, setTreeHidden] = useState(false);
  const opened = useOpenedAt(key, head);
  // Review changes unmounts the button that had focus: take it here, so Esc and V work at once.
  const root = useRef<HTMLElement>(null);
  useFocusOnOpen(root, active);
  const [drafts, setDraftsNow] = useState<PullDraft[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const { viewed, mark } = useViewed(pull, setDraftError);
  const [writing, setWriteSpot] = useState<Spot | null>(null);
  const left = useLeft();
  const [replyTo, setReplyTo] = useState(left.replyTo);
  // The reply's words, kept here so they last while its thread moves between its line and the sheet.
  const [replyText, setReplyText] = useState(left.replyText);
  // Finish review while open, with the vote picked from its ▾, if any.
  const [posting, setPosting] = useState<Posting | null>(null);
  const [unsure, setUnsure] = useState<string | null>(null);
  const [voted, setVoted] = useState(false);
  // What has the focus, for the keys the foot lists on Files.
  const [focusOn, setFocusOn] = useFocusOn(root);
  // A draft Finish review's Jump asked for, shown once Files draws it.
  const [jumping, setJumping] = useState<PullDraft | PostSettle | null>(null);
  // The review's tab: Overview first, unless what was asked for is in Files.
  const { tab: askedTab, setTab, ask: askClaude } = useTabs(root, tabFor(asked, left.tab));
  const reported = useReported(pull, askedTab);
  const { found, tabs, tab } = reported;
  useHoldsLinks(() => backToWords(root.current));
  // Below 960px or in a narrow pane (board F-Narrow-pr): the walkthrough and Ask Claude open over the diffs instead of
  // beside them.
  const question = useQuestion(left.question);
  const narrow = useNarrowReview(root, askClaude, { asking: question.text !== "", replying: replyTo });
  // Show in Files, which throws why Files can't: in a narrow review, the thread comes forward in the sheet too.
  const showThread = (path: string, thread?: number) => {
    onGo(path, null);
    narrow.setSheet(thread ?? null);
  };
  // Resolve and Won't fix (plan M3 TT2): kept like your drafts until Post sends them.
  const settling = useSettles(key, pull.me, setDraftError);
  useEffect(() => {
    try {
      setDraftsNow(readDrafts(key));
      setUnsure(readUnsure(key));
      setVoted(readVoted(key));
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
  // Overview's text and the Threads tab take the focus there: their keys (J, K, C, R, X) are not the review's.
  const ownKeys = () =>
    root.current?.querySelector<HTMLElement>(
      '.kd-overview-text, [aria-label="Threads tab"], [aria-label="Findings tab"]',
    );
  const focusReview = () => (ownKeys() ?? root.current)?.focus({ preventScroll: true });
  // The box, its buttons and a draft's Discard go away when used; the cursor goes back to its line, or else the
  // review takes the focus, so Esc and V still work.
  const refocus = () => {
    if (ownKeys()) focusReview();
    else diffs.refocus(root.current);
  };
  // Keeps the drafts without moving the focus, which stays in Finish review when it removes one.
  const keepDrafts = (all: PullDraft[]) => {
    const next = signed(drafts, all, pull.me);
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
    setRangeError(lost ? removedBetween(pull) : null);
    if (lost) return;
    setWriteSpot(spot);
    if (spot === null) refocus();
  };

  // Read again only when the branch moves, not on every sync that hands over a new copy of the same pull request.
  // The pushes compared in Files (plan M3 IT3), from the Iterations tab's Open in Files; null: every change.
  const [range, setRangeNow] = useState(left.range);
  useStays({ replyTo, replyText, tab, question, range });
  // What went wrong with the pushes shown, until others are.
  const [rangeError, setRangeError] = useState<string | null>(null);
  const setRange = (r: PushRange | null) => {
    setRangeNow(r);
    setRangeError(null);
  };
  const openTab = (to: ReviewTab): void => {
    if (OF_THE_WHOLE.includes(to)) setRange(null);
    setTab(to);
    reviews.makeWay();
  };
  const diffKeyOf = (r: PushRange | null) => `${key}@${head} ${rangeKey(r)}`;
  const diffKey = diffKeyOf(range);
  const loaded = useLoad(() => diff({ organization, repositoryId, id }, ...rangeArgs(range)), diffKey);
  // Until the diff asked for is read, Files shows the one before, which may be of other pushes.
  const stale = loaded.key !== diffKey;
  // What threads and drafts on removed lines go by (`isLost`).
  const shownRange = useShown(range, stale);
  const latestShown = useShown(head, stale);
  const [reads, setReads] = useState(0);
  const pushesKey = `${key}@${head} ${reads}`;
  const pushes = useLoad(() => iterations({ organization, repositoryId, id }), pushesKey);
  // The commit whose lines Files shows, which a comment written there is on; undefined until the pushes tell.
  const shownHead = headOf(shownRange, readyOr(pushes, []), latestShown);
  const follow = useFollow({
    key,
    drafts,
    head: shownHead,
    pushes: pushes.key === pushesKey ? pushes : { state: "loading" },
    host,
    diff: (r) => diff({ organization, repositoryId, id }, r),
  });
  // Teammates write between pushes too, so the threads are read again on every sync.
  const [talkReads, setTalkReads] = useState(0);
  const talkKey = `${key}@${head} ${syncedAt} ${talkReads}`;
  const talk = useLoad(() => threads({ organization, repositoryId, id }), talkKey);
  // The thread a link is to, until Threads shows it.
  const [ledTo, setLedTo] = useState<number | null>(null);

  // The same list until the diff or Claude's read changes, so the peek counts a name's uses once.
  const files = useMemo(
    () => (loaded.state === "ready" ? generatedLast(inReadOrder(loaded.value, pull.firstRead)) : []),
    [loaded, pull.firstRead],
  );
  const inFiles = { range, files, viewed, onFiles: tab === "files", active, state: loaded.state, stale };
  useReadPush(pull, pushes, inFiles, setDraftError);
  const chapters = chaptersOf(pull);
  const reading = useChapters(chapters, files, (f) => isViewed(viewed, f), {
    onNarrow: () => order.keepPlace(),
    refocus: () => focusReview(),
  });
  const order = useFileOrder(root, reading.listed, suggestedOf(pull), reading.reading);
  const listed = order.files;
  const suggested = order.chapters && chapters;
  const zen = useZen({
    key,
    root,
    narrow: narrow.small,
    active,
    onFiles: tab === "files",
    toFiles: () => setTab("files"),
    only: () => {
      // Iterations has only what is new read, where something is.
      if (tab === "iterations" && pushed) openPushes(pushed.range);
      if (tab !== "threads") return null;
      const places = all
        .filter(isOpen)
        .flatMap((t) => (t.path && t.line ? [{ path: t.path, line: t.line, removed: t.removed }] : []));
      if (places.length === 0) return null;
      // They stand in every file, not only in the chapter or the pushes Files was at.
      openPushes(null);
      return { places, diff: diffKeyOf(null) };
    },
    diff: loaded.key,
    range: rangeKey(shownRange),
    files: listed,
    chapters: suggested,
    oneChapter: reading.reading !== null,
    read: readOf(pull),
    viewed,
    // Between two pushes only some of its changes show.
    onRead: (f) => shownRange === null && markAll([f], true),
    onLeave: (to) => goTo.to(to),
  });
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
    onChapter: (by) => zen.chapter(by) ?? reading.step(by, order.chapters === null, listKeys.toChapter),
    onDefinition: peek.lookUp,
    onLanded: setLanded,
  });
  // In a narrow review there is no room beside the diffs, and the rail isn't shown.
  const diffs = useDiffs(listed, viewed);
  const current = diffs.inView.file;
  const reviews = useReviewsPanel({ pull, reports: reported.reports, now, onTab: openTab, zen, narrow });
  // The Reviews panel stands in the context rail's place.
  const rail = useRail(current, reviews.room);
  useChapterInView({ chapters, file: current, open: reading.setAt });
  const checks = useChecks(key, setDraftError);
  useEffect(() => {
    if (tab !== "files" || jumping === null) return;
    const stand = "path" in jumping ? follow.stand(jumping) : null;
    // Where it stands isn't known yet.
    if (stand?.state === "reading") return;
    const to = stand?.state === "here" ? stand.shown : jumping;
    if (!goToDraft(root.current, to, diffs, shownRange, stand?.state === "waits"))
      root.current?.focus({ preventScroll: true });
    setJumping(null);
  }, [tab, jumping, diffs, shownRange, follow]);
  const openPushes = (r: PushRange | null, to: ReviewTab = "files") => {
    setRange(r);
    reading.narrow(null);
    setTab(to);
  };
  const pushed = pushedSince(readyOr(pushes, []), opened);
  const waitsFor = useAsked({
    asked,
    pushes,
    push: pushesKey,
    readAgain: () => setReads((n) => n + 1),
    boxes: [writing, replyTo],
    show: (r) => openPushes(r, tabFor(asked)),
    onError: setRangeError,
  });
  const since = useChangedSteps(pull, pushed, (r) => diff({ organization, repositoryId, id }, r));
  const [step, setStep] = useStep(pull, since.changed);
  const jumpToDraft = (to: PullDraft | PostSettle) => {
    zen.show(draftPlace(to, all, (t) => underOf(t) !== undefined, shownInline));
    setTab("files");
    setJumping(to);
  };
  // ⌘P: the palette over this pull request. The file it went to stays open and drawn there, even one marked viewed.
  const goTo = useGoTo({
    active,
    tab,
    show: (place) => {
      const { path, line } = place;
      zen.show(place, files);
      reading.show(path);
      if (line !== null) motions.unfold(path);
      setTab("files");
    },
    go: diffs.go,
  });
  const isFolded = (f: FileDiff) =>
    !zen.onThere && goTo.folded(f.path, isViewed(viewed, f)) && !diffs.held(f.path, writing);
  // Only the files shown count: a chapter's files alone after Read this chapter, so what the others hold goes above.
  const shown = shownSpots(listed, isFolded);
  const underOf = (t: PullThread) => {
    if (isLost(t, shownRange) || !t.path || !t.line) return undefined;
    return shown(t.path, t.line, t.removed);
  };
  // Until the diff is read, nobody knows which threads go under a line: none shows, rather than all above then moving.
  const all = talk.state === "ready" && loaded.state !== "loading" ? talk.value : [];
  const above = all.filter((t) => underOf(t) === undefined);
  const applied = useApplied({
    key: `${key}@${head}`,
    threads: all,
    pushes: readyOr(pushes, []),
    diff: (r) => diff({ organization, repositoryId, id }, ...rangeArgs(r)),
  });
  // A draft shows under its line where that is now, while its file is open; else above the files.
  const shownInline = (draft: PullDraft): PullDraft | null => {
    const stand = follow.stand(draft);
    if (draft.thread !== undefined || stand.state !== "here") return null;
    const d = stand.shown;
    const spot = spotKey(d.path, lastLine(d), d.removed);
    return !isLost(d, shownRange) && shown(d.path, lastLine(d), d.removed) === spot ? d : null;
  };
  const inlineDrafts = drafts.flatMap((d) => shownInline(d) ?? []);
  // A reply shows in its thread; one whose thread isn't shown (deleted in Azure DevOps, or the threads couldn't be
  // read) waits above the files, and Post leaves it out rather than fail on it.
  const strayReply = (d: PullDraft) =>
    d.thread !== undefined && !(talk.state === "ready" && talk.value.some((t) => t.id === d.thread));
  // One written on an earlier push goes too: Finish review says where its line is now before it is sent.
  const sendable = drafts.filter((d) => !strayReply(d));
  const edits = useDraftEdits({ drafts, follow, keep: keepDrafts, refocus });
  // One being edited stays in sight while a push is read, so what you type isn't lost.
  const isPlacing = (d: PullDraft) => follow.stand(d).state === "reading" && edits.textOf(d) === null;
  const draftsAbove =
    loaded.state === "loading"
      ? []
      : drafts.filter((d) => (d.thread === undefined ? !isPlacing(d) && !shownInline(d) : strayReply(d)));
  /** Takes a draft away with `keep`. A finding it was added from is left again, so the review doesn't lose it. */
  const remove = (d: PullDraft, keep: (next: PullDraft[]) => void) => {
    keep(drafts.filter((x) => x !== d));
    if (d.finding !== undefined) suggestions.leave(d.finding);
  };
  const discard = (d: DraftComment) => remove(follow.origin(d), setDrafts);
  // Finish review lists what is on screen, so the words being changed are kept first.
  const finish = (vote: Vote | null) => {
    edits.save();
    setPosting({ vote });
  };
  const repliesOf = (t: PullThread): Replies => ({
    drafts: drafts.filter((d) => d.thread === t.id),
    writing: replyTo === t.id,
    text: replyText,
    onText: setReplyText,
    // Not when it is drawn again elsewhere with its words, or in a pane you aren't in.
    takesFocus: active && replyText === "",
    onWrite: (open) => {
      // One is written at a time: one with words in it, here or in another thread, takes the focus rather than lose them.
      if (open && replyText.trim() && backToReply(root.current, replyTo)) return;
      setReplyTo(open ? t.id : null);
      setReplyText("");
      if (!open) refocus();
    },
    onAdd: (text) => {
      setDrafts([...drafts, { path: t.path ?? "", line: t.line ?? 0, removed: t.removed, text, head, thread: t.id }]);
      setReplyTo(null);
    },
    onDiscard: discard,
  });
  const whole = useWhole(loaded, loaded.key === diffKeyOf(null));
  const changed = useChanged(readyOr(loaded, null), loaded.key === diffKeyOf(null));
  const fromChat = useAskedComments(claude).filter((c) => changed?.has(c.path));
  const onGo = changedOnly(files, notShown(loaded.state, stale, range), goTo.to);
  const goesOn = useGoesOn({
    asked,
    boxes: [writing, replyTo],
    threads: {
      state: talk.state,
      stale: talk.key !== talkKey,
      has: (thread) => threadWith(pull, readyOr(talk, []), thread) !== undefined,
      readAgain: () => setTalkReads((n) => n + 1),
    },
    onThread: (thread) => {
      setTab("threads");
      setLedTo(threadWith(pull, readyOr(talk, []), thread)?.id ?? thread);
    },
    files: { state: loaded.state, stale, range },
    onEveryChange: () => openPushes(null),
    onFile: (path) => onGo(path, null),
    onError: setRangeError,
  });
  /** Keeps a comment with the commit whose lines Files shows, which can be an earlier push's; whether it could. */
  const addDraft = (d: DraftComment): boolean => {
    if (shownHead === undefined) {
      setRangeError("Couldn't add the comment: the push it is on hasn't been read yet. Try again in a moment.");
      return false;
    }
    setDrafts([...drafts, { ...d, head: shownHead }]);
    return true;
  };
  const askLines = useAskLines({
    files,
    box: askUnder({ claude, stopped, changed, onGo }),
    key: "pull.ask",
    onDraft: (d) => addDraft(d),
    refocus,
  });
  const suggestions = useSuggestions({
    pull,
    asked: fromChat,
    found,
    pullKey: key,
    ready: loaded.state !== "loading",
    isShown: (path, line) => shown(path, line, false) === spotKey(path, line, false),
    onAdd: ({ path, line, text, head: its = head }, finding) =>
      setDrafts([...drafts, { path, line, removed: false, text, head: its, ...(finding && { finding }) }]),
    onError: setDraftError,
    refocus,
  });
  const findings = useFindings({
    ...{ pull, reported, suggestions, root, now },
    diff: { state: loaded.state, stale, files },
    goTo: goTo.to,
    closeList: () => narrow.setWalkOpen(false),
    onTab: openTab,
  });
  // A thread on the whole file, or a draft whose lines are an earlier push's, has no place along the file.
  const rulerNotes: RulerNote[] = [
    ...all.flatMap((t) =>
      t.path && t.line ? [{ kind: "thread" as const, path: t.path, line: t.line, removed: t.removed }] : [],
    ),
    ...suggestions.placed.map((c) => ({ kind: "suggestion" as const, path: c.path, line: c.line, removed: false })),
    ...drafts.flatMap((d) => {
      const stand = follow.stand(d);
      return d.thread === undefined && stand.state === "here" ? [{ ...stand.shown, kind: "draft" as const }] : [];
    }),
  ].filter((n) => !isLost(n, shownRange));
  const commentActs = {
    onWrite: setWriting,
    onAdd: (d: DraftComment) => {
      if (addDraft(d)) setWriteSpot(null);
    },
    onDiscard: discard,
  };
  const commentsOn = (path: string, on: PullDraft[]): FileComments => ({
    drafts: on,
    writing: writing?.path === path ? writing : null,
    ...commentActs,
    suggestedNote: suggestedNote(pull),
    quotesPart: onGitHub(pull),
  });
  const openMarkdownFile = openWithError(openInCheckout, setDraftError);
  const notesAt = (spot: Spot, linesAt: (from: number, to: number) => string[] | null, said: boolean) => (
    <>
      {narrow
        .inline(all)
        .filter((t) => underOf(t) === spotKey(spot.path, spot.line, spot.removed))
        .map((t) => (
          <Thread
            key={t.id}
            thread={t}
            host={host}
            now={now}
            before={t.line && !t.removed ? linesAt(t.from ?? t.line, t.line) : null}
            said={said}
            applied={applied.keys}
            replies={repliesOf(t)}
            onOpenFile={openMarkdownFile}
          />
        ))}
      {suggestions.inline(spot, said)}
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
  const toggle = (f: FileDiff) => {
    if (isViewed(viewed, f)) zen.keep(f);
    markAll([f], !isViewed(viewed, f));
  };

  const asks = useAskPlaces({
    root,
    claude,
    rail,
    narrow,
    onLines: askLines.open,
    change: zen.lines,
    showFiles: zen.leave,
    inPanel: reviews.isShown,
  });
  const onFolders = (folders: boolean) => {
    findings.hideList();
    order.onFolders(folders);
  };
  const suggest = () => {
    onFolders(false);
    reading.setAt(reading.at);
  };
  const mac = isMac();
  const chips = useKeys(mac);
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
  const withMod = [
    // Not from a text field, whose box would unmount with what was typed in it.
    {
      is: (e: KeyboardEvent) => isKey(e.nativeEvent, "review.tree", mac) && !typing(e.target),
      // Hiding the tree unmounts what had the focus in it; the review keeps it, so its keys still work.
      act: () => {
        setTreeHidden(!treeHidden);
        refocus();
      },
    },
    readAgainKey(mac, tab, root),
    { is: isPostKey, act: () => finish(null) },
    ...reviews.keys(mac, asks.toggleRail),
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
    if (isPlain(e) && e.key === "Escape") {
      e.preventDefault();
      onBack();
      return;
    }
    if (typing(e.target) || !isKey(e.nativeEvent, "review.viewed", mac)) return;
    e.preventDefault();
    const file = zen.fileForV(() => diffs.fileForV(e.target as Element));
    if (file) toggle(file);
  };
  // ⇥ and ⇧⇥ step the tabs, but from the code they go to the next control. The tab shown may unmount the element with
  // focus, so the review itself takes it and Tab keeps stepping.
  const onTabKey = (e: KeyboardEvent) => {
    if (!typing(e.target) && !inCode(e.target) && stepTabs(e, tabs, tab, openTab))
      root.current?.focus({ preventScroll: true });
    else onKeyDown(e);
  };

  const onReviewKey = motions.keys(
    peek.keys(
      // The box under a line has the focus, so its key comes before those of the review around it.
      (e) => askLines.onKey(e) || onSuggestionKey(e),
    ),
  );

  // Generated files leave the count (decision 0037): "n of m viewed" counts only the files to read.
  const seen = listed.filter((f) => !isGenerated(f) && isViewed(viewed, f)).length;
  // Overview counts every file in the pull request, even while Files is narrowed to one chapter.
  const totalSeen = progressOf(files, null, viewed, false).seen;
  const finishDrafts = sendable.length + settling.settles.length;
  useReport(onReviewing, {
    key: keyOf(pull),
    id,
    host: hostOfKey(pull),
    title: pull.title,
    drafts: finishDrafts,
    comments: sendable.length,
    viewed: totalSeen,
    all: toView(loaded, range),
    landed: at,
    zen: zen.where,
  });
  // What has no line in the diff (your other drafts, Claude's other suggestions, threads on the whole pull request):
  // at the top of the diffs, so the walkthrough and the files stay where they are.
  const aboveFiles = (
    <div className="kd-pull-above" hidden={zen.pastFirst}>
      <OtherDrafts
        drafts={draftsAbove}
        stand={follow.stand}
        pull={pull}
        onShow={(at) => {
          const near = at.state === "waits" ? at.near : null;
          return near && files.some((f) => f.path === near.path) ? () => goTo.to(near) : undefined;
        }}
        onDiscard={discard}
      />
      {suggestions.above}
      {above.length > 0 && (
        <section className="kd-review-conversation" aria-label="Conversation">
          {above.map((t) => (
            <Thread
              key={t.id}
              thread={t}
              host={host}
              now={now}
              where={whereOf(t)}
              applied={applied.keys}
              replies={repliesOf(t)}
              onOpenFile={openMarkdownFile}
            />
          ))}
        </section>
      )}
    </div>
  );
  const onZenKey = zen.keys(
    (e) =>
      (zen.on && replyInZen(e, root.current)) || commentOnSelection(e, root.current, setWriting, mac) || onTabKey(e),
  );
  // Esc lets a selection go before it leaves zen.
  const onSuggestionKey = findings.suggestionKeys((e) => letGo(e) || onZenKey(e));
  const readRest = readAgain?.bind(null, { organization, repositoryId, id });
  const chapterBlock = (
    <ChapterBlock
      {...{ chapters, files, reading: reading.reading, ticked: checks.ticked, onTick: checks.toggle }}
      openAt={reading.openAt}
      inList={order.chapters !== null}
      file={current}
      isViewed={(f) => isViewed(viewed, f)}
      firstRead={pull.firstRead}
      onReadAgain={readRest}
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
      here={current?.path}
      chapters={order.chapters}
      onFolders={onFolders}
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
      comments={commentsByFile([...all.filter(isOpen), ...drafts.map(follow.shown)])}
      narrowed={narrowedBy(reading.chapter, range, pull.target, () => setRange(null))}
      onPick={(path) => {
        diffs.go({ path, line: null });
        narrow.setWalkOpen(false);
      }}
      chapter={narrow.narrow && chapterBlock}
      asked={listKeys.asked}
      ask={narrow.wide(asks.atFoot)}
      findings={findings.list}
      openFile={openMarkdownFile}
    />
  );
  const hasFiles = walksFiles(tab, files.length);
  const review = (
    <section
      ref={root}
      className="kd-review kd-pull-review"
      aria-label={`Review ${numberOf(pull)}`}
      {...viewFocusOf(tab)}
      data-narrow={narrow.narrow || undefined}
      // A tab without the reply's box keeps its words, which when-synced.ts asks about.
      data-replying={replyText.trim() !== "" || undefined}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!inClaudeRead(e.target)) onReviewKey(e);
      }}
      onFocus={(e) => {
        peek.onFocus();
        setFocusOn(focusOf(e.target));
      }}
      onKeyDownCapture={peek.onKeyDownCapture}
      {...peek.pointer}
    >
      {zen.outside(
        <header className="kd-review-bar kd-pull-head">
          <Button variant="quiet" kbd="Esc" onClick={onBack}>
            Pull requests
          </Button>
          <span className="kd-pull-id" title={pull.title}>
            {numberOf(pull)}
          </span>
          <ReviewTabs
            tab={tab}
            tabs={tabs}
            onTab={openTab}
            findings={found.length}
            files={nonGeneratedCount(files)}
            threads={countOf(talk)}
            iterations={countOf(pushes)}
          />
          <HeadEnd
            tab={tab}
            layout={<LayoutPick split={split} onSplit={setSplit} />}
            handled={findings.progress}
            progress={<Progress loaded={loaded} narrowed={range !== null} chapters={chapters} viewed={viewed} />}
            drafts={finishDrafts}
            pull={pull}
            mac={mac}
            onFinish={finish}
            reviews={<ReviewsButton panel={reviews} now={now} />}
          />
        </header>,
      )}
      <ReviewsBeside
        panel={reviews}
        pull={pull}
        now={now}
        onClosed={focusReview}
        ask={{ claude, stopped, question, changed, onGo }}
      >
        <OtherTab tab={tab}>
          {tab === "iterations" && (
            <PushesTab
              pushes={pushes}
              host={host}
              target={pull.target}
              now={now}
              threads={all}
              changes={(r) => diff({ organization, repositoryId, id }, r)}
              pushRead={(r) => pushRead({ organization, repositoryId, id }, r)}
              onOpen={openPushes}
              wrap={wrap}
              help="review.pushes"
            />
          )}
          {tab === "overview" && (
            <OverviewTab
              pull={pull}
              active={active}
              files={files}
              viewed={viewed}
              drafts={sendable.map(follow.shown)}
              older={drafts.length - sendable.length}
              now={now}
              step={step}
              onStep={setStep}
              lines={lines}
              commentsOn={(path) =>
                commentsOn(
                  path,
                  drafts.flatMap((d) => {
                    const stand = follow.stand(d);
                    const isOn = d.thread === undefined && stand.state === "here" && stand.shown.path === path;
                    return isOn ? [stand.shown] : [];
                  }),
                )
              }
              mac={mac}
              onShow={(path, line) => goTo.to({ path, line: line ?? null })}
              onJump={(d) => jumpToDraft(follow.origin(d))}
              readAgain={readAgain}
              pushed={pushed}
              changed={since.changed}
              onNew={openPushes}
              onFinish={() => finish(null)}
              wrap={wrap}
              isAlone={reviews.isShown}
            />
          )}
          {findings.report}
          {tab === "threads" && (
            <ThreadsTab
              ledTo={ledTo}
              onLed={() => setLedTo(null)}
              threads={all}
              host={host}
              drafts={drafts.map(follow.shown)}
              onDiscard={discard}
              files={files}
              isLost={(t) => isLost(t, shownRange)}
              pushes={readyOr(pushes, [])}
              pushRead={(r) => pushRead({ organization, repositoryId, id }, r)}
              onReplyWith={(t, text) => repliesOf(t).onAdd(text)}
              now={now}
              me={pull.me}
              thread={(t) => (
                <Thread
                  {...{ thread: t, host, now, applied: applied.keys }}
                  replies={repliesOf(t)}
                  replyKey
                  onOpenFile={openMarkdownFile}
                />
              )}
              onReply={(t) => repliesOf(t).onWrite(true)}
              settles={settling.settles}
              onSettle={settling.settle}
              onShow={showThread}
              onOpenFile={openInCheckout}
              wrap={wrap}
            />
          )}
        </OtherTab>
        <Notices
          host={host}
          waitsFor={waitsFor}
          goesOn={goesOn}
          rangeError={rangeError}
          stepsError={since.error}
          appliedError={applied.error}
          onOverview={tab === "overview"}
          talk={talk.state === "error" ? talk.message : null}
          draftError={draftError}
          loaded={loaded}
          empty={files.length === 0}
          onFiles={tab === "files"}
          above={aboveFiles}
        />
        {/* Without files there is no walkthrough to hold Ask Claude, so ⌘L would find nothing to focus. */}
        {askAlone(reviews.elsewhere(askBox), tab, files.length, loaded.state)}
        {hasFiles && (
          <div className="kd-pull-tabpanel" role="tabpanel" aria-label="Files" data-zen={zen.panel}>
            <ZenMap {...zen} chapters={suggested} />
            <ReviewBody
              files={
                <ListSlot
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
                </ListSlot>
              }
              filesShown={isBeside(narrow.narrow, treeHidden, zen.on)}
              railShown={isBeside(narrow.narrow, rail.file === undefined, zen.on)}
              rail={zen.outside(
                <ContextRail
                  file={rail.file}
                  ask={asks.inRail(askBox)}
                  // Every file, so that "no test" is true while Files reads one chapter; a link brings the others back.
                  files={files}
                  narrowed={range !== null}
                  firstRead={pull.firstRead}
                  threads={all}
                  now={now}
                  chapter={chapterBlock}
                  onGo={(path, line) => goTo.to({ path, line })}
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
              <Diffs
                of={diffs}
                acts={{
                  onToggle: toggle,
                  ...commentActs,
                  ask: askLines.ask,
                  lines: (f) => lines(f.blob ?? ""),
                }}
                writing={writing}
                notes={rulerNotes}
                hasNotes={anyNotes(rulerNotes, all, drafts, suggestions.paths)}
                above={zen.above(aboveFiles)}
                narrowed={listed.length < files.length}
                over={zen.over}
                below={
                  <ZenBelow
                    {...{ zen, suggestions, files: listed, others: aboveFiles }}
                    drafts={[...inlineDrafts, ...drafts.filter((d) => d.thread !== undefined && !strayReply(d))]}
                    ready={finishDrafts}
                    viewed={`${seen} of ${nonGeneratedCount(listed)} files viewed`}
                    onFinish={() => finish(null)}
                  />
                }
                onReveal={(place) => {
                  motions.unfold(place.path);
                  zen.show(place);
                }}
                file={(f) => {
                  const noted = hasNotes(f.path);
                  const inline = inlineDrafts.filter((d) => d.path === f.path);
                  return {
                    folded: isFolded(f),
                    shut: motions.shut.get(f.path),
                    drafts: inline,
                    asked: askLines.at?.path === f.path ? askLines.at : null,
                    suggestedNote: suggestedNote(pull),
                    quotesPart: onGitHub(pull),
                    onOpen: openInCheckout,
                    keepDrawn: noted || goTo.at === f.path || inline.length > 0,
                    split,
                    // They are other ones at each draw, so only a file that has notes takes them.
                    ...(noted && { notesAt, boxAt: askLines.under, markAt: suggestions.mark }),
                    ...zen.draws(f),
                  };
                }}
              />
              <ThreadSheet
                narrow={narrow.narrow}
                threads={all.filter((t) => underOf(t) !== undefined)}
                thread={(t) => (
                  <Thread
                    {...{ thread: t, host, now, applied: applied.keys }}
                    replies={repliesOf(t)}
                    onOpenFile={openMarkdownFile}
                  />
                )}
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
          </div>
        )}
      </ReviewsBeside>
      {zen.outside(
        <Tally
          isShown={hasFiles}
          left={suggestions.left}
          found={suggestions.foundLeft}
          drafts={sendable.length}
          read={(isAlone) => <WhatClaudeRead firstRead={pull.firstRead} isAlone={isAlone} onReadAgain={readRest} />}
        />,
      )}
      {peek.view}
      {goTo.palette({ files, chapters, current, lines })}
      <PostFoot
        active={active}
        inZen={zen.on}
        pull={pull}
        drafts={drafts}
        sendable={sendable}
        posting={posting}
        setPosting={setPosting}
        unsure={unsure}
        voted={voted}
        isOutside={(d) => onGitHub(pull) && whole !== null && !isShown(whole, d, d.removed)}
        post={async (comments, settles, vote, seen) => {
          const outcome = await post({ organization, repositoryId, id }, comments, settles, vote, {
            ...(head === null ? {} : { read: head }),
            ...(seen === null ? {} : { seen }),
          });
          if (outcome.newer) return outcome;
          // What this one says of itself replaces it.
          if (unsure !== null) {
            writeUnsure(key, null);
            setUnsure(null);
          }
          const isIn = outcome.voted === true || (voted && outcome.error !== null);
          if (isIn !== voted) {
            writeVoted(key, isIn);
            setVoted(isIn);
          }
          return outcome;
        }}
        setDrafts={setDrafts}
        onRemove={(d) => remove(d, keepDrafts)}
        settles={settling.settles.map((s) => ({ ...s, where: whereSettled(all, s) }))}
        onSettled={(gone) => settling.set(settling.settles.filter((s) => !gone.some((g) => g.thread === s.thread)))}
        onJump={(to) => {
          setPosting(null);
          jumpToDraft(to);
        }}
        onSeeChanges={(r) => {
          setPosting(null);
          openPushes(r);
        }}
        refocus={refocus}
        keys={keysOf(
          tab,
          {
            chapters: chapters !== null,
            stepped: steppedIn(pull),
            ask: claude !== undefined,
            found: suggestions.foundLeft > 0,
          },
          focusOn,
          chips,
          mac,
          zen.keysAs(suggestions.left),
        )}
      />
    </section>
  );
  return (
    <DraftLook value={drawn}>
      <DraftEditing value={edits}>{review}</DraftEditing>
    </DraftLook>
  );
}

/** What stands instead of the diffs, which have a find box of their own. */
const OtherTab = ({ tab, children }: { tab: ReviewTab; children: ReactNode }) =>
  tab === "files" ? null : (
    <div className="kd-pull-tabpanel" role="tabpanel" aria-label={`${tab[0]?.toUpperCase() ?? ""}${tab.slice(1)}`}>
      <Findable>{children}</Findable>
    </div>
  );

/**
 * What the review says above its tab: what couldn't be read, and on Files the notes with no file while there are no
 * files. The Threads tab lists those itself.
 */
function Notices(props: {
  /** What the changes asked for wait for, in words. */
  waitsFor: string | null;
  /** What the way on to a link's comment or file waits for. */
  goesOn: string | null;
  rangeError: string | null;
  /** Why the steps that changed aren't known, which only Overview shows. */
  stepsError: string | null;
  /** Why it isn't known which suggested changes the author has applied. */
  appliedError: string | null;
  onOverview: boolean;
  talk: string | null;
  draftError: string | null;
  loaded: Loading<FileDiff[]>;
  empty: boolean;
  /** Whether the Files tab is shown. */
  onFiles: boolean;
  above: ReactNode;
  host: string;
}) {
  const { host, rangeError, stepsError, appliedError, onOverview, talk, draftError } = props;
  const { loaded, empty, onFiles, above } = props;
  const waitsFor = props.waitsFor ?? props.goesOn;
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
      {stepsError && onOverview && (
        <p className="kd-review-error" role="alert">
          Couldn't read which lines changed since you looked, so every step in a changed file is marked: {stepsError}
        </p>
      )}
      {talk !== null && (
        <p className="kd-review-error" role="alert">
          Couldn't read the comments: {talk}
        </p>
      )}
      {appliedError && (
        <p className="kd-review-error" role="alert">
          Couldn't read whether the suggested changes were applied: {appliedError}
        </p>
      )}
      {draftError && (
        <p className="kd-review-error" role="alert">
          {draftError}
        </p>
      )}
      {/* The diffs' scroll, so a long conversation scrolls under the tabs instead of squeezing them. */}
      {empty && onFiles && <div className="kd-review-diffs">{above}</div>}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from {host}…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && empty && <EmptyState scene="calm" line="This pull request changes no files." />}
    </>
  );
}

/** Where a thread Post settles is, for the sheet: as the Threads tab names it, or its id when it isn't shown. */
function whereSettled(threads: PullThread[], s: PostSettle): string {
  const t = threads.find((x) => x.id === s.thread);
  return t ? placeOf(t.path, t.line) : `thread ${s.thread}`;
}

/**
 * The steps with lines pushed since you looked; `changed` is null while they are looked up. When that can't be known,
 * it is every step of a file pushed to, and `error` says why the diff couldn't be read.
 */
function useChangedSteps(
  pull: InboxPull,
  pushed: Pushed | null,
  diff: (range: PushRange) => Promise<FileDiff[]>,
): { changed: ReadonlySet<Step> | null; error: string | null } {
  const steps = readOf(pull)?.walk?.steps;
  // The steps' line numbers are the head's, which the pushes can be ahead of until the next sync.
  const range = pushed && steps && pushed.head === pull.head ? pushed.range : null;
  const key = `${draftsKey(pull)}@${pull.head} ${range ? rangeKey(range) : "none"}`;
  const since = useLoad(() => (range ? diff(range) : Promise.resolve(null)), key);
  if (!pushed || !steps || since.key !== key || since.state === "loading") return { changed: null, error: null };
  if (since.state === "error") return { changed: stepsInFiles(steps, pushed), error: since.message };
  return { changed: since.value ? stepsInLines(steps, since.value) : stepsInFiles(steps, pushed), error: null };
}

/** Where each draft stands in the code Files shows, which is at `head`; the pushes between are read only where one is older. */
function useFollow(props: {
  key: string;
  drafts: PullDraft[];
  head: string | null | undefined;
  pushes: Loading<PullIteration[]>;
  host: string;
  diff: (range: PushRange) => Promise<FileDiff[]>;
}) {
  const { drafts, head, pushes, host, diff } = props;
  const ranges = pushesToFollow(drafts, readyOr(pushes, []), head);
  const key = `${props.key} ${ranges.map(rangeKey)}`;
  const since = useLoad(
    async () => new Map(await Promise.all(ranges.map(async (r) => [r.from, await diff(r)] as const))),
    key,
  );
  const read = since.key === key ? since : { state: "loading" as const };
  // The same copies until something moves, so a file's lines aren't drawn again for them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `read` is other than `since` only by its key.
  return useMemo(() => {
    const failed = [pushes, read].find((r) => r.state === "error");
    const standNow = (d: PullDraft): Stand => {
      if (!isOlder(d, head)) return { state: "here", shown: d, was: null };
      if (failed?.state === "error")
        return {
          state: "waits",
          why: `couldn't read what was pushed since: ${failed.message}`,
          changed: false,
          near: null,
        };
      if (pushes.state !== "ready" || read.state !== "ready") return { state: "reading" };
      return standOf(d, head, { pushes: pushes.value, diffs: read.value, host });
    };
    const stands = new Map(drafts.map((d) => [d, standNow(d)]));
    // What isn't moved is its own.
    const origins = new Map<DraftComment, PullDraft>(drafts.map((d) => [d, d]));
    const wases = new Map<DraftComment, string>();
    for (const [d, stand] of stands) {
      if (stand.state !== "here") continue;
      origins.set(stand.shown, d);
      if (stand.was !== null) wases.set(stand.shown, stand.was);
    }
    const stand = (d: PullDraft) => stands.get(d) ?? standNow(d);
    return {
      stand,
      /** The draft as it shows: on its line's place now, or as it was written where that isn't known. */
      shown: (d: PullDraft): PullDraft => {
        const at = stand(d);
        return at.state === "here" ? at.shown : d;
      },
      /** The kept draft of one that `shown` gave. */
      origin: (d: DraftComment): PullDraft => {
        const own = origins.get(d);
        if (!own) throw new Error(`No draft of yours is shown on ${d.path}, line ${d.line}`);
        return own;
      },
      wasOf: (d: DraftComment) => wases.get(d) ?? null,
    };
  }, [drafts, head, pushes.state, pushes, since, key, host]);
}

/** The comments whose suggested change the author has applied; none until the pushes since are read, or `error` says why. */
function useApplied(props: {
  key: string;
  threads: readonly PullThread[];
  pushes: readonly PullIteration[];
  /** The diff of `range`, or of the whole pull request without one. */
  diff: (range: PushRange | null) => Promise<FileDiff[]>;
}): { keys: ReadonlySet<string>; error: string | null } {
  const { threads, pushes, diff } = props;
  const maybe = maybeApplied(threads, pushes);
  const to = pushes.at(-1)?.id ?? 0;
  const froms = [...new Set(maybe.map((s) => s.from))];
  const key = `${props.key} ${to} ${froms}`;
  const since = useLoad(async () => {
    if (froms.length === 0) return { whole: [], froms: new Map<number, FileDiff[]>() };
    // Read here and not taken from Files, which can show only some of the pushes.
    const read = Promise.all(froms.map(async (from) => [from, await diff({ from, to })] as const));
    return { whole: await diff(null), froms: new Map(await read) };
  }, key);
  if (since.key !== key || since.state === "loading") return { keys: new Set(), error: null };
  if (since.state === "error") return { keys: new Set(), error: since.message };
  const applied = maybe.filter((s) => isApplied(s, since.value.froms.get(s.from) ?? [], since.value.whole));
  return { keys: new Set(applied.map((s) => s.key)), error: null };
}

/**
 * The walkthrough's open step (plan WO3), kept while another tab is shown; a new push has other steps. Until you go to
 * one, it is the first that `changed` since you looked, else the first.
 */
function useStep(pull: InboxPull, changed: ReadonlySet<Step> | null): [number, (at: number) => void] {
  const { head } = pull;
  const [step, setStep] = useState<{ head: string | null; at: number } | null>(null);
  const steps = (pull.firstRead?.state === "read" && pull.firstRead.read.walk?.steps) || [];
  const first = Math.max(
    0,
    steps.findIndex((s) => changed?.has(s)),
  );
  return [step?.head === head ? step.at : first, (at) => setStep({ head, at })];
}

/** What Overview steps through: the walkthrough, the files while Claude hasn't read them, or nothing. */
type Stepped = "steps" | "files" | "failed" | null;
function steppedIn(pull: InboxPull): Stepped {
  if (pull.firstRead?.state === "failed") return "failed";
  if (pull.firstRead?.state !== "read") return "files";
  return pull.firstRead.read.walk && "steps";
}

/** The keys the Overview tab answers to (board PRD-Overview). */
const overviewKeys = (chips: Chips, mac: boolean, stepped: Stepped): [string, string][] => [
  ...(stepped
    ? ([
        ["J K", stepped === "steps" ? "step" : "file"],
        ["↵", "Files"],
        ...(stepped === "steps" ? ([[chips("review.comment"), "comment"]] satisfies [string, string][]) : []),
        [chips("pull.start"), "start"],
        ...(stepped === "failed" ? ([[chips("pull.reply"), "read again"]] satisfies [string, string][]) : []),
      ] satisfies [string, string][])
    : ([["↵", "riskiest file"]] satisfies [string, string][])),
  [modKey(mac, "↵", true), "finish review"],
  ["Esc", "pull requests"],
];

/** The keys the Iterations tab answers to (board PRD-Iterations). */
const iterationKeys = (chips: Chips): [string, string][] => [
  ["J K", "move"],
  ["F", "from"],
  ["T", "to"],
  ["↵", "Files"],
  [chips("pull.everyChange"), "all changes"],
  ["Esc", "pull requests"],
];

/** Where N goes: findings come before Claude's other suggestions. */
const nextWords = (found: boolean) => (found ? "next finding" : "next suggestion");

/** The keys the foot lists for the tab shown. `found`: a review skill's finding is left. */
function keysOf(
  tab: ReviewTab,
  has: { chapters: boolean; stepped: Stepped; ask: boolean; found: boolean },
  focus: FocusOn,
  chips: Chips,
  mac: boolean,
  zen: ZenKeys,
): [string, string][] {
  const keys = keysIn(tab, has, focus, chips, mac);
  // Board ZM-change; a suggestion or a selection has its own.
  if (!zen || !["diffs", "line"].includes(focus)) return keys;
  // Board ZM-end.
  if (zen !== "change")
    return [
      ["K", "back"],
      ...(zen.suggestions > 0
        ? ([[chips("pull.nextSuggestion"), nextWords(has.found)]] satisfies [string, string][])
        : []),
      [modKey(mac, "↵", true), "finish review"],
    ];
  return [
    ["J", "next"],
    ["K", "back"],
    [chips("review.comment"), "comment"],
    ...(has.ask ? ([[chips("pull.ask"), "ask Claude"]] satisfies [string, string][]) : []),
  ];
}

function keysIn(
  tab: ReviewTab,
  has: { chapters: boolean; stepped: Stepped; ask: boolean; found: boolean },
  focus: FocusOn,
  chips: Chips,
  mac: boolean,
): [string, string][] {
  if (tab === "overview") return overviewKeys(chips, mac, has.stepped);
  if (tab === "threads") return threadKeys(chips, mac);
  if (tab === "findings") return findingKeys(chips, mac);
  return tab === "iterations" ? iterationKeys(chips) : keysFor(has, focus, chips, mac);
}

/** The keys the Threads tab answers to (board PRD-Threads). */
const threadKeys = (chips: Chips, mac: boolean): [string, string][] => [
  ["J K", "move"],
  ["[ ]", "filter"],
  ["↵", "Files"],
  [chips("pull.reply"), "reply"],
  [chips("pull.discard"), "resolve"],
  [modKey(mac, "↵", true), "finish review"],
  ["Esc", "pull requests"],
];

/** The keys the Findings tab answers to (board RV-report). */
const findingKeys = (chips: Chips, mac: boolean): [string, string][] => [
  ["J K", "finding"],
  ["↵", "Files"],
  [chips("pull.addSuggestion"), "add to my review"],
  [chips("pull.editSuggestion"), "edit"],
  [chips("pull.discard"), "discard"],
  [modKey(mac, "↵", true), "finish review"],
  ["Esc", "pull requests"],
];

/** Tells `onReviewing` what the open review says of itself, each time that changes, and null once it closes. */
function useReport(
  onReviewing: (r: Reviewing | null) => void,
  r: Omit<Reviewing, "files"> & { viewed: number; all: number | null },
): void {
  const { key, id, host, title, drafts, comments, viewed, all, landed, zen } = r;
  useEffect(() => {
    const files = all === null ? null : { viewed, all };
    onReviewing({ key, id, ...(host && { host }), title, drafts, comments, files, landed, zen });
  }, [onReviewing, key, id, host, title, drafts, comments, viewed, all, landed, zen]);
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

/** The files of the whole pull request, as last read while Files shows some pushes only. */
function useWhole(read: Loading<FileDiff[]>, isWhole: boolean): FileDiff[] | null {
  const last = useRef<FileDiff[] | null>(null);
  if (isWhole && read.state === "ready") last.current = read.value;
  return last.current;
}

/** What a read holds, or `none` until it is read (or when it can't be). */
const readyOr = <T,>(read: Loading<T>, none: T) => (read.state === "ready" ? read.value : none);
/**
 * The header's end: how far you are, and Finish review. Overview says how far in its right column, where the one
 * primary action is until no file is `left`.
 */
function HeadEnd(props: {
  tab: ReviewTab;
  /** Unified or Split, for Files. */
  layout: ReactNode;
  progress: ReactNode;
  /** On the Findings tab, how many findings you have handled instead. */
  handled: ReactNode;
  drafts: number;
  pull: InboxPull;
  mac: boolean;
  onFinish: (vote: Vote | null) => void;
  /** Opens the Reviews panel. */
  reviews: ReactNode;
}) {
  const { tab, layout, progress, handled, reviews, ...finish } = props;
  const onOverview = tab === "overview";
  return (
    <>
      {tab === "files" && layout}
      {!onOverview && (handled ?? progress)}
      {reviews}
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
      {/* The time left stays together, and goes to a line that doesn't show when there is no room for it. */}
      {seen} of {files} viewed{minutes && ` ·\u00a0~${minutes.left}\u00a0min\u00a0left`}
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
export function PushesTab(
  props: Omit<Parameters<typeof IterationsTab>[0], "pushes"> & { pushes: Loading<PullIteration[]>; host: string },
) {
  const { pushes, host, ...rest } = props;
  if (pushes.state === "loading") return <p className="kd-review-note">Reading the pushes from {host}…</p>;
  if (pushes.state === "error")
    return (
      <p className="kd-review-error" role="alert">
        Couldn't read the pushes: {pushes.message}
      </p>
    );
  return <IterationsTab pushes={pushes.value} {...rest} />;
}

/** The review's tabs (boards PRD-Threads and PRD-Iterations), each with how many it holds once they are read. */
function ReviewTabs(props: {
  tab: ReviewTab;
  tabs: readonly ReviewTab[];
  onTab: (tab: ReviewTab) => void;
  files: number;
  findings: number;
  threads: number | null;
  iterations: number | null;
}) {
  const { tab, tabs, onTab, files, findings, threads, iterations } = props;
  const list = useRef<HTMLDivElement>(null);
  const labels: Record<ReviewTab, string> = {
    overview: "Overview",
    files: `Files · ${files}`,
    findings: `Findings · ${findings}`,
    threads: `Threads${threads === null ? "" : ` · ${threads}`}`,
    iterations: `Iterations${iterations === null ? "" : ` · ${iterations}`}`,
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const next = arrowTab(e.key, tabs, tab);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    // A tab's page takes the focus as it opens, so the tab takes it back once it has, and the arrows go on.
    flushSync(() => onTab(next));
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  };
  return (
    <div className="kd-pull-tabs-bar">
      <div ref={list} className="kd-tab-strip kd-pull-tabs" role="tablist" aria-label="Review" onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            className="kd-tab"
            role="tab"
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => onTab(t)}
          >
            {labels[t]}
          </button>
        ))}
      </div>
      <Kbd keys="⇥" />
      <HelpMark part="review.tabs" />
    </div>
  );
}

/** A thread's card in the context rail: the thread, under its line or above the files, wherever it is drawn. */
function goToThread(root: HTMLElement | null, id: number) {
  const thread = threadCard(root, id);
  thread?.scrollIntoView?.({ block: "center" });
  thread?.querySelector("button")?.focus({ preventScroll: true });
}

/** Gives the reply being written in a thread the focus, wherever zen mode hides it; false where its box isn't drawn. */
function backToReply(root: HTMLElement | null, thread: number | null): boolean {
  const box = fieldIn(root, `[aria-label="Reply in thread ${thread}"]`);
  if (!box) return false;
  reveal(box);
  box.focus();
  return true;
}

const threadCard = (root: HTMLElement | null, id: number) =>
  root?.querySelector<HTMLElement>(`.kd-pull-thread[aria-label="Thread ${id}"]`);

/**
 * Brings a draft from Finish review into view (Jump): a reply or a thread state at its thread, a comment at its line
 * with its file focused, so V marks it. One that `waits` above the files shows there. False when there is nothing to show.
 */
function goToDraft(
  root: HTMLElement | null,
  to: PullDraft | PostSettle,
  { go, pane }: ReturnType<typeof useDiffs>,
  range: PushRange | null,
  waits: boolean,
): boolean {
  const thread = to.thread === undefined ? undefined : threadCard(root, to.thread);
  if (thread || !("path" in to)) {
    thread?.scrollIntoView?.({ block: "center" });
    return false;
  }
  const at = { path: to.path, line: isLost(to, range) ? null : lastLine(to), removed: to.removed };
  // A comment whose line isn't drawn (its file viewed, or outside the chapter or pushes shown) waits in Your other
  // drafts; a thread not under a shown line is drawn above the files, so the lookup above finds it there.
  const other = root?.querySelector<HTMLElement>('[aria-label="Your other drafts"]');
  if (!other || (!waits && rowAt(pane.current, at))) {
    const went = go(at);
    // In zen mode it stands under the whole change, which can be taller than the view.
    const under = `[data-said-at="${at.line}"][data-said-side="${at.removed ? "old" : "new"}"]`;
    articleOf(pane.current, to.path)?.querySelector(under)?.scrollIntoView?.({ block: "nearest" });
    return went;
  }
  other.scrollIntoView?.({ block: "start" });
  const file = articleOf(pane.current, to.path);
  file?.focus({ preventScroll: true });
  return file !== undefined;
}

/** The line a draft or its thread stands under in Files; null where it waits over them. */
function draftPlace(
  to: PullDraft | PostSettle,
  threads: PullThread[],
  isUnder: (t: PullThread) => boolean,
  shownInline: (d: PullDraft) => PullDraft | null,
): Place | null {
  const t = threads.find((x) => x.id === to.thread);
  if (t?.path && isUnder(t)) return { path: t.path, line: t.line, removed: t.removed };
  const at = "path" in to ? shownInline(to) : null;
  return at && { path: at.path, line: lastLine(at), removed: at.removed };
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

/** At most five keys for what has the focus on Files. */
function keysFor(
  has: { chapters: boolean; ask: boolean; found: boolean },
  focus: FocusOn,
  chips: Chips,
  mac: boolean,
): [string, string][] {
  const ask: [string, string][] = has.ask ? [[chips("pull.ask"), "ask Claude"]] : [];
  const viewed: [string, string] = [chips("review.viewed"), "viewed"];
  const next: [string, string] = [chips("pull.nextSuggestion"), nextWords(has.found)];
  const keys: Record<FocusOn, [string, string][]> = {
    suggestion: [
      [chips("pull.addSuggestion"), "add"],
      [chips("pull.editSuggestion"), "edit"],
      [chips("pull.discard"), "discard"],
      [chips("pull.nextSuggestion"), "next"],
    ],
    selection: selectionKeys(chips, mac, has.ask ? "pull.ask" : undefined),
    line: [["↵", "comment on the line"], ["⇧+arrows", "select"], next, ["]c", "next change"], viewed],
    files: [
      ["↑ ↓", "move"],
      ["↵", "open"],
      viewed,
      [chips("pull.goTo"), "go to file"],
      ...(has.chapters ? [[chips("pull.chapter"), "chapters"] as [string, string]] : []),
    ],
    diffs: [viewed, next, ...ask, [modKey(mac, "↵", true), "finish review"], ["Esc", "pull requests"]],
  };
  return keys[focus];
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** "6 findings and 1 suggestion", without the kind there is none of. */
const leftWords = (found: number, suggested: number) =>
  [
    ...(found > 0 ? [`${found} ${found === 1 ? "finding" : "findings"}`] : []),
    ...(suggested > 0 ? [`${suggested} ${suggested === 1 ? "suggestion" : "suggestions"}`] : []),
  ].join(" and ");

/** Under the diffs (board V-PR): how many of Claude's suggestions are left, and what your review holds so far. */
function Tally(props: {
  /** Files shows. */
  isShown: boolean;
  left: number;
  /** How many of those a review skill found. */
  found: number;
  drafts: number;
  read: (isAlone: boolean) => ReactNode;
}) {
  const { left, found, drafts, read } = props;
  const chips = useKeys();
  if (!props.isShown) return null;
  return (
    <p className="kd-pull-tally">
      {left > 0 && (
        <span className="kd-pull-tally-left">
          <Spark size={12} />
          Claude has {leftWords(found, left - found)} in this PR · <b>{chips("pull.nextSuggestion")}</b>{" "}
          {nextWords(found > 0)}
        </span>
      )}
      {read(left === 0)}
      <span className="kd-pull-tally-yours">
        Your review: {drafts} {drafts === 1 ? "comment" : "comments"} drafted
      </span>
    </p>
  );
}

/** Finish review while open, with the vote picked from its ▾, if any. */
type Posting = { vote: Vote | null };

/** The review's foot: the keys it answers to, and Finish review while open. */
function PostFoot({
  active,
  inZen,
  keys,
  settles,
  onSettled,
  pull,
  drafts,
  sendable,
  posting,
  setPosting,
  unsure,
  voted,
  isOutside,
  post,
  setDrafts,
  onRemove,
  onJump,
  onSeeChanges,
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
  /** What an earlier post that was cut off left unknown. */
  unsure: string | null;
  /** Your verdict went out before what is left did. */
  voted: boolean;
  /** Zen mode hides the parts that help speaks of. */
  inZen: boolean;
  isOutside: (draft: PullDraft) => boolean;
  post: (comments: PostComment[], settles: PostSettle[], vote: Vote, seen: string | null) => Promise<PostOutcome>;
  setDrafts: (next: PullDraft[]) => void;
  /** Takes a draft away without taking the focus out of the sheet. */
  onRemove: (draft: PullDraft) => void;
  onJump: (to: PullDraft | PostSettle) => void;
  /** Shows the pushes made since you read, in Files. */
  onSeeChanges: (range: PushRange) => void;
  refocus: () => void;
  keys: [string, string][];
  /** The thread states Post sends, and what to do with the ones that went. */
  settles: SheetSettle[];
  onSettled: (gone: SheetSettle[]) => void;
}) {
  const close = () => {
    setPosting(null);
    refocus();
  };
  const Foot = inZen ? KeysFooter : HelpKeys;
  return (
    <>
      {/* Board V-PR: the keys this view answers to, at its foot. */}
      <Foot hints={keys.map(([k, what]): KeyHint => [k.split(" "), what])} />
      {active && posting && (
        <PostSheet
          pull={pull}
          picked={posting.vote}
          comments={sendable}
          settles={settles}
          older={drafts.length - sendable.length}
          unsure={unsure}
          voted={voted}
          isOutside={isOutside}
          post={post}
          onPosted={(gone, settled) => {
            setDrafts(drafts.filter((d) => !gone.includes(d)));
            if (settled.length > 0) onSettled(settled);
          }}
          onJump={onJump}
          onSeeChanges={onSeeChanges}
          onRemove={onRemove}
          onRemoveSettle={(s) => onSettled([s])}
          onClose={close}
        />
      )}
    </>
  );
}
