// The way from a question in the session's chat to the lines it is about (AQ3): Review finds them by their code, in the
// scope it shows, else in a wider one, and opens what was said of them again.

import type { FileDiff } from "@moonvane/core";
import { useEffect, useState } from "react";
import type { ReviewScope } from "../../main/sessions/review.js";
import { standsAt, type useAskLines } from "./ask-lines.js";
import { lastLine, linesOf, type Spot } from "./comments.js";
import type { useDiffs } from "./Diffs.js";
import { isViewed } from "./viewed.js";

/** The lines a question in the chat is about, and what they read then. */
export type AskedAt = { asked: Spot; code: string | null };

/** `left`: the scopes still to look in, narrow to wide. */
type Finding = AskedAt & { left: readonly ReviewScope[] };

type Found = { file: FileDiff; lines: Spot } | { scope: ReviewScope; left: readonly ReviewScope[] } | null;

/** Where the lines are among the files of `scope`, else the scope to look in next; null when they are nowhere. */
function lookIn(files: readonly FileDiff[], scope: ReviewScope, { asked, code, left }: Finding): Found {
  const file = files.find((f) => f.path === asked.path);
  const lines = file && (code === null ? asked : standsAt(file, asked, code));
  if (file && lines) return { file, lines };
  const [next, ...after] = left.filter((s) => s !== scope);
  if (next) return { scope: next, left: after };
  // Lines between the hunks aren't in the diff until their gap opens, which the box does.
  return file ? { file, lines: asked } : null;
}

export function useFindAsked(props: {
  /** The files read for what the view asks for now; null while they are being read. */
  files: readonly FileDiff[] | null;
  failed: boolean;
  scope: ReviewScope;
  onScope: (scope: ReviewScope) => void;
  of: ReturnType<typeof useDiffs>;
  openAgain: ReturnType<typeof useAskLines>["openAgain"];
}) {
  const { files, failed, scope, onScope, of, openAgain } = props;
  const [finding, setFinding] = useState<Finding | null>(null);
  const [gone, setGone] = useState<Spot | null>(null);
  useEffect(() => {
    if (failed) setFinding(null);
    if (!finding || failed || !files) return;
    const found = lookIn(files, scope, finding);
    if (found && "scope" in found) {
      onScope(found.scope);
      return setFinding({ ...finding, left: found.left });
    }
    setFinding(null);
    if (!found) return setGone(finding.asked);
    const { file, lines } = found;
    if (isViewed(of.viewed, file)) of.reveal(file);
    of.go({ path: file.path, line: lastLine(lines), removed: lines.removed }, true);
    openAgain(lines, finding.code);
  }, [finding, files, failed, scope, onScope, of, openAgain]);
  return {
    find: (at: AskedAt) => {
      setGone(null);
      setFinding({ ...at, left: ["session", "branch"] });
    },
    clear: () => setGone(null),
    note: gone && (
      <p className="kd-review-note" role="status">
        The lines you asked about, {gone.path}:{linesOf(gone)}, aren't in these changes any more.
      </p>
    ),
  };
}
