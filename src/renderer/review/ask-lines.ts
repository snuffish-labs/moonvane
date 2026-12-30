// Asking Claude about lines of a review's diff (RX15): which lines, the question being written, and where the box goes.
// The box itself, which shows the conversation, comes from the view, since this folder knows no session.

import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { isKey } from "../bound-keys.js";
import { typing } from "../keys.js";
import { type DraftComment, lastLine, type Spot } from "./comments.js";

/** The shortcut that asks: in a session's review it is the message box's own, since both go to the same Claude. */
export type AskKey = "pull.ask" | "session.message";

/** The way to ask about lines, from beside a selection and a line's menu, and the shortcut that does the same. */
export type AskAct = { open: (lines: Spot) => void; key: AskKey };

type LinesAt = (from: number, to: number) => string[] | null;

/** The numbers and words of a file's lines on one side, as its hunks have them. */
const sideOf = (file: FileDiff | undefined, removed: boolean): Map<number, string> =>
  new Map(
    (file?.hunks ?? [])
      .flatMap((h) => h.lines)
      .flatMap((l) => {
        const no = removed ? l.old : l.new;
        return no === undefined ? [] : [[no, l.text] as const];
      }),
  );

/** What the lines read; null where the diff doesn't hold them all. */
function codeAt(at: Spot, files: readonly FileDiff[], linesAt: LinesAt): string[] | null {
  if (!at.removed) return linesAt(at.line, lastLine(at));
  const side = sideOf(
    files.find((f) => f.path === at.path),
    true,
  );
  const old = Array.from({ length: lastLine(at) - at.line + 1 }, (_, i) => side.get(at.line + i));
  return old.every((text) => text !== undefined) ? old : null;
}

/**
 * `about` where its code, `then`, stands in the file now: the nearest place that reads so, as when Claude edited the
 * file above it. `known` is one the diff may not hold; null when there is none.
 */
export function standsAt(file: FileDiff | undefined, about: Spot, then: string, known?: number): Spot | null {
  return nearest(sideOf(file, about.removed), about, then, known);
}

/** `standsAt` in the whole of a file as it is now, for lines between the hunks, which the diff doesn't hold. */
export const standsIn = (lines: readonly string[], about: Spot, then: string): Spot | null =>
  nearest(new Map(lines.map((text, i) => [i + 1, text])), about, then);

function nearest(side: ReadonlyMap<number, string>, about: Spot, then: string, known?: number): Spot | null {
  const code = then.split("\n");
  const places = [...side.keys()].filter((line) => code.every((text, i) => side.get(line + i) === text));
  if (known !== undefined) places.unshift(known);
  const [first, ...more] = places;
  if (first === undefined) return null;
  const away = (line: number) => Math.abs(line - about.line);
  const line = more.reduce((best, at) => (away(at) < away(best) ? at : best), first);
  return { ...about, line, ...(about.end !== undefined && { end: about.end + line - about.line }) };
}

/**
 * Where the box about `at` goes once Claude has changed its lines: as far under the nearest line above that is still in
 * the diff as it was, and at a line the diff shows. `then` is the file's diff before, `now` the one after.
 */
export function rewrittenAt(then: FileDiff | undefined, now: FileDiff | undefined, at: Spot): Spot {
  const was = sideOf(then, at.removed);
  const side = sideOf(now, at.removed);
  let line = at.line;
  for (let above = at.line - 1; was.has(above); above--) {
    const text = was.get(above);
    const [same, ...more] = [...side].filter(([, t]) => t === text);
    // A line such as a brace says nothing of where it was.
    if (!same || more.length > 0) continue;
    line = same[0] + at.line - above;
    break;
  }
  const [first, ...rest] = side.keys();
  if (first === undefined) return at;
  const start = rest.reduce((best, no) => (Math.abs(no - line) < Math.abs(best - line) ? no : best), first);
  let end = start;
  while (end - start < lastLine(at) - at.line && side.has(end + 1)) end++;
  return { path: at.path, removed: at.removed, line: start, ...(end > start && { end }) };
}

/**
 * Whether a question about `about`, whose lines read `then` when it was asked, is about the lines at `at`, which read
 * `now`. Lines that read otherwise are other ones, whatever their numbers. Until both are known, the numbers say it.
 */
function isAbout(about: Spot, then: string | null, at: Spot, now: string | null, file: FileDiff | undefined): boolean {
  if (sameLines(about, at)) return then === null || now === null || then === now;
  if (about.path !== at.path || about.removed !== at.removed || then === null || then !== now) return false;
  return standsAt(file, about, then, at.line)?.line === at.line;
}

const sameLines = (a: Spot, b: Spot) =>
  a.path === b.path && a.removed === b.removed && a.line === b.line && lastLine(a) === lastLine(b);

/** What the box under the lines is given, and tells. */
export type AskBoxProps = {
  at: Spot;
  code: string[] | null;
  /** The lines read otherwise when the box opened. */
  rewritten: boolean;
  /** Whether a question about these lines, which read that when it was asked, is one about the box's. */
  isHere: (about: Spot, then: string | null) => boolean;
  text: string;
  onText: (text: string) => void;
  /** Whether the question's box shows: when it opens, and for each one more. */
  writing: boolean;
  onWriting: (on: boolean) => void;
  takesFocus: () => boolean;
  asks: number;
  /** Makes Claude's answer a draft comment on the lines. */
  onDraft: (answer: string) => void;
  onClose: () => void;
  /** Told once the diff holds the lines, and when they read otherwise. */
  onRead: () => void;
  /** Gives the review the focus the box had as it goes. */
  refocus: () => void;
};

/** The lines asked about in a review, and the question being written, which moves along to other lines. */
export function useAskLines(props: {
  files: readonly FileDiff[];
  /** Draws the box; none where there is no session to ask. */
  box: ((props: AskBoxProps) => ReactNode) | undefined;
  key: AskKey;
  onDraft: (draft: DraftComment) => void;
  refocus: () => void;
}) {
  const { files, box, key, onDraft, refocus } = props;
  const [at, setAt] = useState<Spot | null>(null);
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(true);
  // Counts each time the box should take the focus, so one drawn anew, as when its file unfolds, leaves it alone.
  const [asks, setAsks] = useState(0);
  const focused = useRef(0);
  // What the lines read when the box opened; null until the diff holds them all.
  const read = useRef<string[] | null>(null);
  // A session's box stays when its lines are changed, for what they read before too; a push closes a pull request's.
  const stays = key === "session.message";
  const [before, setBefore] = useState<readonly { at: Spot; code: string }[]>([]);
  const write = (on: boolean) => {
    setWriting(on);
    setAsks((n) => n + 1);
  };
  const open = (lines: Spot) => {
    window.getSelection()?.removeAllRanges();
    read.current = null;
    setBefore([]);
    setAt(lines);
    write(true);
  };
  /** The box, under the last line it is about. */
  const under = (spot: Spot, linesAt: LinesAt): ReactNode => {
    if (!box || !at || !sameLines({ path: at.path, line: lastLine(at), removed: at.removed }, spot)) return null;
    const code = codeAt(at, files, linesAt);
    const now = code?.join("\n") ?? null;
    const last = read.current?.join("\n") ?? null;
    const isOther = last !== null && last !== now;
    const were = stays && isOther ? [...before, { at, code: last }] : before;
    const file = files.find((f) => f.path === at.path);
    return box({
      at,
      code,
      rewritten: were.length > 0,
      isHere: (about, then) =>
        isAbout(about, then, at, now, file) || were.some((w) => isAbout(about, then, w.at, w.code, file)),
      text,
      onText: setText,
      writing,
      onWriting: write,
      takesFocus: () => {
        const due = focused.current !== asks;
        focused.current = asks;
        return due;
      },
      asks,
      onDraft: (answer) => {
        setAt(null);
        onDraft({ ...at, text: answer, ...(code && { before: code }) });
      },
      onClose: () => setAt(null),
      onRead: () => {
        // A push or an edit put other code at these numbers, which nobody picked.
        if (isOther && !stays) setAt(null);
        setBefore(were);
        read.current = code;
      },
      refocus,
    });
  };
  return {
    at,
    /** The lines asked about and what they read, to find them again in another read of the file; null with none. */
    asked: () => (at && read.current ? { ...at, before: read.current } : null),
    isAt: (lines: Spot) => at !== null && sameLines(at, lines),
    /** They stand elsewhere in the file now. */
    moveTo: ({ path, line, end, removed }: Spot) => {
      setAt({ path, line, removed, ...(end !== undefined && { end }) });
      // Drawn anew under another line, it takes back the focus it had.
      if (document.activeElement?.closest(".kd-ask-under")) setAsks((n) => n + 1);
    },
    /** Claude has changed them in the file, whose diff was read again. */
    rewrittenIn: (now: readonly FileDiff[]) => {
      if (!at) return;
      const fileIn = (all: readonly FileDiff[]) => all.find((f) => f.path === at.path);
      setAt(rewrittenAt(fileIn(files), fileIn(now), at));
      if (document.activeElement?.closest(".kd-ask-under")) setAsks((n) => n + 1);
    },
    /** Gives the focus to the open box, whose keys then work, else back to the code. */
    refocus: () => (at ? setAsks((n) => n + 1) : refocus()),
    open,
    /** `open`, where there is a session to ask. */
    ask: box && { open, key },
    /** Opens it on what was said of lines that read `code` then. */
    openAgain: (lines: Spot, code: string | null) => {
      read.current = code?.split("\n") ?? null;
      setBefore([]);
      setAt(lines);
      write(false);
    },
    /** Its key in the box makes the answer a comment. It comes after the motions, so ]c and zc still end in their own c. */
    onKey: (e: KeyboardEvent): boolean => {
      if (!isKey(e.nativeEvent, "pull.commentAnswer") || typing(e.target)) return false;
      const under = (e.target as Element).closest(".kd-ask-under");
      if (!under) return false;
      e.preventDefault();
      under.querySelector<HTMLElement>("[data-ask-comment]")?.click();
      return true;
    },
    /** What a file's diff takes while it is asked about: the lines to mark, and the box under them. */
    onFile: (path: string) => (at?.path === path ? { asked: at, boxAt: under, keepDrawn: true } : {}),
    under,
  };
}
