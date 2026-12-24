// MoonVane's Review tab (plan step 6b2, 6c): what Claude changed in one session, as a file list and a unified diff, with
// line comments that Approve or Request changes sends to the session as one message.

import type { FileDiff, Hunk } from "@moonvane/core";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReviewScope } from "../../main/sessions/review.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import type { WorkLeft } from "../../ui/components/SessionRow.js";
import { isMac, modKey, typing } from "../keys.js";
import { backToCode, goToTop, isSelecting, letGo, useCursor } from "./code-field.js";
import {
  commentsByFile,
  type DraftComment,
  isBefore,
  isEnd,
  isPart,
  reviewMessage,
  type Spot,
  type Verdict,
} from "./comments.js";
import { ReviewedFile, useFileActs } from "./FileDiffView.js";
import { FileList } from "./FileList.js";
import { useFileInView } from "./in-view.js";
import { errorText } from "./menus.js";
import { move } from "./move.js";
import { ReviewBody } from "./panels.js";
import { WithRuler } from "./Ruler.js";
import { backToWriting, commentOnSelection } from "./range.js";
import { SelectionComment } from "./SelectionComment.js";
import { inListOrder } from "./tree.js";
import { isChanged, isViewed, type Viewed } from "./viewed.js";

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

// Kept per session while the page lives, so switching sessions or tabs, which remounts the view, keeps it.
const viewedBySession = new Map<string, Viewed>();
const NONE: Viewed = new Map();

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
