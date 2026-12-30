// The way from a question in the session's chat to the lines it is about (AQ3): Review finds them by their code, in the
// scope it shows, else in a wider one, and opens what was said of them again.

import type { FileDiff } from "@moonvane/core";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ReviewScope } from "../../main/sessions/review.js";
import { standsAt, standsIn, type useAskLines } from "./ask-lines.js";
import { lastLine, linesOf, type Spot } from "./comments.js";
import type { useDiffs } from "./Diffs.js";
import { isViewed } from "./viewed.js";

/** The lines a question in the chat is about, and what they read then. */
export type AskedAt = { asked: Spot; code: string | null };

/** `from`: the scope it started in, to go back to when the lines are nowhere; `left`: those still to look in. */
type Finding = AskedAt & { from: ReviewScope; left: readonly ReviewScope[] };

type Read = (blob: string) => Promise<string[]>;

/** Where the lines stand among `files` now, those between the hunks too; null when they don't. */
async function placeIn(files: readonly FileDiff[], { asked, code }: AskedAt, read: Read) {
  const file = files.find((f) => f.path === asked.path);
  if (!file) return null;
  const inDiff = code === null ? asked : standsAt(file, asked, code);
  if (inDiff) return { file, lines: inDiff };
  if (code === null || asked.removed || file.status === "deleted" || file.binary || !file.blob) return null;
  // A file that can't be read has no lines to go to, and pressing the place again tries again.
  const now = await read(file.blob).catch((): string[] => []);
  const lines = standsIn(now, asked, code);
  return lines && { file, lines };
}

export function useFindAsked(props: {
  /**
   * The files read for what the view asks for now; null while they are being read. A read fails for a branch in a
   * repository without a main one, and the lines may still be in another scope.
   */
  files: readonly FileDiff[] | "failed" | null;
  scope: ReviewScope;
  onScope: (scope: ReviewScope) => void;
  /** A file's lines by its blob id. */
  read: Read;
  of: ReturnType<typeof useDiffs>;
  openAgain: ReturnType<typeof useAskLines>["openAgain"];
}) {
  const { files, scope } = props;
  const [finding, setFinding] = useState<Finding | null>(null);
  const [gone, setGone] = useState<Spot | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (!finding || !files) return;
    let current = true;
    void placeIn(files === "failed" ? [] : files, finding, latest.current.read).then((found) => {
      if (!current) return;
      const { of, openAgain, onScope } = latest.current;
      const [next, ...left] = finding.left.filter((s) => s !== scope);
      if (!found && next) {
        onScope(next);
        return setFinding({ ...finding, left });
      }
      setFinding(null);
      if (!found) {
        onScope(finding.from);
        return setGone(finding.asked);
      }
      const { file, lines } = found;
      if (isViewed(of.viewed, file)) of.reveal(file);
      // First and at once: a file that Claude left as it was may show only for this.
      flushSync(() => openAgain(lines, finding.code));
      of.go({ path: file.path, line: lastLine(lines), removed: lines.removed }, true);
    });
    return () => {
      current = false;
    };
  }, [finding, files, scope]);
  return {
    find: (at: AskedAt) => {
      setGone(null);
      setFinding({ ...at, from: scope, left: ["session", "branch"] });
    },
    /** For another scope or place to look at: what was being looked for no longer matters. */
    clear: () => {
      setFinding(null);
      setGone(null);
    },
    note: gone && (
      <p className="kd-review-note" role="status">
        The lines you asked about, {gone.path}:{linesOf(gone)}, aren't in these changes any more.
      </p>
    ),
  };
}
