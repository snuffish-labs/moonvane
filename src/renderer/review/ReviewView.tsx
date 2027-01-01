// MoonVane's Review tab (plan step 6b2, 6c): what Claude changed in one session, as a file list and a unified diff, with
// line comments that Approve or Request changes sends to the session as one message.

import type { FileDiff, Hunk } from "@moonvane/core";
import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { AskedScope, ReviewScope } from "../../main/sessions/review.js";
import type { SessionDiff } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import type { Clash, WorkLeft } from "../../ui/components/SessionRow.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { cursorRow, isSelecting, letGo, useCursor } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { isMac, modKey } from "../keys.js";
import { aloneOf } from "./alone.js";
import { useAnswers } from "./answers.js";
import { type AskBoxProps, type AskKey, standsIn, useAskLines } from "./ask-lines.js";
import { useSplit } from "./code-look.js";
import {
  commentsByFile,
  type DraftComment,
  movedTo,
  numbered,
  reviewMessage,
  type SentComment,
  type Spot,
  type Verdict,
} from "./comments.js";
import { Diffs, type Place, useDiffs } from "./Diffs.js";
import type { Editing } from "./edit-lines.js";
import { FileList } from "./FileList.js";
import { type AskedAt, useFindAsked } from "./find-asked.js";
import { isGenerated } from "./generated.js";
import { useLists } from "./lists.js";
import { Newer, useNewer } from "./Newer.js";
import { NO_REVIEWS, type OwnReviews, placedAs, useFound, useOwnFindings } from "./own-findings.js";
import { useLeaveParted, useParted } from "./parted.js";
import { backToWriting, commentOnSelection, linesToAsk, selectedLines } from "./range.js";
import { SessionZenBelow, sessionZenHints } from "./SessionZen.js";
import { readDrafts, readViewed, writeDrafts, writeViewed } from "./session-kept.js";
import { LayoutPick, ShellBody, shellKeys, useShell } from "./shell.js";
import { type SentKept, useLeft, useTold } from "./told.js";
import { inListOrder } from "./tree.js";
import type { ShownFile } from "./unchanged.js";
import { useEditing } from "./use-editing.js";
import { isChanged, isViewed, type Viewed } from "./viewed.js";
import { WhoseNote } from "./WhoseNote.js";
import { whoseOf } from "./whose.js";
import { useZen } from "./zen.js";

/** The scopes, and what each says of a file that didn't change in it. */
const SCOPES: { scope: ReviewScope; label: string; unchanged: string }[] = [
  { scope: "turn", label: "This turn", unchanged: "unchanged this turn" },
  { scope: "looked", label: "Since I looked", unchanged: "unchanged since you looked" },
  { scope: "review", label: "Since my review", unchanged: "unchanged since your review" },
  { scope: "session", label: "Whole session", unchanged: "unchanged in the session" },
  { scope: "branch", label: "Branch vs main", unchanged: "unchanged on the branch" },
  { scope: "parted", label: "Since they parted", unchanged: "unchanged since they parted" },
  { scope: "uncommitted", label: "Not committed", unchanged: "unchanged since the last commit" },
];

const wordsOf = (scope: ReviewScope) =>
  SCOPES.find((s) => s.scope === scope) ?? { label: scope, unchanged: "unchanged" };

/** ⌘↵ approves and ⇧⌘↵ asks for changes, also from a box. */
const verdictOf = (e: KeyboardEvent): Verdict | null =>
  (e.metaKey || e.ctrlKey) && e.key === "Enter" ? (e.shiftKey ? "changes" : "approve") : null;

/** The keys that act on selected code, while some is. */
export const selectionKeys = (chips: Chips, mac: boolean, ask: AskKey | undefined): [string, string][] => [
  [chips("review.comment"), "comment on the selection"],
  ...(ask ? [[chips(ask), "ask Claude"] satisfies [string, string]] : []),
  [modKey(mac, "C"), "copy"],
  ["Esc", "let go"],
];

/** What the review's foot lists; `ask` where the session can be asked about code. */
function hintsFor(
  chips: Chips,
  mac: boolean,
  ask: AskKey | undefined,
  selecting: boolean,
  inLines: boolean,
  answers: { hints: readonly KeyHint[]; filters: string },
): KeyHint[] {
  if (selecting) return selectionKeys(chips, mac, ask).map(([k, what]): KeyHint => [[k], what]);
  const keys = shellKeys(chips, answers.filters);
  return [
    ...keys.slice(0, 3),
    ...answers.hints,
    ...keys.slice(3),
    [[chips("session.message")], ask && inLines ? "ask Claude" : "chat"],
  ];
}

type Loaded =
  | { state: "loading" }
  | { state: "error"; message: string; of: string; round: number }
  /** `of`: the scope, and for Since they parted the line it is about. */
  | { state: "ready"; files: SessionDiff[]; of: string; round: number; at: number };

/** There is nothing to take back of another session's, or in a file that didn't change. */
const canRevert = (f: ShownFile) => !f.unchanged && whoseOf(f) !== "others";

/** A file folds once you have viewed it; the one an answer is on shows, also when you viewed it before. */
const isFolded = (viewed: Viewed, f: ShownFile) => !f.unchanged && isViewed(viewed, f);

/** Which verdicts would say nothing: none of the changes are the session's, and there is no comment. */
const emptyVerdicts = (loaded: Loaded, comments: number) => ({
  approve: loaded.state === "ready" && loaded.files.every((f) => whoseOf(f) === "others") && comments === 0,
  changes: comments === 0,
});

const holdsAny = (loaded: Loaded, notes: number) => loaded.state === "ready" && loaded.files.length + notes > 0;

type NotesAt = { notesAt?: (spot: Spot) => ReactNode };
/** What a file shows of the answers and of the findings, both under their lines. */
const notesOf = <A extends NotesAt, F extends NotesAt>(answers: A, findings: F | null) =>
  findings
    ? {
        ...answers,
        ...findings,
        notesAt: (spot: Spot) => (
          <>
            {answers.notesAt?.(spot)}
            {findings.notesAt?.(spot)}
          </>
        ),
      }
    : answers;

/** What to finish before the lines may move under it. */
const firstOf = (writing: Spot | null, editing: Editing | null) =>
  writing ? "Add or drop your comment first." : editing ? "Save or cancel your change first." : undefined;

/** What the read that the view asks for now came to: not an earlier one, which can still show. */
function cameTo(loaded: Loaded, of: string, round: number, files: FileDiff[]): FileDiff[] | "failed" | null {
  if (loaded.state === "loading" || loaded.of !== of || loaded.round !== round) return null;
  return loaded.state === "error" ? "failed" : files;
}

/**
 * What Review was asked to show: This turn, what changed since you looked, what isn't committed, or one file among all
 * the session changed, or among all its side changed since it parted from what it would conflict with (`clash`, that
 * line's id on its row), or the lines a question was about, or what a review skill found, as a list or one at a time.
 */
export type ReviewAsk =
  | "turn"
  | "looked"
  | "uncommitted"
  | "branch"
  | "findings"
  | "one-at-a-time"
  | { path: string; clash?: string }
  | AskedAt;

const isOtherLine = (what: ReviewAsk, key: string) =>
  typeof what === "object" && "clash" in what && key !== `parted ${what.clash}`;

/** Where the review is in zen mode, such as "change 2 of 6", null out of it, and the scope it shows. */
export type ZenAt = { where: string | null; scope: string };

/** What the box under the lines asked about goes by: the files the diff shows, and the way to a line in them. */
type Shown = { changed: ReadonlySet<string>; onGo: (path: string, line: number | null) => void };

type ReviewProps = {
  sessionId: string;
  /** The session's link, which its drafts and the files you viewed are kept under: `sessionId` is another at each launch. */
  link: string;
  /** The bridge's `moonvane.review.diff`. */
  diff: (sessionId: string, scope: AskedScope) => Promise<SessionDiff[]>;
  /** The bridge's `moonvane.review.newer`. */
  newer: (sessionId: string) => Promise<number>;
  /**
   * Told once a review is sent: the window closes Review, and main starts Since my review again from now and keeps the
   * comments changes were asked for with, `sent`, for Claude's answers.
   */
  reviewed: (sessionId: string, sent: SentComment[]) => Promise<void>;
  /** Those comments, as the session keeps them, and the bridge's `moonvane.review.settle` and `moonvane.review.blobs`. */
  kept?: SentKept;
  /** What review skills found in the session's changes. */
  own?: OwnReviews;
  /** Sends a message to the session, as the message box does. */
  send: (text: string) => void;
  /** The bridge's `moonvane.review.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (sessionId: string, blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.review.revert`: takes one hunk back out of the file. */
  revert: (sessionId: string, path: string, hunk: Hunk) => Promise<void>;
  /** The bridge's `moonvane.review.edit`: writes your own edit of a file's lines, sent as a hunk; none where they can't be. */
  edit?: (sessionId: string, path: string, hunk: Hunk) => Promise<void>;
  /** The bridge's `moonvane.review.openChange`: opens a file in Antigravity, at a line. */
  open: (sessionId: string, path: string, line: number | null) => Promise<void>;
  /** Your own server, when the session's folder is there: no editor of this computer opens it, and no row counts since you looked. */
  there?: string | undefined;
  /** The bridge's `moonvane.review.draftsKept`: told after each change to the drafts. */
  onDrafts?: () => void;
  /** The chat's approval card or a mockup asked for this; `onAskShown` says the view switched, so it asks only once. */
  ask?: ReviewAsk | null;
  onAskShown?: () => void;
  /** The tool an approval card in the chat waits on: the review's verdict is a message and doesn't answer it. */
  approvalWaiting?: string | null;
  /** Whether the view shows, not kept behind the session's chat: shown again, it reads the diff again. */
  shown?: boolean;
  /** What the session's folder has left to commit and push: with nothing left, the review says so. */
  workLeft?: WorkLeft | undefined;
  /** The Would conflict lines on the session's row: while it has one, there is Since they parted. */
  clashes?: readonly Clash[] | undefined;
  /** Told where zen mode is, for the title bar, and null as the review goes. */
  onZen?: (at: ZenAt | null) => void;
  /** ⌘L outside the code: back to the session's chat, with the caret in its message box. */
  onChat: () => void;
  /** Draws the box ⌘L opens under lines in the code, to ask the session about them; none where it can't be asked. */
  askBox?: (box: AskBoxProps & Shown) => ReactNode;
  /** The Reviews panel of the changes; none where no review can start. */
  reviews?: (at: PanelAt) => PanelParts;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

/** What the Reviews panel knows of the review it stands in. */
export type PanelAt = {
  zen: { on: boolean; leave: () => void };
  /** It lies over the changes, for want of room beside them. */
  isCramped: boolean;
  /** The files that show, by path. */
  files: ReadonlySet<string>;
  seeFindings: () => void;
  goTo: (path: string, line: number | null) => void;
  refocus: () => void;
};
/** Its button in the header, its key, and the review with the panel beside it. */
export type PanelParts = {
  button: ReactNode;
  onKey: (e: KeyboardEvent) => boolean;
  beside: (review: ReactNode) => ReactNode;
};
const noReviews = (): PanelParts => ({ button: null, onKey: () => false, beside: (review) => review });

const NONE: Viewed = new Map();
const NOTHING_KEPT: SentKept = {
  sent: undefined,
  settle: async () => undefined,
  blobs: async (_id, paths) => paths.map(() => null),
};

type Latest = {
  drafts: DraftComment[];
  lines: ReviewProps["lines"];
  blobs: SentKept["blobs"];
  setDrafts: (next: DraftComment[]) => void;
  asking: Pick<ReturnType<typeof useAskLines>, "asked" | "isAt" | "moveTo" | "rewrittenIn">;
};

/**
 * Finds where the lines of each draft, and those asked about, stand in the new read of their file; what it resolves
 * with moves them there.
 */
async function followLines(latest: { current: Latest }, files: readonly FileDiff[], id: string): Promise<() => void> {
  const { drafts, lines, blobs, asking } = latest.current;
  const asked = asking.asked();
  const inBox: DraftComment | null = asked && { ...asked, text: "" };
  const kept = inBox ? [...drafts, inBox] : drafts;
  const moves = new Map<DraftComment, DraftComment>();
  let isRewritten = false;
  // One that isn't among the changes can read otherwise too, as after a pull from main.
  const others = [...new Set(kept.map((d) => d.path))].filter((path) => !files.some((f) => f.path === path));
  // Unread, their drafts keep their numbers, as below.
  const ids = others.length > 0 ? await blobs(id, others).catch(() => []) : [];
  await Promise.all(
    [...files, ...others.map((path, i) => ({ path, blob: ids[i] ?? null, binary: false }))].map(
      async ({ path, blob, binary }) => {
        const here = kept.filter((d) => d.path === path && !d.removed);
        if (!blob || binary || here.length === 0) return;
        // Unread, a draft keeps its number, and its lines still tell Claude where it belongs.
        const now = await lines(id, blob).catch(() => null);
        if (!now) return;
        for (const d of here) moves.set(d, movedTo(d, now));
        if (inBox && here.includes(inBox)) isRewritten = standsIn(now, inBox, inBox.before?.join("\n") ?? "") === null;
      },
    ),
  );
  return () => {
    const { drafts, setDrafts, asking } = latest.current;
    const moved = inBox && moves.get(inBox);
    // Unless the box has gone to other lines meanwhile.
    if (moved && asking.isAt(inBox)) isRewritten ? asking.rewrittenIn(files) : asking.moveTo(moved);
    const next = drafts.map((d) => moves.get(d) ?? d);
    if (next.some((d, i) => d !== drafts[i])) setDrafts(next);
  };
}

const Errors = ({ of }: { of: (string | null)[] }) =>
  of.map(
    (text) =>
      text && (
        <p key={text} className="kd-review-error" role="alert">
          {text}
        </p>
      ),
  );

/**
 * The message box's key, while the review shows and no sheet is over it: in the code it asks about it, in zen mode about
 * the change, anywhere else it goes to the chat, the Reviews panel's while a run shows in it.
 */
function useAskKey(props: {
  shown: boolean;
  mac: boolean;
  root: RefObject<HTMLElement | null>;
  /** The lines of the change zen mode shows; null out of it. */
  change: () => Spot | null;
  /** None where the session can't be asked. */
  onAsk: ((lines: Spot) => void) | undefined;
  onChat: () => void;
}) {
  const { shown, mac } = props;
  const latest = useRef(props);
  latest.current = props;
  // On the window: nothing here has the focus as the review opens, and the message box behind it takes no keys.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isKey(e, "session.message", mac) || sheetOpen()) return;
      e.preventDefault();
      const { root, change, onAsk, onChat } = latest.current;
      const lines = onAsk ? (selectedLines(root.current) ?? change() ?? linesToAsk(root.current)) : null;
      if (lines) return onAsk?.(lines);
      // The run you follow in the Reviews panel has a box of its own.
      const box = root.current?.querySelector<HTMLElement>(".kd-reviews .kd-ask-input");
      if (box) box.focus();
      else onChat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, mac]);
}

/** The review's bar: what it shows, how, and your answer to it. */
function Head(props: {
  scope: ReviewScope;
  /** The scopes it doesn't offer. */
  without: readonly ReviewScope[];
  onScope: (scope: ReviewScope) => void;
  split: boolean;
  onSplit: (split: boolean) => void;
  drafts: number;
  nothingToSend: Record<Verdict, boolean>;
  onFinish: (verdict: Verdict) => void;
  /** Opens the Reviews panel. */
  reviews: ReactNode;
  mac: boolean;
}) {
  const { scope, without, onScope, split, onSplit, drafts, nothingToSend, onFinish, mac } = props;
  return (
    <header className="kd-review-bar">
      {/* The bar over it says it too, and the Reviews button takes its room. */}
      <h2 className={props.reviews ? "kd-sr-only" : "kd-review-title"}>Review</h2>
      <fieldset className="kd-review-scopes">
        <legend className="kd-sr-only">Scope</legend>
        {SCOPES.filter((s) => !without.includes(s.scope)).map((s) => (
          <button
            key={s.scope}
            type="button"
            aria-pressed={scope === s.scope}
            className="kd-review-scope"
            onClick={() => onScope(s.scope)}
          >
            {s.label}
          </button>
        ))}
      </fieldset>
      <HelpMark part="session-review" />
      <LayoutPick split={split} onSplit={onSplit} />
      <span className="kd-review-verdict">
        {props.reviews}
        <Button
          variant="secondary"
          kbd={modKey(mac, "↵", true)}
          disabled={nothingToSend.changes}
          onClick={() => onFinish("changes")}
        >
          {drafts > 0 ? `Request changes · ${drafts}` : "Request changes"}
        </Button>
        <Button
          variant="primary"
          kbd={modKey(mac, "↵")}
          disabled={nothingToSend.approve}
          onClick={() => onFinish("approve")}
        >
          Approve
        </Button>
        <HelpMark part="session-review.send" />
      </span>
    </header>
  );
}

/** Its keys. Zen mode hides the parts that help speaks of, so it has none. */
const Foot = ({ inZen, hints }: { inZen: boolean; hints: readonly KeyHint[] }) =>
  inZen ? <KeysFooter hints={hints} /> : <HelpKeys hints={hints} />;

/** What stands over the review: an approval card its verdict doesn't answer, and that all of it is committed. */
function Notes({
  approval,
  workLeft,
}: {
  approval: ReviewProps["approvalWaiting"];
  workLeft: ReviewProps["workLeft"];
}) {
  return (
    <>
      {approval && (
        <p className="kd-review-note" role="status">
          Approve {approval}? is still waiting in the chat. This review's verdict goes to Claude as a message and
          doesn't answer it.
        </p>
      )}
      {workLeft?.files === 0 && workLeft.commits === 0 && (
        <p className="kd-review-note" role="status">
          All of this is committed already, with nothing left to push.
        </p>
      )}
    </>
  );
}

/** What stands instead of the files: that they are being read, why they can't be, or that there are none. */
function Unread({ loaded, scope, onWhole }: { loaded: Loaded; scope: ReviewScope; onWhole: () => void }) {
  return (
    <>
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && loaded.files.length === 0 && (
        <EmptyState scene="same" line="No changes in this scope. Claude's edits show here as it makes them.">
          {/* The narrower scopes can be empty while the session changed files; Whole session shows them. */}
          {(scope === "turn" || scope === "looked" || scope === "review") && (
            <Button variant="secondary" onClick={onWhole}>
              Whole session
            </Button>
          )}
        </EmptyState>
      )}
    </>
  );
}

/** Opens a file of the session in the editor, where this computer has its folder. */
const useEditor = ({ there, open, sessionId }: ReviewProps) =>
  useMemo(
    () => (there ? undefined : (path: string, line: number | null) => open(sessionId, path, line)),
    [there, open, sessionId],
  );

const notOffered = (isParted: boolean, there: string | undefined): ReviewScope[] => [
  ...(isParted ? [] : ["parted" as const]),
  ...(there ? ["looked" as const] : []),
];

export function ReviewView(props: ReviewProps) {
  const {
    sessionId,
    link,
    diff,
    newer,
    reviewed: onReviewed,
    kept = NOTHING_KEPT,
    own = NO_REVIEWS,
    send,
    lines,
    revert,
    edit,
    there,
    onDrafts,
    ask,
    onAskShown,
    approvalWaiting,
    shown = true,
    workLeft,
    clashes,
    onZen,
    onChat,
    askBox,
    reviews = noReviews,
    mac = isMac(),
  } = props;
  const chips = useKeys(mac);
  const [scope, setScope] = useState<ReviewScope>("review");
  const parted = useParted(clashes, scope);
  const [split, setSplit] = useSplit();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [viewed, setViewedNow] = useState(NONE);
  const [drafts, setDraftsNow] = useState<DraftComment[]>([]);
  const [viewedError, setViewedError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [writing, setWriting] = useState<Spot | null>(null);
  // Bumped after a review is sent or a hunk reverted, so the diff reads again.
  const [round, setRound] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);
  // The file a mockup asked for, until it is found in the diffs, or the read it asked for doesn't have it.
  const [goTo, setGoTo] = useState<string | null>(null);

  // The next read was asked for: in the scope it shows, the view keeps its diffs meanwhile, and with them a comment
  // being written.
  const keepDiffs = useRef(false);
  // The next read of the branch was asked for: work committed on main itself isn't in it, so then the session shows.
  const orSession = useRef<"empty" | "unread" | null>(null);

  // What was viewed and drafted belongs to one session's review; another session can change a file of the same name.
  useEffect(() => {
    setWriting(null);
    try {
      setViewedNow(readViewed(link));
      setViewedError(null);
    } catch (err) {
      setViewedNow(NONE);
      setViewedError(`Couldn't read which files you viewed: ${errorText(err)}`);
    }
    try {
      setDraftsNow(readDrafts(link, sessionId));
      setDraftError(null);
    } catch (err) {
      setDraftsNow([]);
      setDraftError(`Couldn't read your drafts: ${errorText(err)}`);
    }
  }, [link, sessionId]);

  const setDrafts = (next: DraftComment[]) => {
    try {
      writeDrafts(link, next);
      setDraftError(null);
      onDrafts?.();
    } catch (err) {
      // Shown, and the drafts stay on screen so their text can be copied out.
      setDraftError(`Couldn't keep your drafts: ${errorText(err)}`);
    }
    setDraftsNow(next);
  };
  const countNewer = useCallback(() => newer(sessionId), [newer, sessionId]);
  const showNewest = useCallback(() => {
    keepDiffs.current = true;
    setRound((n) => n + 1);
  }, []);

  const mark = (marked: FileDiff[], on: boolean) => {
    const next = new Map(viewed);
    for (const f of marked) {
      if (on) next.set(f.path, f.blob);
      else next.delete(f.path);
    }
    try {
      writeViewed(link, next);
      setViewedError(null);
    } catch (err) {
      setViewedError(`Couldn't keep which files you viewed: ${errorText(err)}`);
    }
    setViewedNow(next);
  };

  // In the file list's order, so V and [ ] go down it: folders before files, and the generated ones last.
  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  const reviewed = useFound(own.reviews);
  const told = useTold({
    ...{ sessionId, kept, lines, files: loaded.state === "ready" ? files : null },
    found: useMemo(() => reviewed.map(placedAs), [reviewed]),
  });
  const found = useMemo(() => [...files, ...told.left], [files, told.left]);
  const asking = useAskLines({
    files: found,
    box: askBox && ((box) => askBox({ ...box, changed, onGo })),
    key: "session.message",
    onDraft: (d) => setDrafts([...drafts, d]),
    refocus: () => refocus(),
  });
  const { label, unchanged } = wordsOf(scope);
  const left = useLeft(told, files, { drafts, at: [writing, asking.at], words: unchanged });
  const diffs = useDiffs(
    useMemo((): ShownFile[] => [...left, ...files], [left, files]),
    viewed,
  );
  const since = useNewer(shown, loaded, countNewer, diffs.files.length === 0, showNewest);
  const { pane, refocus } = diffs;
  const editing = useEditing({
    ...{ sessionId, files, pane, refocus, edit, mac },
    onRead: showNewest,
  });
  /** Whether lines you have changed stand unsaved, which then take the focus; ones you haven't go. */
  const holdsEdit = () => {
    if (!editing.at) return false;
    if (backToWriting(pane.current)) return true;
    editing.drop();
    return false;
  };
  // Claude may have changed the files while the view was behind the chat. A comment being written, or lines being
  // changed, keep the diff they are on.
  const first = firstOf(writing, editing.at);
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current && first === undefined) {
      setRound((n) => n + 1);
      keepDiffs.current = true;
    }
    wasShown.current = shown;
  }, [shown, first]);

  const finish = (verdict: Verdict) => {
    if (nothingToSend[verdict] || holdsEdit()) return;
    // Zen mode hides a comment you are still writing at another change: it goes back there, rather than drop it.
    // And it goes back to a finding whose words you are changing: sending puts the findings away.
    if ((alone.on || findings.isEditing) && backToWriting(pane.current)) return;
    const comments = numbered(toSend, kept.sent);
    try {
      const message = reviewMessage(verdict, label, comments);
      if (message.length > MESSAGE_CHARS)
        throw new Error(`it is longer than the ${MESSAGE_CHARS} characters a message may have.`);
      send(message);
    } catch (err) {
      // The drafts stay, so nothing is lost when the session isn't running.
      setSendError(`The review wasn't sent: ${errorText(err)}`);
      return;
    }
    setDrafts([]);
    setWriting(null);
    setSendError(null);
    alone.leave();
    answers.close();
    // What was just reviewed is settled: the next look is at what came after it.
    setScope("review");
    onReviewed(sessionId, verdict === "changes" ? comments : []).then(
      () => setRound((n) => n + 1),
      (err: unknown) => setSendError(`The review was sent, but Since my review didn't move: ${errorText(err)}`),
    );
    findings
      .close()
      .catch((err: unknown) => setSendError(`The review was sent, but the findings are still here: ${errorText(err)}`));
  };

  const root = useRef<HTMLElement>(null);
  const shell = useShell(
    root,
    diffs,
    (at) => {
      const file = alone.fileForV(() => diffs.fileForV(at));
      if (file) toggle(file);
    },
    mac,
    () => {
      alone.leave();
      // The findings have no filter: it is the files'.
      if (lists.listed === "findings") lists.switchTo("files");
    },
  );
  const lists = useLists({
    ...{ sent: told.sent, found: reviewed.length, shown, root },
    files: loaded.state === "ready" ? files : null,
  });
  const zen = useZen({
    key: link,
    root,
    // Without a change to read there is none to show alone.
    narrow: shell.small || (loaded.state === "ready" && files.every(isGenerated)),
    active: shown,
    onFiles: true,
    toFiles: () => undefined,
    only: () => null,
    diff: parted.key,
    range: parted.key,
    changing: true,
    files,
    chapters: null,
    oneChapter: false,
    read: null,
    viewed,
    onRead: (f) => mark([f], true),
    onLeave: (to) => {
      const file = files.find((f) => f.path === to.path);
      // Marked viewed as you read it, it would be folded over the line you come out at.
      if (file && isViewed(viewed, file)) flushSync(() => diffs.reveal(file));
      diffs.go(to);
    },
    // While the findings show it is theirs.
    instead: () => alone.instead(lists.listed === "findings"),
  });
  const toggle = (f: FileDiff) => {
    if (isViewed(viewed, f)) zen.keep(f);
    mark([f], !isViewed(viewed, f));
  };
  const showInZen = useRef<(place: Place) => void>(zen.show);
  const { on: inZen } = zen;
  const { go: goInDiffs } = diffs;
  /** Goes to a place in the diffs, by the change that holds it in zen mode. */
  const go = useCallback(
    (place: Place, keep?: boolean) => {
      showInZen.current(place);
      return goInDiffs(place, keep);
    },
    [goInDiffs],
  );
  const changed = useMemo(() => new Set(files.filter((f) => f.status !== "deleted").map((f) => f.path)), [files]);
  const onGo = (path: string, line: number | null) => {
    if (!go({ path, line })) throw new Error("Review shows only the files that changed.");
  };
  // As they are once a read has come back, which can be long after it was asked for.
  const latest = useRef({ drafts, lines, blobs: kept.blobs, setDrafts, asking });
  latest.current = { drafts, lines, blobs: kept.blobs, setDrafts, asking };

  // The branch's changes show instead, or the session's where there are none.
  const isOpen = diffs.files.some((f) => [writing, editing.at, asking.at].some((at) => at?.path === f.path));
  useLeaveParted(parted.isGone, isOpen, () => {
    // Nobody asked for the branch, so one that can't be read, as without a main branch, isn't shown as an error.
    orSession.current = "unread";
    setScope("branch");
  });
  const { asked: askedScope, key: of } = parted;

  useEffect(() => {
    let current = true;
    const keep = keepDiffs.current;
    keepDiffs.current = false;
    const elseSession = scope === "branch" ? orSession.current : null;
    if (elseSession) orSession.current = null;
    const asked = askedScope();
    if (!asked) return;
    setLoaded((was) => (keep && was.state === "ready" && was.of === of ? was : { state: "loading" }));
    const at = Date.now();
    diff(sessionId, asked).then(
      async (files) => {
        const move = await followLines(latest, files, sessionId);
        if (!current) return;
        if (elseSession && files.length === 0) return setScope("session");
        move();
        setLoaded({ state: "ready", files, of, round, at });
      },
      (err: unknown) => {
        if (!current) return;
        if (elseSession === "unread") setScope("session");
        else setLoaded({ state: "error", message: errorText(err), of, round });
      },
    );
    return () => {
      current = false;
    };
  }, [diff, sessionId, scope, of, askedScope, round]);
  const inLines = useCursor(() => pane.current?.contains(cursorRow()) === true);
  const selecting = useCursor(() => isSelecting() && pane.current?.contains(document.activeElement) === true);
  const asked = useFindAsked({
    files: told.isRead ? cameTo(loaded, parted.key, round, found) : null,
    scope,
    onScope: setScope,
    read: (blob) => lines(sessionId, blob),
    of: { ...diffs, go },
    openAgain: asking.openAgain,
  });

  const showFile = ({ path, clash }: { path: string; clash?: string }) => {
    setScope(clash === undefined ? "session" : "parted");
    if (clash !== undefined) parted.pick(clash);
    setGoTo(path);
  };
  // An ask switches the scope; drafts and viewed marks stay. But for This turn the diff reads again, since this view may
  // have stayed behind the session while Claude changed it.
  const show = (what: ReviewAsk) => {
    // Another line's commit is another diff, without the comment being written here: you go back to that instead.
    if (holdsEdit() || (isOtherLine(what, parted.key) && backToWriting(pane.current))) return;
    asked.clear();
    one.end();
    if (what === "turn") setScope("turn");
    else if (what === "findings") seeFindings();
    else if (what === "one-at-a-time") alone.startOne("chat");
    else showAnew(what);
  };
  const showAnew = (what: Exclude<ReviewAsk, "turn" | "findings" | "one-at-a-time">) => {
    setRound((n) => n + 1);
    keepDiffs.current = true;
    orSession.current = what === "branch" ? "empty" : null;
    if (typeof what === "string") setScope(what);
    else if ("asked" in what) asked.find(what);
    else showFile(what);
  };
  const latestShow = useRef(show);
  latestShow.current = show;
  useEffect(() => {
    if (!ask) return;
    latestShow.current(ask);
    onAskShown?.();
  }, [ask, onAskShown]);

  useEffect(() => {
    if (goTo === null || loaded.state === "loading") return;
    if (loaded.state === "ready" && loaded.of !== of) return;
    const arrive = () => {
      // A file Claude has changed back has no diff in the new read either; the view then shows the rest.
      if (go({ path: goTo, line: null }) || loaded.state === "error" || loaded.round === round) setGoTo(null);
    };
    // Zen mode draws the change it goes to at once, which React can't do during an effect.
    if (inZen) queueMicrotask(arrive);
    else arrive();
  }, [goTo, loaded, of, round, go, inZen]);

  const write = (spot: Spot | null) => {
    if (spot === null || !backToWriting(pane.current)) {
      if (spot) editing.drop();
      setWriting(spot);
    }
    if (spot === null) refocus();
  };
  const startEdit = (at: Editing) => {
    if (backToWriting(pane.current)) return;
    setWriting(null);
    editing.start(at);
  };
  const draftActs = {
    onWrite: write,
    onAdd: (d: DraftComment) => {
      setDrafts([...drafts, answers.asReply(d)]);
      write(null);
    },
    onDiscard: (d: DraftComment) => {
      setDrafts(drafts.filter((x) => x !== d));
      refocus();
    },
  };
  const findings = useOwnFindings({
    ...{ sessionId, own, told, files: diffs.files, root, go, refocus, onChat, mac },
    ...{ found: reviewed, isListed: lists.listed === "findings", order: lists.order, zen: zen.on },
    closeList: () => shell.setOpen(false),
  });
  const { one } = findings;
  const alone = aloneOf(zen, one);
  showInZen.current = alone.show;
  const { where } = alone;
  useEffect(() => onZen?.({ where, scope: label }), [onZen, where, label]);
  useEffect(() => () => onZen?.(null), [onZen]);
  const seeFindings = () => {
    one.end();
    lists.switchTo("findings");
    findings.open();
  };
  const toSend = [...drafts, ...findings.toSend];
  const nothingToSend = emptyVerdicts(loaded, toSend.length);
  const openFile = useEditor(props);
  const answers = useAnswers({
    ...{ told, left, sessionId, drafts, root, go, refocus, writing, acts: draftActs, mac },
    ...{ isListed: lists.listed === "answers", order: lists.order },
    settle: kept.settle,
    files: loaded.state === "ready" ? files : null,
    zen: alone.on,
    filter: shell.filter,
    open: openFile,
    there,
    closeList: () => shell.setOpen(false),
  });
  const paths = useMemo(() => new Set(files.map((f) => f.path)), [files]);
  const panel = reviews({
    zen: alone,
    ...{ isCramped: shell.cramped, files: paths, seeFindings, goTo: answers.goTo, refocus },
  });
  // Held down after ⌘↵ kept a comment, it would send the review too.
  const finishWithKey = (e: KeyboardEvent, verdict: Verdict) => e.repeat || finish(verdict);
  const onZenKey = zen.keys((e) => {
    // Before the lines' own keys: ↵ and E answer the finding that is open, on its line.
    if (panel.onKey(e) || one.onKey(e)) return;
    if (commentOnSelection(e, pane.current, write, mac) || findings.onKey(e)) return;
    if (editing.onKey(e, startEdit) || answers.onKey(e)) return;
    const verdict = verdictOf(e);
    if (!verdict) return void shell.onKey(e);
    e.preventDefault();
    finishWithKey(e, verdict);
  });
  // Esc lets a selection go before it leaves zen.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!letGo(e) && !asking.onKey(e)) onZenKey(e);
  };
  useAskKey({ shown, mac, root, change: zen.lines, onAsk: asking.ask?.open, onChat });

  const latestHolds = useRef(holdsEdit);
  latestHolds.current = holdsEdit;
  const revertHunk = useCallback(
    async (path: string, h: Hunk) => {
      // The read after it would take your lines with it.
      if (latestHolds.current()) throw new Error("Save or cancel your change first.");
      await revert(sessionId, path, h);
      setRound((n) => n + 1);
    },
    [revert, sessionId],
  );
  /** The next change takes the place of the one taken back, with nothing else drawn meanwhile. */
  const revertInZen = (path: string, h: Hunk) => {
    setRevertError(null);
    return revert(sessionId, path, h).then(showNewest, (err: unknown) => {
      // Over the review, as you can be at another change by now.
      setRevertError(`Couldn't take the change to ${path} back: ${errorText(err)}`);
      throw err;
    });
  };
  // Claude can have answered, or a review found something, without a change to show.
  const hasBody = holdsAny(loaded, told.sent.length + reviewed.length);
  const fileList = () => (
    <FileList
      order={lists.order}
      files={files}
      here={diffs.inView.file?.path}
      isViewed={(f) => isViewed(viewed, f)}
      isChanged={(f) => isChanged(viewed, f)}
      onToggleViewed={toggle}
      onMarkAll={mark}
      comments={commentsByFile(drafts)}
      onPick={(f) => go({ path: f.path, line: null })}
      {...(openFile && { onOpen: (f: FileDiff) => openFile(f.path, f.hunks[0]?.newStart ?? null) })}
      filter={shell.filter}
    />
  );
  const unread = <Unread loaded={loaded} scope={scope} onWhole={() => setScope("session")} />;

  const main = (
    <>
      <Errors of={[sendError, revertError, answers.error, findings.error, draftError, viewedError]} />
      {/* In zen mode what bears on the verdict waits for the end, where it is given. */}
      {(!alone.on || alone.atEnd) && (
        <Notes
          approval={approvalWaiting}
          workLeft={files.length > 0 && scope !== "uncommitted" ? workLeft : undefined}
        />
      )}
      {asked.note}
      {!hasBody && unread}
      {hasBody && (
        <>
          {alone.map}
          <ShellBody
            shell={shell}
            alone={alone.on}
            of={diffs}
            list={{ files: fileList, answers: answers.list, findings: findings.list }[lists.listed]()}
          >
            <div className="kd-review-main">
              <Newer since={since} first={first} onShow={showNewest} refocus={asking.refocus} />
              <Diffs
                of={diffs}
                acts={{
                  ...draftActs,
                  onToggle: toggle,
                  ask: asking.ask,
                  lines: (f) => lines(sessionId, f.blob ?? ""),
                  edit: { onEdit: startEdit, onSave: editing.onSave, onLeave: editing.onLeave },
                }}
                writing={answers.writing}
                editing={editing.at}
                over={(f) => alone.shows(f) && <WhoseNote file={f} />}
                onReveal={alone.show}
                above={
                  <>
                    {findings.above}
                    {answers.above(unread)}
                  </>
                }
                below={alone.below(
                  <SessionZenBelow
                    {...{ zen, files, viewed, nothingToSend, first, mac }}
                    drafts={toSend}
                    writing={writing !== null}
                    revert={revertInZen}
                    onFinish={finish}
                  />,
                )}
                notes={drafts.map((d) => ({ ...d, kind: "draft" }))}
                file={(f) => ({
                  ...asking.onFile(f.path),
                  folded: !alone.on && isFolded(viewed, f),
                  ...notesOf(answers.onFile(f), findings.onFile(f)),
                  // Zen mode has its own under the change.
                  ...(canRevert(f) && !alone.on && { revert: revertHunk }),
                  edits: editing.of(f),
                  onOpen: openFile,
                  split,
                  mac,
                  ...alone.draws(f),
                })}
              />
            </div>
          </ShellBody>
          <Foot
            inZen={alone.on}
            hints={
              sessionZenHints(chips, mac, alone, selecting, asking.ask !== undefined, toSend.length) ??
              hintsFor(chips, mac, asking.ask?.key, selecting, inLines, {
                filters: answers.filters,
                hints: [...findings.hints, ...answers.hints],
              })
            }
          />
        </>
      )}
    </>
  );
  return (
    <section
      className="kd-review"
      aria-label="Review changes"
      ref={root}
      data-narrow={shell.narrow || undefined}
      data-zen={alone.panel}
      onKeyDown={onKeyDown}
    >
      {alone.outside(
        <Head
          {...{ scope, split, nothingToSend, mac }}
          without={notOffered(parted.isOffered, there)}
          onScope={(to) => {
            if (holdsEdit()) return;
            asked.clear();
            if (to === "parted") parted.press();
            setScope(to);
          }}
          onSplit={setSplit}
          drafts={toSend.length}
          onFinish={finish}
          reviews={panel.button}
        />,
      )}
      {panel.beside(main)}
    </section>
  );
}
