// Your comments on a session's work and where each shows (plans RV4 and RV5): in the changes, or in a file that Claude
// left as it was, which then stands among them.

import type { FileDiff } from "@moonvane/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../error-text.js";
import { fileOf, placeIn } from "./answer-places.js";
import type { DraftComment, SentComment, Spot } from "./comments.js";
import { inListOrder } from "./tree.js";
import { type ShownFile, unchangedFile } from "./unchanged.js";

/** The comments a session keeps, what tells it that you are done with one, and what its files are now. */
export type SentKept = {
  sent: readonly SentComment[] | undefined;
  /** You are done with the comment of that number. */
  settle: (sessionId: string, n: number) => Promise<void>;
  /** The git blob id of each file as Review read the folder, null for one that isn't there. */
  blobs: (sessionId: string, paths: string[]) => Promise<(string | null)[]>;
};

/** Where each comment shows, by its number, null for one with no line here; null while the changes are being read. */
type Places = ReadonlyMap<number, Spot | null> | null;

type Reads = {
  lines: (sessionId: string, blob: string) => Promise<string[]>;
  blobs: SentKept["blobs"];
};
type Found = {
  places: Places;
  /** The files that aren't among the changes and hold a comment. */
  left: FileDiff[];
  error: string | null;
  /** The changes this was found for. */
  of: readonly FileDiff[] | null;
};
const NONE: readonly SentComment[] = [];
const NOTHING: Found = { places: null, left: [], error: null, of: null };

/** `sent` as it was while it says the same: the session's record comes anew each time anything in it changes. */
function useSame(sent: readonly SentComment[]): readonly SentComment[] {
  const key = JSON.stringify(sent);
  const [kept, setKept] = useState({ key, sent });
  if (kept.key === key) return kept.sent;
  setKept({ key, sent });
  return sent;
}

/** The place of a comment in the changes, whose files are `files`; none for one on another file. */
async function placeInChanges(
  c: SentComment,
  files: readonly FileDiff[],
  linesOf: (blob: string) => Promise<string[]>,
) {
  const file = fileOf(c, files);
  if (!file) return null;
  // Unread, its lines can still be among the ones the change took out.
  const now = file.blob === null || file.binary ? [] : await linesOf(file.blob).catch(() => []);
  return placeIn(c, file, now);
}

/** The files with comments that aren't among the changes, as they are now, and where the comments show in them. */
async function findLeft(
  sent: readonly SentComment[],
  blobsOf: (paths: string[]) => Promise<(string | null)[]>,
  linesOf: (blob: string) => Promise<string[]>,
) {
  const paths = [...new Set(sent.map((c) => c.path))];
  const blobs = paths.length > 0 ? await blobsOf(paths) : [];
  const read = paths.map(async (path, i) => {
    const blob = blobs[i];
    if (!blob) return null;
    const now = await linesOf(blob);
    const bare = unchangedFile({ path, blob, now }, []);
    const on = sent.flatMap((of) => {
      const at = of.path === path ? placeIn(of, bare, now) : null;
      return at ? [{ of, at }] : [];
    });
    return on.length > 0 ? { file: unchangedFile({ path, blob, now }, on), on } : null;
  });
  return (await Promise.all(read)).filter((f) => f !== null);
}

/** Your comments in `files`, the changes shown, or null while they are being read, and which one is open. `found`: findings, which show likewise. */
export function useTold(props: {
  sessionId: string;
  kept: SentKept;
  found: readonly SentComment[];
  files: readonly FileDiff[] | null;
  lines: Reads["lines"];
}) {
  const { sessionId, kept, files } = props;
  const all = useSame([...(kept.sent ?? []), ...props.found]);
  const [openN, setOpenN] = useState<number | null>(null);
  const [its, setIts] = useState(NOTHING);
  const reads = useRef<Reads>({ lines: props.lines, blobs: kept.blobs });
  reads.current = { lines: props.lines, blobs: kept.blobs };
  useEffect(() => {
    let current = true;
    if (files === null) return setIts(NOTHING);
    const linesOf = (blob: string) => reads.current.lines(sessionId, blob);
    const find = async (): Promise<Found> => {
      const inChanges = all.map(async (c) => [c.n, await placeInChanges(c, files, linesOf)] as const);
      const places = new Map(await Promise.all(inChanges));
      const elsewhere = all.filter((c) => !fileOf(c, files));
      try {
        const left = await findLeft(elsewhere, (paths) => reads.current.blobs(sessionId, paths), linesOf);
        for (const { of, at } of left.flatMap((f) => f.on)) places.set(of.n, at);
        return {
          places,
          left: inListOrder(
            left.map((f) => f.file),
            null,
          ),
          error: null,
          of: files,
        };
      } catch (err) {
        // The answers then stand over the files.
        return {
          places,
          left: [],
          error: `Couldn't read the files Claude left as they were: ${errorText(err)}`,
          of: files,
        };
      }
    };
    void find().then((now) => {
      if (current) setIts(now);
    });
    return () => {
      current = false;
    };
  }, [all, files, sessionId]);
  return { sent: kept.sent ?? NONE, found: props.found, openN, setOpenN, ...its, isRead: its.of === files };
}

export type Told = ReturnType<typeof useTold>;

/**
 * The files Claude left as they were that show, `words` saying since when: each until you have settled the answers on it,
 * and for as long as a finding, the open one, a draft or a box you write in (`at`) is there. None that is among `files`
 * by now.
 */
export function useLeft(
  { left, sent, found, openN }: Told,
  files: readonly FileDiff[],
  { drafts, at, words }: { drafts: readonly DraftComment[]; at: readonly ({ path: string } | null)[]; words: string },
): ShownFile[] {
  const stays = new Set([
    ...sent.filter((c) => (c.answer && !c.settled) || c.n === openN).map((c) => c.path),
    ...[...found, ...drafts].map((d) => d.path),
    ...at.flatMap((spot) => (spot ? [spot.path] : [])),
  ]);
  const paths = left.map((f) => f.path).filter((path) => stays.has(path) && !fileOf({ path }, files));
  const key = JSON.stringify(paths);
  return useMemo(() => {
    const shown = new Set(JSON.parse(key));
    return left.filter((f) => shown.has(f.path)).map((f) => ({ ...f, unchanged: words }));
  }, [left, key, words]);
}
