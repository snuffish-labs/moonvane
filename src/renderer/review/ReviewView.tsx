// MoonVane's Review tab (plan step 6b2, 6c): what Claude changed in one session, as a file list and a unified diff, with
// line comments that Approve or Request changes sends to the session as one message.

import type { FileDiff, Hunk, DiffLine as Line } from "@moonvane/core";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  memo,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReviewScope } from "../../main/sessions/review.js";
import { Button } from "../../ui/components/Button.js";
import { Code, DiffLine, numbersTo } from "../../ui/components/Diff.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { WorkLeft } from "../../ui/components/SessionRow.js";
import { isMac, modKey, typing, windowKey } from "../keys.js";
import { move } from "../pulls/motions.js";
import { backToCode, goToTop, isSelecting, letGo, useCodeField, useCursor } from "./code-field.js";
import { useMarked } from "./commented.js";
import {
  commentsByFile,
  type DraftComment,
  isBefore,
  isEnd,
  isPart,
  lastLine,
  linesOf,
  type Part,
  placeKey,
  reviewMessage,
  type Spot,
  suggestionBlock,
  suggestionOf,
  type Verdict,
  wholeLines,
} from "./comments.js";
import { FileList } from "./FileList.js";
import { type Gap, gapLines, gapsIn, gapsOf } from "./gaps.js";
import { isGenerated } from "./generated.js";
import { type EnclosingLine, languageOf, useColours } from "./highlight.js";
import { useHoveredName } from "./hovered-name.js";
import { BinaryDiff } from "./ImageDiff.js";
import { useFileInView } from "./in-view.js";
import { guidesOf, indentOf } from "./indent.js";
import { errorText, LinesMenu, opener, useLineTarget, useNote } from "./menus.js";
import { useNameUses } from "./name-uses.js";
import { useNear } from "./near.js";
import { ReviewBody } from "./panels.js";
import { WithRuler } from "./Ruler.js";
import { backToWriting, commentOnSelection, copyCode, selectFrom, usePickRange } from "./range.js";
import { SelectionComment } from "./SelectionComment.js";
import { splitRows } from "./split.js";
import { inListOrder } from "./tree.js";
import { marked, marksOf, runsOf } from "./word-diff.js";

const SCOPES: { scope: ReviewScope; label: string }[] = [
  { scope: "turn", label: "This turn" },
  { scope: "looked", label: "Since I looked" },
  { scope: "review", label: "Since my review" },
  { scope: "session", label: "Whole session" },
  { scope: "branch", label: "Branch vs main" },
  { scope: "uncommitted", label: "Not committed" },
];

/** J K move between hunks, [ ] between files: the cursor goes to the next one in the diffs, which scroll to it. */
const WALK: Record<string, { to: "change" | "file"; step: 1 | -1 }> = {
  j: { to: "change", step: 1 },
  k: { to: "change", step: -1 },
  "]": { to: "file", step: 1 },
  "[": { to: "file", step: -1 },
};

/** What a key does in the review; letters typed in a box are text. */
function keyOf(e: KeyboardEvent): "viewed" | "filter" | Verdict | (typeof WALK)[string] | null {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key === "Enter") return e.shiftKey ? "changes" : "approve";
  if (mod && !e.shiftKey && e.key.toLowerCase() === "p") return "filter";
  if (typing(e.target) || mod || e.altKey || e.shiftKey) return null;
  return e.key.toLowerCase() === "v" ? "viewed" : (WALK[e.key] ?? null);
}

/** The review's keys, as its foot lists them (board V-Review). */
const legendOf = (mac: boolean): [string, string][] => [
  ["J K", "hunk"],
  ["[ ]", "file"],
  ["V", "viewed"],
  [modKey(mac, "P"), "find file"],
  [modKey(mac, "L"), "chat"],
];

/** The keys that act on selected code, while some is. */
export const selectionKeys = (mac: boolean): [string, string][] => [
  ["C", "comment on the selection"],
  [modKey(mac, "C"), "copy"],
  ["Esc", "let go"],
];

const DRAFT_STORE = "kladler.reviewDrafts";

const isDraft = (v: unknown): v is DraftComment => {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.path === "string" &&
    typeof d.line === "number" &&
    isEnd(d.end, d.line) &&
    typeof d.removed === "boolean" &&
    typeof d.text === "string" &&
    isPart(d.part) &&
    isBefore(d.before)
  );
};

function readAllDrafts(): Record<string, DraftComment[]> {
  const text = localStorage.getItem(DRAFT_STORE);
  if (text === null) return {};
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) throw new Error("The saved drafts aren't a list by session");
  const all: Record<string, DraftComment[]> = {};
  for (const [key, list] of Object.entries(data)) if (Array.isArray(list)) all[key] = list.filter(isDraft);
  return all;
}

function readSessionDrafts(sessionId: string): DraftComment[] {
  return readAllDrafts()[sessionId] ?? [];
}

function writeSessionDrafts(sessionId: string, drafts: DraftComment[]): void {
  const all = readAllDrafts();
  if (drafts.length === 0) delete all[sessionId];
  else all[sessionId] = drafts;
  localStorage.setItem(DRAFT_STORE, JSON.stringify(all));
}

type Loaded =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; files: FileDiff[]; scope: ReviewScope; round: number };

/**
 * What Review was asked to show: This turn, what changed since you looked, what isn't committed, or one file among all
 * the session changed, or among all its `branch` changed since it left main.
 */
export type ReviewAsk = "turn" | "looked" | "uncommitted" | "branch" | { path: string; branch?: true };

type ReviewProps = {
  sessionId: string;
  /** The bridge's `moonvane.review.diff`. */
  diff: (sessionId: string, scope: ReviewScope) => Promise<FileDiff[]>;
  /** Told once a review is sent: the window closes Review, and main starts Since my review again from now. */
  reviewed: (sessionId: string) => Promise<void>;
  /** Sends a message to the session, as the message box does. */
  send: (text: string) => void;
  /** The bridge's `moonvane.review.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (sessionId: string, blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.review.revert`: takes one hunk back out of the file. */
  revert: (sessionId: string, path: string, hunk: Hunk) => Promise<void>;
  /** The bridge's `moonvane.review.open`: opens a file in Antigravity, at a line. */
  open: (sessionId: string, path: string, line: number | null) => Promise<void>;
  /** The chat's approval card or a mockup asked for this; `onAskShown` says the view switched, so it asks only once. */
  ask?: ReviewAsk | null;
  onAskShown?: () => void;
  /** The tool an approval card in the chat waits on: the review's verdict is a message and doesn't answer it. */
  approvalWaiting?: string | null;
  /** Whether the view shows, not kept behind the session's chat: shown again, it reads the diff again. */
  shown?: boolean;
  /** What the session's folder has left to commit and push: with nothing left, the review says so. */
  workLeft?: WorkLeft | undefined;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

/** Whether a comment shows under the line at `spot`: the last one it covers. */
const under = (c: Spot, spot: Spot) => c.path === spot.path && lastLine(c) === spot.line && c.removed === spot.removed;

/** Each file marked viewed, with its blob then: a file Claude edits again gets a new blob and comes back. */
export type Viewed = ReadonlyMap<string, string | null>;
// Kept per session while the page lives, so switching sessions or tabs, which remounts the view, keeps it.
const viewedBySession = new Map<string, Viewed>();
const NONE: Viewed = new Map();
export const isViewed = (viewed: Viewed, f: FileDiff) => viewed.has(f.path) && viewed.get(f.path) === f.blob;
export const isChanged = (viewed: Viewed, f: FileDiff) => viewed.has(f.path) && viewed.get(f.path) !== f.blob;

export function ReviewView(props: ReviewProps) {
  const {
    sessionId,
    diff,
    reviewed,
    send,
    lines,
    revert,
    open,
    ask,
    onAskShown,
    approvalWaiting,
    shown = true,
    workLeft,
    mac = isMac(),
  } = props;
  const [scope, setScope] = useState<ReviewScope>("review");
  const [split, setSplit] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [viewed, setViewedNow] = useState<Viewed>(() => viewedBySession.get(sessionId) ?? NONE);
  const [drafts, setDraftsNow] = useState<DraftComment[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [writing, setWriting] = useState<Spot | null>(null);
  // Bumped after a review is sent or a hunk reverted, so the diff reads again.
  const [round, setRound] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  // The file a mockup asked for, until it is found in the diffs, or the read it asked for doesn't have it.
  const [goTo, setGoTo] = useState<string | null>(null);

  // The next read was asked for: in the scope it shows, the view keeps its diffs meanwhile, and with them a comment
  // being written.
  const keepDiffs = useRef(false);
  // The next read of the branch was asked for: work committed on main itself isn't in it, so then the session shows.
  const orSession = useRef(false);

  // An ask switches the scope; drafts and viewed marks stay. But for This turn the diff reads again, since this view may
  // have stayed behind the session while Claude changed it.
  useEffect(() => {
    if (!ask) return;
    if (ask === "turn") setScope("turn");
    else {
      setScope(typeof ask === "string" ? ask : ask.branch ? "branch" : "session");
      setRound((n) => n + 1);
      if (typeof ask !== "string") setGoTo(ask.path);
      orSession.current = ask === "branch";
      keepDiffs.current = true;
    }
    onAskShown?.();
  }, [ask, onAskShown]);

  // Claude may have changed the files while the view was behind the chat. A comment being written keeps the diff it is on.
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current && writing === null) {
      setRound((n) => n + 1);
      keepDiffs.current = true;
    }
    wasShown.current = shown;
  }, [shown, writing]);

  // What was viewed and drafted belongs to one session's review; another session can change a file of the same name.
  useEffect(() => {
    setViewedNow(viewedBySession.get(sessionId) ?? NONE);
    setWriting(null);
    try {
      setDraftsNow(readSessionDrafts(sessionId));
      setDraftError(null);
    } catch (err) {
      setDraftsNow([]);
      setDraftError(`Couldn't read your drafts: ${errorText(err)}`);
    }
  }, [sessionId]);

  const setDrafts = (next: DraftComment[]) => {
    try {
      writeSessionDrafts(sessionId, next);
      setDraftError(null);
    } catch (err) {
      // Shown, and the drafts stay on screen so their text can be copied out.
      setDraftError(`Couldn't keep your drafts: ${errorText(err)}`);
    }
    setDraftsNow(next);
  };

  useEffect(() => {
    let current = true;
    const keep = keepDiffs.current;
    keepDiffs.current = false;
    const elseSession = orSession.current && scope === "branch";
    if (elseSession) orSession.current = false;
    setLoaded((was) => (keep && was.state === "ready" && was.scope === scope ? was : { state: "loading" }));
    diff(sessionId, scope).then(
      (files) => {
        if (!current) return;
        if (elseSession && files.length === 0) setScope("session");
        else setLoaded({ state: "ready", files, scope, round });
      },
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, sessionId, scope, round]);

  const mark = (marked: FileDiff[], on: boolean) => {
    const next = new Map(viewed);
    for (const f of marked) {
      if (on) next.set(f.path, f.blob);
      else next.delete(f.path);
    }
    viewedBySession.set(sessionId, next);
    setViewedNow(next);
  };
  const toggle = (f: FileDiff) => mark([f], !isViewed(viewed, f));

  // In the file list's order, so V and [ ] go down it: folders before files, and the generated ones last.
  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  const nothingToSend = {
    approve: loaded.state === "ready" && files.length === 0 && drafts.length === 0,
    changes: drafts.length === 0,
  };

  const finish = (verdict: Verdict) => {
    if (nothingToSend[verdict]) return;
    const label = SCOPES.find((s) => s.scope === scope)?.label ?? scope;
    try {
      send(reviewMessage(verdict, label, drafts));
    } catch (err) {
      // The drafts stay, so nothing is lost when the session isn't running.
      setSendError(`The review wasn't sent: ${errorText(err)}`);
      return;
    }
    setDrafts([]);
    setWriting(null);
    setSendError(null);
    // What was just reviewed is settled: the next look is at what came after it.
    setScope("review");
    reviewed(sessionId).then(
      () => setRound((n) => n + 1),
      (err: unknown) => setSendError(`The review was sent, but Since my review didn't move: ${errorText(err)}`),
    );
  };

  const inView = useFileInView(files);

  // V: the file the focus is in, else the first one not viewed yet, so pressing it again walks down the list.
  const markWithKey = (target: Element) => {
    const inFile = target.closest(".kd-review-file");
    const path = inFile?.getAttribute("aria-label");
    const file = files.find((f) => f.path === path) ?? files.find((f) => !isViewed(viewed, f));
    if (file) toggle(file);
  };

  const filter = useRef<HTMLInputElement>(null);
  const diffs = useRef<HTMLElement>(null);
  const selecting = useCursor(() => isSelecting() && diffs.current?.contains(document.activeElement) === true);
  // A click in the file list: the file's top at the diffs' top, with the focus, so V marks it and [ ] go on from it.
  const pick = (f: FileDiff) => {
    const articles = diffs.current?.querySelectorAll<HTMLElement>(".kd-review-file") ?? [];
    const file = [...articles].find((el) => el.getAttribute("aria-label") === f.path);
    if (file) goToTop(file);
  };
  useEffect(() => {
    if (goTo === null || loaded.state === "loading") return;
    if (loaded.state === "ready" && loaded.scope !== scope) return;
    const articles = diffs.current?.querySelectorAll<HTMLElement>(".kd-review-file") ?? [];
    const file = [...articles].find((el) => el.getAttribute("aria-label") === goTo);
    if (file) goToTop(file);
    // A file Claude has changed back has no diff in the new read either; the view then shows the rest.
    if (file || loaded.state === "error" || loaded.round === round) setGoTo(null);
  }, [goTo, loaded, scope, round]);

  const write = (spot: Spot | null) => {
    if (spot === null || !backToWriting(diffs.current)) setWriting(spot);
    if (spot === null) refocus();
  };
  // The box, or a draft's Discard, goes with the focus in it.
  const refocus = () => backToCode(diffs.current) || diffs.current?.focus({ preventScroll: true });
  // Held down after ⌘↵ kept a comment, it would send the review too.
  const finishWithKey = (e: KeyboardEvent, verdict: Verdict) => e.repeat || finish(verdict);
  const onKeyDown = (e: KeyboardEvent) => {
    if (letGo(e) || commentOnSelection(e, diffs.current, write)) return;
    const key = keyOf(e);
    if (!key) return;
    e.preventDefault();
    if (key === "viewed") markWithKey(e.target as Element);
    else if (key === "filter") filter.current?.focus();
    else if (key === "approve" || key === "changes") finishWithKey(e, key);
    else if (diffs.current) move(diffs.current, key.to, key.step, false);
  };

  const acts = useFileActs({
    onToggle: toggle,
    onWrite: write,
    onAdd: (d) => {
      setDrafts([...drafts, d]);
      write(null);
    },
    onDiscard: (d) => {
      setDrafts(drafts.filter((x) => x !== d));
      refocus();
    },
    lines: (f) => lines(sessionId, f.blob ?? ""),
    onRead: inView.onRead,
  });
  const revertHunk = useCallback(
    (path: string, h: Hunk) => revert(sessionId, path, h).then(() => setRound((n) => n + 1)),
    [revert, sessionId],
  );
  const openFile = useCallback((path: string, line: number | null) => open(sessionId, path, line), [open, sessionId]);

  return (
    <section className="kd-review" aria-label="Review changes" onKeyDown={onKeyDown}>
      <header className="kd-review-bar">
        <h2 className="kd-review-title">Review</h2>
        <fieldset className="kd-review-scopes">
          <legend className="kd-sr-only">Scope</legend>
          {SCOPES.map((s) => (
            <button
              key={s.scope}
              type="button"
              aria-pressed={scope === s.scope}
              className="kd-review-scope"
              onClick={() => setScope(s.scope)}
            >
              {s.label}
            </button>
          ))}
        </fieldset>
        <fieldset className="kd-review-scopes">
          <legend className="kd-sr-only">Layout</legend>
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={split === on}
              className="kd-review-scope"
              onClick={() => setSplit(on)}
            >
              {on ? "Split" : "Unified"}
            </button>
          ))}
        </fieldset>
        <span className="kd-review-verdict">
          <Button
            variant="secondary"
            kbd={modKey(mac, "↵", true)}
            disabled={nothingToSend.changes}
            onClick={() => finish("changes")}
          >
            {drafts.length > 0 ? `Request changes · ${drafts.length}` : "Request changes"}
          </Button>
          <Button
            variant="primary"
            kbd={modKey(mac, "↵")}
            disabled={nothingToSend.approve}
            onClick={() => finish("approve")}
          >
            Approve
          </Button>
        </span>
      </header>
      {sendError && (
        <p className="kd-review-error" role="alert">
          {sendError}
        </p>
      )}
      {draftError && (
        <p className="kd-review-error" role="alert">
          {draftError}
        </p>
      )}
      {approvalWaiting && (
        <p className="kd-review-note" role="status">
          Approve {approvalWaiting}? is still waiting in the chat. This review's verdict goes to Claude as a message and
          doesn't answer it.
        </p>
      )}
      {workLeft?.files === 0 && workLeft.commits === 0 && scope !== "uncommitted" && files.length > 0 && (
        <p className="kd-review-note" role="status">
          All of this is committed already, with nothing left to push.
        </p>
      )}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <EmptyState scene="same" line="No changes in this scope. Claude's edits show here as it makes them.">
          {/* The narrower scopes can be empty while the session changed files; Whole session shows them. */}
          {(scope === "turn" || scope === "looked" || scope === "review") && (
            <Button variant="secondary" onClick={() => setScope("session")}>
              Whole session
            </Button>
          )}
        </EmptyState>
      )}
      {files.length > 0 && (
        <ReviewBody
          files={
            <FileList
              files={files}
              here={inView.file?.path}
              isViewed={(f) => isViewed(viewed, f)}
              isChanged={(f) => isChanged(viewed, f)}
              onToggleViewed={toggle}
              onMarkAll={mark}
              comments={commentsByFile(drafts)}
              onPick={pick}
              onOpen={(f) => open(sessionId, f.path, f.hunks[0]?.newStart ?? null)}
              filter={filter}
              mac={mac}
            />
          }
          filesShown
          rail={null}
          railShown={false}
        >
          <div ref={inView.onShown} className="kd-review-main">
            <WithRuler file={inView.file} notes={drafts.map((d) => ({ ...d, kind: "draft" }))} whole={inView.whole}>
              <section
                ref={diffs}
                className="kd-review-diffs"
                aria-label="Diffs"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
                tabIndex={0}
                data-view-focus
                onScroll={inView.onScroll}
                onFocus={inView.onFocus}
              >
                {files.map((f) => (
                  <ReviewedFile
                    key={f.path}
                    file={f}
                    folded={isViewed(viewed, f)}
                    viewed={isViewed(viewed, f)}
                    changed={isChanged(viewed, f)}
                    drafts={drafts.filter((d) => d.path === f.path)}
                    writing={writing?.path === f.path ? writing : null}
                    acts={acts}
                    revert={revertHunk}
                    onOpen={openFile}
                    split={split}
                    mac={mac}
                  />
                ))}
                <SelectionComment onWrite={write} />
              </section>
            </WithRuler>
            <footer className="kd-review-legend">
              {(selecting ? selectionKeys(mac) : legendOf(mac)).map(([keys, what]) => (
                <span key={what}>
                  {keys} {what}
                </span>
              ))}
            </footer>
          </div>
        </ReviewBody>
      )}
    </section>
  );
}

/** A file's draft comments and the one being written; a read-only diff (a teammate's pull request) has none. */
export type FileComments = {
  drafts: DraftComment[];
  writing: Spot | null;
  /** The lines Claude is asked about in a box under them (RX15), marked while it is open. */
  asked?: Spot | null;
  onWrite: (spot: Spot | null) => void;
  onAdd: (draft: DraftComment) => void;
  onDiscard: (draft: DraftComment) => void;
  /** What a suggested change's mini diff says of where it goes, such as that the author can apply it. */
  suggestedNote?: string;
};

/** What a review asks of a file's diff: `goTo` a line of the file now, opening the gap that hides it. */
export type FileDiffHandle = { goTo: (line: number, land: (row: HTMLElement) => void) => void };

type FileDiffProps = {
  ref?: Ref<FileDiffHandle>;
  file: FileDiff;
  folded: boolean;
  comments?: FileComments;
  /**
   * What else shows under a line, such as teammates' threads on a pull request; `linesAt` reads the new side's lines
   * from one line to another, null where the diff doesn't hold them all.
   */
  notesAt?: (spot: Spot, linesAt: (from: number, to: number) => string[] | null) => ReactNode;
  /** Whether a line has a dot in the gutter, as one Claude suggests a comment on does. */
  markAt?: (spot: Spot) => boolean;
  /** Draw the file now, near the view or not: it holds notes or drafts that keys like N walk to. */
  keepDrawn?: boolean;
  /** The file's lines now, read when a gap is first opened. */
  lines: () => Promise<string[]>;
  /** Told how many lines the file has, once they are read. */
  onRead?: (count: number) => void;
  /** Takes one hunk back out of the file; the diff reads again once it is done. None for a read-only diff. */
  revert?: (hunk: Hunk) => Promise<void>;
  /** Old and new side by side instead of one column. */
  split: boolean;
  /**
   * The hunks folded to their head, by their place in the file (zc in a pull request's review): their lines go, and
   * what shows under them (threads, drafts, suggestions) stays, under the head.
   */
  shut?: ReadonlySet<number> | undefined;
  /** Whether the file is marked viewed, and its header's Viewed box; none where a diff isn't reviewed. */
  viewed?: { on: boolean; changed: boolean; onToggle: () => void };
  /** Opens the file in Antigravity at a line (null: its top); none where MoonVane has no folder for it. */
  onOpen?: (line: number | null) => Promise<void>;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

/** What a file's diff tells the review it is in. */
type FileActs = Pick<FileComments, "onWrite" | "onAdd" | "onDiscard"> & {
  onToggle: (file: FileDiff) => void;
  lines: (file: FileDiff) => Promise<string[]>;
  onRead: (file: FileDiff, count: number) => void;
};

/** The review's functions for its files, in one ref: they are other ones at each draw, which would draw every file. */
export function useFileActs(acts: FileActs): RefObject<FileActs> {
  const latest = useRef(acts);
  latest.current = acts;
  return latest;
}

type ReviewedFileProps = Pick<
  FileDiffProps,
  "file" | "folded" | "split" | "shut" | "mac" | "notesAt" | "markAt" | "keepDrawn"
> &
  Pick<FileComments, "drafts" | "writing" | "asked" | "suggestedNote"> & {
    viewed: boolean;
    changed: boolean;
    acts: RefObject<FileActs>;
    /** Where the review finds the file's handle, by path. */
    views?: RefObject<Map<string, FileDiffHandle>>;
    revert?: (path: string, hunk: Hunk) => Promise<void>;
    onOpen?: ((path: string, line: number | null) => Promise<void>) | undefined;
  };

/** Whether two props say the same; the drafts are filtered out anew at each draw, so of a list each entry counts. */
const isSame = (a: unknown, b: unknown) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

const sameProps = (was: ReviewedFileProps, now: ReviewedFileProps) =>
  (Object.keys({ ...was, ...now }) as (keyof ReviewedFileProps)[]).every((name) => isSame(was[name], now[name]));

/** A file in a review, drawn again only when something about it changed: a review can have a thousand. */
export const ReviewedFile = memo(function ReviewedFile(props: ReviewedFileProps) {
  const { file, viewed, changed, acts, views, revert, onOpen, ...diff } = props;
  const { drafts, writing, asked = null, suggestedNote, ...shown } = diff;
  return (
    <FileDiffView
      {...shown}
      file={file}
      ref={(view) => {
        if (view) views?.current.set(file.path, view);
        else views?.current.delete(file.path);
      }}
      viewed={{ on: viewed, changed, onToggle: () => acts.current.onToggle(file) }}
      comments={{
        ...{ drafts, writing, asked },
        onWrite: (spot) => acts.current.onWrite(spot),
        onAdd: (d) => acts.current.onAdd(d),
        onDiscard: (d) => acts.current.onDiscard(d),
        ...(suggestedNote !== undefined && { suggestedNote }),
      }}
      lines={() => acts.current.lines(file)}
      onRead={(count) => acts.current.onRead(file, count)}
      {...(revert && { revert: (hunk: Hunk) => revert(file.path, hunk) })}
      {...(onOpen && { onOpen: (line: number | null) => onOpen(file.path, line) })}
    />
  );
}, sameProps);

// Past this many rows a file's diff starts folded: a generated file can't stall the review.
const LARGE = 1000;

/** The file's lines now, for the gaps between hunks: read once, the first time one opens. */
type Whole =
  { state: "unread" } | { state: "reading" } | { state: "read"; lines: string[] } | { state: "error"; message: string };

/** The hunk asked about (Revert, then Revert this change?), being reverted, or that failed to. */
type Reverting = { hunk: Hunk; state: "asking" | "reverting" } | { hunk: Hunk; state: "error"; message: string } | null;

/**
 * Whether a file's rows are drawn: rows, colours and word marks only for a file near the viewport, so a long review
 * stays quick to open and scroll; a very large diff or a generated file waits for Show.
 */
function useDrawn(article: RefObject<HTMLElement | null>, file: FileDiff, keepDrawn: boolean) {
  const near = useNear(article, ".kd-review-diffs");
  const size = file.hunks.reduce((n, h) => n + h.lines.length, 0);
  const [showLarge, setShowLarge] = useState(false);
  const large = (size > LARGE || isGenerated(file)) && !showLarge && !keepDrawn;
  const foldedAs = `${isGenerated(file) ? "Generated" : "Large diff"} · ${size.toLocaleString("en")} ${size === 1 ? "line" : "lines"}`;
  return { foldedAs, large, drawn: (near || keepDrawn) && !large, setShowLarge };
}

/** How far a line's wrapped rows sit in: 4ch past its own indentation. */
export const hangOf = (text: string): string => `${indentOf(text) + 4}ch`;

/** W wraps or unwraps the file the focus is in; letters typed in a comment are text. */
function isWrapKey(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "w") return false;
  return !typing(e.target);
}

/**
 * ← and → scroll an unwrapped file's lines from its header or the file itself, where ]f and Wrap leave the focus; from
 * inside the lines, the browser scrolls them.
 */
function scrollLines(e: KeyboardEvent): boolean {
  const by = { ArrowLeft: -40, ArrowRight: 40 }[e.key];
  if (by === undefined || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  const lines = e.currentTarget.querySelector(".kd-review-lines");
  if (!lines || lines.contains(e.target as Element)) return false;
  lines.scrollLeft += by;
  return true;
}

/**
 * A file's Wrap: its unified lines wrap until W or the header's Wrap unwraps them; split lines always wrap, and a file
 * that shows no lines (folded, or binary) shows no Wrap.
 */
function useWrap(split: boolean, folded: boolean, binary: boolean) {
  const [wrap, setWrap] = useState(true);
  const toggle = () => setWrap(!wrap);
  return {
    // The article's data-wrap, which the CSS wraps by.
    data: wrap && !split ? true : undefined,
    button: split || folded || binary ? null : { on: wrap, toggle },
    onKeyDown: (e: KeyboardEvent) => {
      if (split) return;
      if (!wrap && scrollLines(e)) {
        e.preventDefault();
        return;
      }
      if (!isWrapKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      toggle();
    },
  };
}

/**
 * Marking a file viewed partway through it folds it, and the pane would be left as far down as the file was long, past
 * files not read yet: it goes back to the folded file's header instead.
 */
function useStayOnFold(article: RefObject<HTMLElement | null>, folded: boolean) {
  const was = useRef(folded);
  // Whether the pane's top was inside the file, measured as the diffs scroll: once it folds, a file that was wholly
  // above the pane looks the same as one that was being read.
  const reading = useRef(false);
  useEffect(() => {
    const el = article.current;
    const pane = el?.closest(".kd-review-diffs");
    if (!el || !pane) return;
    const measure = () => {
      const top = pane.getBoundingClientRect().top;
      const file = el.getBoundingClientRect();
      reading.current = file.top < top && file.bottom > top;
    };
    measure();
    pane.addEventListener("scroll", measure, { passive: true });
    return () => pane.removeEventListener("scroll", measure);
  }, [article]);
  useLayoutEffect(() => {
    if (folded && !was.current && reading.current) article.current?.scrollIntoView?.({ block: "start" });
    was.current = folded;
  }, [article, folded]);
}

/**
 * The new side's line at the top of a file's lines while its header is stuck: the first one below the header and the
 * sticky scroll line under it. Null while the file's own top is in sight.
 */
function topLineOf(article: HTMLElement, pane: Element): number | null {
  const head = article.querySelector(".kd-review-file-head");
  const file = article.getBoundingClientRect();
  const paneTop = pane.getBoundingClientRect().top;
  // Only the file under the pane's top has its rows measured: every drawn file listens as the diffs scroll.
  if (!head || file.top >= paneTop || file.bottom <= paneTop) return null;
  // jsdom has no stylesheet, so no row height: the line measured there is the one right under the header.
  const stickyLine = Number.parseFloat(getComputedStyle(article).getPropertyValue("--diff-head")) || 0;
  const below = head.getBoundingClientRect().bottom + stickyLine;
  const rows = article.querySelectorAll<HTMLElement>(".kd-review-row[data-line]");
  // Rows run down the file in order, so the first one reaching below the line is found by halving.
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((rows[mid]?.getBoundingClientRect().bottom ?? 0) > below) hi = mid;
    else lo = mid + 1;
  }
  const line = rows[lo]?.dataset.line;
  return line === undefined ? null : Number(line);
}

/** `topLineOf` the file, measured again as the diffs scroll, while `on`. */
function useTopLine(article: RefObject<HTMLElement | null>, on: boolean): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const el = article.current;
    const pane = el?.closest(".kd-review-diffs");
    if (!on || !el || !pane) {
      setTop(null);
      return;
    }
    const measure = () => setTop(topLineOf(el, pane));
    measure();
    pane.addEventListener("scroll", measure, { passive: true });
    return () => pane.removeEventListener("scroll", measure);
  }, [article, on]);
  return top;
}

/**
 * Sticky scroll (RX14): the declarations around the top line while the file is drawn, not folded, and its header is
 * stuck. They are found in the whole file, read the first time the file is scrolled into, since its hunks leave out the
 * declarations above them; a file with no grammar has none, and a file with no gaps is all in its hunks.
 */
function useStickyScroll(p: {
  article: RefObject<HTMLElement | null>;
  file: FileDiff;
  on: { drawn: boolean; folded: boolean };
  enclosingOf: (line: number) => EnclosingLine[];
  /** Reads the file the first time it is scrolled into; a read that failed is tried again only from a gap's button. */
  readWhole: () => void;
  whole: Whole["state"];
}): EnclosingLine[] {
  const { article, file, on, enclosingOf, readWhole, whole } = p;
  const top = useTopLine(article, on.drawn && !on.folded);
  const stuck = top !== null;
  const reads = languageOf(file.path) !== null && gapsOf(file).length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read when the file is scrolled into, not on every render.
  useEffect(() => {
    if (stuck && reads && whole === "unread") readWhole();
  }, [stuck, reads]);
  return top === null ? [] : enclosingOf(top);
}

/**
 * Goes to a line of the file now: `land` gets its row, once the gap that holds the line is open and drawn. A gap that
 * can't be read says so in the file, and nothing lands.
 */
function useGoToLine(
  article: RefObject<HTMLElement | null>,
  file: FileDiff,
  whole: Whole["state"],
  openGap: (gap: Gap) => void,
) {
  const [going, setGoing] = useState<{ line: number; land: (row: HTMLElement) => void } | null>(null);
  const rowAt = (line: number) => article.current?.querySelector<HTMLElement>(`.kd-review-row[data-line="${line}"]`);
  // After each render: the row is there once its gap's lines are drawn.
  useLayoutEffect(() => {
    if (going === null) return;
    const row = rowAt(going.line);
    if (row) going.land(row);
    // Given up on once the read ends without the line, so a later read doesn't jump there.
    if (row || whole === "read" || whole === "error") setGoing(null);
  });
  return (line: number, land: (row: HTMLElement) => void) => {
    const row = rowAt(line);
    if (row) {
      land(row);
      return;
    }
    const gap = gapsOf(file).find((g) => g.from <= line && (g.to === null || line <= g.to));
    if (!gap) return;
    setGoing({ line, land });
    openGap(gap);
  };
}

/**
 * Opens the gaps a picked range crosses, so the lines they hide show, marked as the others are. What opens may push the
 * box down out of sight: it is brought back into view.
 */
function useRangeGaps(
  article: RefObject<HTMLElement | null>,
  file: FileDiff,
  range: Spot | null,
  gaps: { open: ReadonlySet<number>; whole: Whole["state"]; openGap: (gap: Gap) => void },
) {
  const { open, whole, openGap } = gaps;
  const opening = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per range; a gap stays open after.
  useEffect(() => {
    const closed = range ? gapsIn(file, range).filter((g) => !open.has(g.before)) : [];
    if (closed.length > 0) opening.current = true;
    closed.forEach(openGap);
  }, [range && `${range.removed} ${linesOf(range)}`]);
  // After each render: the lines are there once the file is read.
  useLayoutEffect(() => {
    if (!opening.current || whole === "unread" || whole === "reading") return;
    if (whole === "read" && range && gapsIn(file, range).some((g) => !open.has(g.before))) return;
    opening.current = false;
    const at = document.activeElement;
    if (article.current?.contains(at))
      at?.closest(".kd-review-box, .kd-ask-under")?.scrollIntoView?.({ block: "nearest" });
  });
}

/** One file's hunks, with the unchanged lines between them a click away; a viewed file folds to its header. */
/**
 * The new side's lines from one line to another, from the diff or the whole file once read; null where neither holds
 * them all. `picked` is those of the comment being written on new lines, for a suggested change (RX17). A range can run
 * over lines the diff folds away, so then it reads the whole file.
 */
function usePicked(file: FileDiff, whole: Whole, writing: Spot | null | undefined, readWhole: () => void) {
  const newLines = useMemo(
    () => new Map(file.hunks.flatMap((h) => h.lines.flatMap((l) => (l.new === undefined ? [] : [[l.new, l.text]])))),
    [file],
  );
  const linesAt = (from: number, to: number): string[] | null => {
    const read = whole.state === "read" ? whole.lines : [];
    const at: string[] = [];
    for (let n = from; n <= to; n++) {
      const text = newLines.get(n) ?? read[n - 1];
      if (text === undefined) return null;
      at.push(text);
    }
    return at;
  };
  const onNew = writing && !writing.removed ? writing : null;
  const picked = onNew ? linesAt(onNew.line, lastLine(onNew)) : null;
  const missing = onNew !== null && picked === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: readWhole reads the file once, however often it's called.
  useEffect(() => {
    if (missing) readWhole();
  }, [missing]);
  return { linesAt, picked };
}

/** The highest line number the file shows, on either side: its last hunk's, or its last line's once that gap is open. */
function lastShown(file: FileDiff, open: ReadonlySet<number>, whole: Whole): number {
  const last = file.hunks.at(-1);
  if (!last) return 0;
  const end = { old: last.oldStart + last.oldLines - 1, new: last.newStart + last.newLines - 1 };
  const after = open.has(file.hunks.length) && whole.state === "read" ? whole.lines.length - end.new : 0;
  return Math.max(end.old, end.new) + after;
}

/** A file's lines are one text field with a cursor, of which Split opens one side at a time. */
const isField = (file: FileDiff, drawn: boolean) => drawn && file.hunks.length > 0;

export function FileDiffView(props: FileDiffProps) {
  const {
    ref,
    file,
    folded,
    comments,
    notesAt,
    markAt,
    keepDrawn = false,
    lines,
    onRead,
    revert,
    split,
    shut,
    viewed,
    onOpen,
    mac = isMac(),
  } = props;
  const { note, copy, open: opening } = useNote();
  // The file opens where its first change is.
  const firstLine = file.hunks[0]?.newStart ?? null;
  const openAt = opener(file, onOpen, opening);
  const openFile = () => openAt?.(firstLine);
  const [whole, setWhole] = useState<Whole>({ state: "unread" });
  const article = useRef<HTMLElement>(null);
  const { foldedAs, large, drawn, setShowLarge } = useDrawn(article, file, keepDrawn);
  const colours = useColours(drawn ? file : null, whole.state === "read" ? whole.lines : null);
  const marks = useMemo(
    () => (drawn ? new Map(file.hunks.flatMap((h) => [...marksOf(h.lines)])) : new Map<Line, never>()),
    [file, drawn],
  );
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [reverting, setReverting] = useState<Reverting>(null);
  // An added or deleted file is all one hunk: taking it out is reverting the file, which this doesn't do.
  const revertable = revert && (file.status === "modified" || file.status === "renamed");
  // A new or deleted file is all one kind of line, so a tint would say nothing: the bar and the gutter mark its rows.
  const wholeFile = file.status === "added" || file.status === "deleted";
  const spotOf = (l: Line): Spot => ({ path: file.path, line: l.new ?? l.old ?? 0, removed: l.kind === "del" });
  const lineTarget = useLineTarget();
  const wrap = useWrap(split, folded, file.binary);
  useStayOnFold(article, folded);
  useHoveredName(article);
  useNameUses(article);
  const writes = useCodeField(article);
  const field = isField(file, drawn);
  const range = usePickRange(article, comments);
  useMarked(article, range.held, "held");
  // The file changed: its lines and gaps are of the version before.
  const blob = useRef(file.blob);
  useLayoutEffect(() => {
    if (blob.current === file.blob) return;
    blob.current = file.blob;
    setWhole({ state: "unread" });
    setOpen(new Set());
  }, [file.blob]);
  const readWhole = () => {
    if (whole.state !== "unread" && whole.state !== "error") return;
    setWhole({ state: "reading" });
    lines().then(
      (read) => {
        if (blob.current !== file.blob) return;
        setWhole({ state: "read", lines: read });
        onRead?.(read.length);
      },
      (err: unknown) => blob.current === file.blob && setWhole({ state: "error", message: errorText(err) }),
    );
  };

  const { linesAt, picked } = usePicked(file, whole, comments?.writing, readWhole);

  const openGap = (gap: Gap) => {
    setOpen((was) => new Set(was).add(gap.before));
    readWhole();
  };

  useRangeGaps(article, file, range.settled, { open, whole: whole.state, openGap });

  const goTo = useGoToLine(article, file, whole.state, openGap);
  useImperativeHandle(ref, () => ({ goTo }));

  const enclosing = useStickyScroll({
    article,
    file,
    on: { drawn, folded },
    enclosingOf: colours.enclosingOf,
    readWhole,
    whole: whole.state,
  });

  /**
   * One line: the + that comments on it, and the line. `side` picks the numbers a split diff shows, and `guides` is how
   * far its indent guides run.
   */
  const cell = (l: Line, side: "both" | "old" | "new", hunk: Hunk | undefined, guides: number, commentable = true) => {
    const spot = spotOf(l);
    const newNo = side === "old" ? undefined : l.new;
    return (
      <div
        // Drawn afresh once an input method wrote in the lines.
        key={`${side} ${writes}`}
        className="kd-review-row"
        style={{ "--hang": hangOf(l.text), "--guides": `${guides}ch` } as CSSProperties}
        ref={lineTarget.track({ line: l, side, hunk, commentable })}
        {...range.row(l, side, spot, commentable)}
        // The new side's line, which the sticky scroll line follows.
        data-line={newNo}
        data-target={lineTarget.isTarget(l, side) || undefined}
        data-suggested={(commentable && markAt?.(spot)) || undefined}
      >
        <DiffLine
          kind={l.kind === "context" ? "ctx" : l.kind}
          oldNo={side === "new" ? undefined : l.old}
          newNo={newNo}
          wholeFile={wholeFile}
        >
          {runsOf(marked(colours.tokensOf(l), marks.get(l) ?? [])).map((run, i) => {
            const words = run.map((t, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its run is its identity.
              <Fragment key={j}>
                {t.role ? (
                  <Code kind={t.role} inside={t.in}>
                    {t.text}
                  </Code>
                ) : (
                  t.text
                )}
              </Fragment>
            ));
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a run's place in its line is its identity.
              <Fragment key={i}>{run[0]?.marked ? <mark className="kd-diff-mark">{words}</mark> : words}</Fragment>
            );
          })}
          {/* An empty line's place for the cursor. */}
          {l.text === "" && <br />}
        </DiffLine>
      </div>
    );
  };

  /** What shows under a line: its notes from outside the diff, then its drafts. */
  const notes = (l: Line) => {
    const spot = spotOf(l);
    return (
      <>
        {notesAt?.(spot, linesAt)}
        {comments && <Drafts comments={comments} spot={spot} picked={picked} mac={mac} />}
      </>
    );
  };

  // Lines only change when the whole list is replaced, so a line's place is its identity.
  const rows = (ls: readonly Line[], key: string, hunk?: Hunk) => {
    const columns = guidesOf(ls);
    const guides = new Map(ls.map((l, i) => [l, columns[i] ?? 0]));
    const guidesAt = (l: Line) => guides.get(l) ?? 0;
    return split
      ? splitRows(ls).map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: see above.
          <Fragment key={`${key} ${i}`}>
            {r.left ? (
              cell(r.left, "old", hunk, guidesAt(r.left), r.left !== r.right)
            ) : (
              <div className="kd-review-empty" contentEditable={false} />
            )}
            {r.right ? (
              cell(r.right, "new", hunk, guidesAt(r.right))
            ) : (
              <div className="kd-review-empty" contentEditable={false} />
            )}
            <div className="kd-review-span" data-under="old" contentEditable={false}>
              {r.left && r.left !== r.right && notes(r.left)}
            </div>
            <div className="kd-review-span" contentEditable={false}>
              {r.right && notes(r.right)}
            </div>
          </Fragment>
        ))
      : ls.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: see above.
          <div key={`${key} ${i}`}>
            {cell(l, "both", hunk, guidesAt(l))}
            <div className="kd-review-span" contentEditable={false}>
              {notes(l)}
            </div>
          </div>
        ));
  };

  const gaps = new Map(gapsOf(file).map((g) => [g.before, g]));
  const gapView = (before: number) => {
    const gap = gaps.get(before);
    if (!gap) return null;
    if (open.has(before) && whole.state === "read") {
      return rows(gapLines(gap, whole.lines), `gap ${before}`);
    }
    const size = gap.to === null ? null : gap.to - gap.from + 1;
    return (
      <button
        key={`gap ${before}`}
        type="button"
        className="kd-review-gap"
        contentEditable={false}
        data-line={gap.from}
        disabled={open.has(before) && whole.state === "reading"}
        onClick={() => openGap(gap)}
      >
        {size === null ? "Show the rest of the file" : `Show ${size} unchanged ${size === 1 ? "line" : "lines"}`}
      </button>
    );
  };

  return (
    <article
      ref={article}
      className="kd-review-file"
      data-focus-back
      aria-label={file.path}
      tabIndex={-1}
      data-wrap={wrap.data}
      style={numbersTo(lastShown(file, open, whole))}
      onKeyDown={wrap.onKeyDown}
      onMouseDown={(e) => {
        selectFrom(e);
        range.onMouseDown(e);
      }}
      onCopy={copyCode}
    >
      <FileHeader
        file={file}
        onTop={() => article.current && goToTop(article.current)}
        {...(openAt ? { onOpen: openFile } : {})}
        wrap={wrap.button}
        {...(viewed ? { viewed } : {})}
        enclosing={enclosing}
        onGoTo={(line) => goTo(line, (row) => row.scrollIntoView?.({ block: "start" }))}
      />
      {note}
      <BinaryDiff file={file} shown={!folded && drawn} />
      {!folded && large && (
        <p className="kd-review-note">
          {foldedAs}{" "}
          <Button variant="quiet" onClick={() => setShowLarge(true)}>
            Show
          </Button>
        </p>
      )}
      {!folded && colours.error && (
        <p className="kd-review-error" role="alert">
          {colours.error}
        </p>
      )}
      {!folded && whole.state === "error" && (
        <p className="kd-review-error" role="alert">
          {whole.message}
        </p>
      )}
      {!folded && (
        <LinesMenu
          path={file.path}
          field={field}
          lines={lineTarget}
          spotOf={spotOf}
          actions={{
            comment: comments?.onWrite,
            open: openAt,
            copy: (text) => void copy(text, "the line"),
            revert: revertable ? (hunk) => setReverting({ hunk, state: "asking" }) : undefined,
          }}
        >
          {file.hunks.map((h, i) => (
            <div key={`${h.oldStart},${h.newStart}`} className="kd-review-hunk" data-split={split || undefined}>
              {gapView(i)}
              <div
                className="kd-review-hunk-head"
                contentEditable={false}
                tabIndex={-1}
                data-line={file.status === "deleted" ? h.oldStart : h.newStart}
              >
                <span className="kd-review-hunk-range">
                  @@ −{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@ {h.section}
                </span>
                {revertable && <RevertHunk hunk={h} reverting={reverting} onChange={setReverting} revert={revert} />}
                <span className="kd-review-hunk-count">
                  hunk {i + 1} of {file.hunks.length}
                  {shut?.has(i) && " · folded"}
                </span>
              </div>
              {reverting?.hunk === h && reverting.state === "error" && (
                <p className="kd-review-error" role="alert" contentEditable={false}>
                  {reverting.message}
                </p>
              )}
              {shut?.has(i) ? (
                h.lines.map((l, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in its hunk is its identity.
                  <div key={j} className="kd-review-span" contentEditable={false}>
                    {notes(l)}
                  </div>
                ))
              ) : drawn ? (
                rows(h.lines, "line", h)
              ) : (
                // The rows, plain and unseen, until they are drawn: a wrapped line takes the height it will take, so the
                // scrollbar and jumps stay where they will be.
                <div className="kd-review-rows-later" aria-hidden="true" inert>
                  {!large && laterRows(h.lines, split, file.status === "deleted")}
                </div>
              )}
            </div>
          ))}
          <div className="kd-review-hunk" data-split={split || undefined}>
            {gapView(file.hunks.length)}
          </div>
        </LinesMenu>
      )}
    </article>
  );
}

/** A line before it is drawn: its text alone, where its drawn row puts it, so it takes the height it will take. */
const later = (l: Line, deleted: boolean) => (
  <div
    className="kd-review-later"
    style={{ "--hang": hangOf(l.text) } as CSSProperties}
    // The line along the file, which the overview ruler scrolls to.
    data-line={deleted ? l.old : l.new}
  >
    <code className="kd-diff-code">{l.text}</code>
  </div>
);

/** A hunk's lines before they are drawn, unified or in the split's pairs. */
function laterRows(ls: readonly Line[], split: boolean, deleted: boolean) {
  // biome-ignore lint/suspicious/noArrayIndexKey: lines only change when the whole list is replaced.
  if (!split) return ls.map((l, i) => <Fragment key={i}>{later(l, deleted)}</Fragment>);
  return splitRows(ls).map((r, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: lines only change when the whole list is replaced.
    <Fragment key={i}>
      {r.left ? later(r.left, deleted) : <div className="kd-review-empty" />}
      {r.right ? later(r.right, deleted) : <div className="kd-review-empty" />}
    </Fragment>
  ));
}

/**
 * A file's header, stuck to the top of the diffs while any of the file shows: its path, what happened to it and how
 * much, Open in Antigravity, Wrap, and Viewed. Its name goes to the file's top.
 */
function FileHeader(props: {
  file: FileDiff;
  onTop: () => void;
  onOpen?: () => void;
  wrap: { on: boolean; toggle: () => void } | null;
  viewed?: { on: boolean; changed: boolean; onToggle: () => void };
  enclosing: EnclosingLine[];
  onGoTo: (line: number) => void;
}) {
  const { file, onTop, onOpen, wrap, viewed, enclosing, onGoTo } = props;
  const named = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path;
  const folders = file.path.split("/");
  const name = folders.pop();
  return (
    <header className="kd-review-file-head">
      <div className="kd-review-file-what">
        <h3 className="kd-review-file-name">
          {/* The label is the path the crumbs show, so voice control finds the button by its words. */}
          <button type="button" className="kd-review-file-path" aria-label={named} onClick={onTop}>
            {file.oldPath && <span className="kd-review-crumb">{file.oldPath} →</span>}
            {folders.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a path's folders only change with the whole path.
              <Fragment key={i}>
                <span className="kd-review-crumb">{f}</span>
                <span className="kd-review-crumb" aria-hidden="true">
                  ›
                </span>
              </Fragment>
            ))}
            <span className="kd-review-crumb-name">{name}</span>
          </button>
        </h3>
        <FileState file={file} />
        {viewed?.changed && <span className="kd-pill kd-file-changed">changed since you viewed it</span>}
      </div>
      {onOpen && (
        // The label starts with the words on the button, so voice control finds it by them.
        <Button variant="quiet" aria-label={`Open in Antigravity: ${file.path}`} onClick={onOpen}>
          Open in Antigravity <span aria-hidden="true">↗</span>
        </Button>
      )}
      {wrap && (
        <Button variant="quiet" kbd="W" aria-pressed={wrap.on} onClick={wrap.toggle}>
          Wrap
        </Button>
      )}
      {viewed && (
        <label className="kd-review-viewed">
          <input type="checkbox" aria-label={`Viewed ${file.path}`} checked={viewed.on} onChange={viewed.onToggle} />
          Viewed <Kbd keys="V" />
        </label>
      )}
      {enclosing.length > 0 && <StickyScroll enclosing={enclosing} onGoTo={onGoTo} />}
    </header>
  );
}

/** The declarations around the top line, outermost first, each a link to its line, the name it gives in --fg. */
function StickyScroll({ enclosing, onGoTo }: { enclosing: EnclosingLine[]; onGoTo: (line: number) => void }) {
  return (
    <nav className="kd-review-sticky-scroll" aria-label="Enclosing declarations">
      {enclosing.map((s, i) => {
        const at = s.label.indexOf(s.name);
        return (
          <Fragment key={s.line}>
            {i > 0 && <span aria-hidden="true">›</span>}
            <button type="button" className="kd-review-sticky-link" onClick={() => onGoTo(s.line)}>
              {at < 0 ? (
                s.label
              ) : (
                <>
                  {s.label.slice(0, at)}
                  <span className="kd-review-sticky-name">{s.name}</span>
                  {s.label.slice(at + s.name.length)}
                </>
              )}
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}

const STATES: Record<FileDiff["status"], [string, "done" | "error" | undefined]> = {
  added: ["new file", "done"],
  deleted: ["deleted", "error"],
  // Not "changed": the file list says that of a file changed since you viewed it.
  modified: ["modified", undefined],
  renamed: ["renamed", undefined],
};

/** What happened to a file and how many lines it adds and takes away. */
function FileState({ file }: { file: FileDiff }) {
  const [word, state] = STATES[file.status];
  return (
    <span className="kd-pill kd-review-file-state" data-state={state}>
      {word}
      {(file.added > 0 || file.removed > 0) && <span aria-hidden="true">·</span>}
      {file.added > 0 && <span data-kind="add">+{file.added}</span>}
      {file.removed > 0 && <span data-kind="del">−{file.removed}</span>}
    </span>
  );
}

/** A line's draft comments and the box being written on it. */
export function Drafts({
  comments,
  spot,
  picked,
  mac,
  quoted = false,
}: {
  comments: FileComments;
  spot: Spot;
  /** The new side's lines the box is on, for a suggested change; null on removed lines, or while they're read. */
  picked: string[] | null;
  mac: boolean;
  /** Whether a draft says which code it is on, where the file isn't there to mark it in, as in Overview's steps. */
  quoted?: boolean;
}) {
  const { drafts, writing, onWrite, onAdd, onDiscard, suggestedNote } = comments;
  return (
    <>
      {drafts
        .filter((d) => under(d, spot))
        .map((d) => (
          <DraftCard
            key={`${placeKey(d)} ${d.text}`}
            draft={d}
            quoted={quoted}
            note={suggestedNote}
            onDiscard={() => onDiscard(d)}
          />
        ))}
      {writing && under(writing, spot) && (
        // Another range is another box, so it takes the focus as it opens.
        <CommentBox
          key={placeKey(writing)}
          spot={writing}
          picked={picked}
          note={suggestedNote}
          mac={mac}
          onAdd={onAdd}
          onCancel={() => onWrite(null)}
        />
      )}
    </>
  );
}

/** A comment you wrote, whose code lights up in the file while the card is pointed at or has the focus. */
function DraftCard(props: { draft: DraftComment; quoted: boolean; note: string | undefined; onDiscard: () => void }) {
  const { draft, quoted, note, onDiscard } = props;
  const card = useRef<HTMLElement>(null);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  // A comment on one line whole stands right under it, so only what is less or more than that stays marked.
  const rests = draft.part !== undefined || draft.end !== undefined;
  useMarked(card, draft, pointed || focused ? "held" : rests ? "quiet" : null);
  return (
    <article
      ref={card}
      className="kd-comment kd-review-draft"
      onMouseEnter={() => setPointed(true)}
      onMouseLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <DraftHead at={draft} />
      {quoted && <Quote part={draft.part} />}
      <CommentText text={draft.text} before={draft.before ?? null} note={note} />
      <span>
        <Button variant="quiet" onClick={onDiscard}>
          Discard
        </Button>
      </span>
    </article>
  );
}

/** The code a comment on part of its lines is about, where its file isn't there to mark it in. */
export const Quote = ({ part }: { part: Part | undefined }) =>
  part ? <blockquote className="kd-review-quote">{part.text}</blockquote> : null;

/** Whose comment it is, and which lines one on a range covers; one on a single line sits under it. */
const DraftHead = ({ at }: { at: Spot }) => (
  <header className="kd-comment-head kd-review-draft-head">
    <span>You · draft{at.end !== undefined && ` lines ${linesOf(at)}`}</span>
    <span>only you see it</span>
  </header>
);

/** A hunk's Revert: asks once, then takes the hunk out of the file. */
function RevertHunk({
  hunk,
  reverting,
  onChange,
  revert,
}: {
  hunk: Hunk;
  reverting: Reverting;
  onChange: (r: Reverting) => void;
  revert: (hunk: Hunk) => Promise<void>;
}) {
  const mine = reverting?.hunk === hunk ? reverting.state : null;
  const go = () => {
    onChange({ hunk, state: "reverting" });
    revert(hunk).catch((err: unknown) => onChange({ hunk, state: "error", message: errorText(err) }));
  };
  if (mine === "asking" || mine === "reverting")
    return (
      <span className="kd-review-hunk-actions">
        <span>Revert this change?</span>
        <Button variant="quiet" disabled={mine === "reverting"} onClick={() => onChange(null)}>
          Cancel
        </Button>
        <Button variant="secondary" disabled={mine === "reverting"} onClick={go}>
          Revert
        </Button>
      </span>
    );
  return (
    <span className="kd-review-hunk-actions">
      <Button variant="quiet" onClick={() => onChange({ hunk, state: "asking" })}>
        Revert hunk
      </Button>
    </span>
  );
}

/**
 * A suggested change as a mini diff (RX17): the lines commented on taken out, the block's lines put in, coloured as the
 * diff is. Without the lines it was written on (a teammate's, on lines the diff doesn't show), only what goes in.
 */
export function SuggestedChange(props: {
  before: readonly string[] | null;
  after: readonly string[];
  note?: string | undefined;
}) {
  // The lines lose the indentation they all share, as the board draws them, so a deep method's lines don't wrap.
  const all = [...(props.before ?? []), ...props.after].filter((l) => l.trim() !== "");
  const shared = Math.min(...all.map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0));
  const cut = Number.isFinite(shared) ? shared : 0;
  const row = (kind: "del" | "add", line: string, i: number) => {
    const text = line.slice(cut);
    return (
      // Lines can repeat, so a line's place is its identity.
      <div key={`${kind}${i}`} className="kd-suggested-line" data-kind={kind}>
        <span className="kd-suggested-sign" aria-hidden="true">
          {kind === "del" ? "−" : "+"}
        </span>
        {/* The tint and the sign say it to the eye only. */}
        <span className="kd-sr-only">{kind === "del" ? "Out: " : "In: "}</span>
        {text}
      </div>
    );
  };
  return (
    <figure className="kd-suggested" aria-label="Suggested change">
      <figcaption className="kd-suggested-head">
        <span>Suggested change</span>
        {props.note && <span>{props.note}</span>}
      </figcaption>
      {props.before?.map((l, i) => row("del", l, i))}
      {props.after.map((l, i) => row("add", l, i))}
    </figure>
  );
}

/** A draft's text, with its suggested change, if any, as a mini diff under the words. */
function CommentText({ text, before, note }: { text: string; before: string[] | null; note?: string | undefined }) {
  const suggested = suggestionOf(text);
  if (!suggested) return <p className="kd-review-comment">{text}</p>;
  return (
    <>
      {suggested.prose && <p className="kd-review-comment">{suggested.prose}</p>}
      <SuggestedChange before={before} after={suggested.after} note={note} />
    </>
  );
}

/** Writing one comment: ⌘↵ adds it as a draft, ⌘G puts the picked lines in a suggested change, Escape drops it. */
function CommentBox({
  spot,
  picked,
  note,
  mac,
  onAdd,
  onCancel,
}: {
  spot: Spot;
  picked: string[] | null;
  note: string | undefined;
  mac: boolean;
  onAdd: (d: DraftComment) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const suggested = suggestionOf(text);
  // A suggested change replaces its lines whole, so that is what its comment is on.
  const at = suggested ? wholeLines(spot) : spot;
  useMarked(input, at, "held");
  const add = () => {
    if (text.trim()) onAdd({ ...at, text, ...(suggested && picked ? { before: picked } : {}) });
  };
  // On its own lines where the caret is, so the words around it stay as they were.
  const suggest = () => {
    const box = input.current;
    if (!box || !picked) return;
    const [from, to] = [box.selectionStart, box.selectionEnd];
    const head = text.slice(0, from);
    const tail = text.slice(to);
    const block = `${head && !head.endsWith("\n") ? "\n" : ""}${suggestionBlock(picked)}${tail.startsWith("\n") ? "" : "\n"}`;
    setText(`${head}${block}${tail}`);
    box.focus();
  };
  return (
    <div className="kd-comment kd-review-draft kd-review-box">
      <DraftHead at={at} />
      <textarea
        className="kd-review-input"
        data-writing=""
        aria-label={`Comment on ${spot.path} ${spot.end === undefined ? "line" : "lines"} ${linesOf(spot)}`}
        ref={input}
        // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to write in it.
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The review's own ⌘↵ must not send while a comment is being written.
          e.stopPropagation();
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            add();
          }
          if (windowKey(e.nativeEvent, mac) === "g" && !spot.removed) {
            e.preventDefault();
            suggest();
          }
        }}
      />
      {suggested && <SuggestedChange before={picked} after={suggested.after} note={note} />}
      <span className="kd-review-box-actions">
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!text.trim()} onClick={add}>
          Add to my review
        </Button>
        {!spot.removed && (
          <Button variant="secondary" kbd={modKey(mac, "G")} disabled={!picked} onClick={suggest}>
            Suggestion
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </div>
  );
}
