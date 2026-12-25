// Review of a cloud session (decision 1546, board CL-done): what its branch changed since it left the branch it started
// from, read from the folder's clone. It only reads: the session is written to on claude.ai, so it takes no comments,
// and nothing is reverted or opened in an editor, since no folder here holds these files.

import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, typing } from "../keys.js";
import { letGo } from "../review/code-field.js";
import { useSplit } from "../review/code-look.js";
import { Diffs, useDiffs } from "../review/Diffs.js";
import { FileList } from "../review/FileList.js";
import { ReviewBody } from "../review/panels.js";
import "../review/review.css";
import { readViewed, writeViewed } from "../review/session-kept.js";
import { inListOrder } from "../review/tree.js";
import { isChanged, isViewed, type Viewed } from "../review/viewed.js";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; files: FileDiff[] };

/** J K move between hunks, [ ] between files, as in a session's review. */
const WALK: Record<string, { to: "change" | "file"; step: 1 | -1 }> = {
  j: { to: "change", step: 1 },
  k: { to: "change", step: -1 },
  "]": { to: "file", step: 1 },
  "[": { to: "file", step: -1 },
};

/** What a key does in the review; letters typed in the filter are text. */
function keyOf(e: KeyboardEvent): "viewed" | "filter" | (typeof WALK)[string] | null {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.shiftKey && e.key.toLowerCase() === "p") return "filter";
  if (typing(e.target) || mod || e.altKey || e.shiftKey) return null;
  return e.key.toLowerCase() === "v" ? "viewed" : (WALK[e.key] ?? null);
}

const NONE: Viewed = new Map();
const NO_COMMENTS: ReadonlyMap<string, number> = new Map();

export function CloudReview(props: {
  session: CloudRow;
  /** The bridge's `moonvane.cloud.diff`. */
  diff: (id: string) => Promise<FileDiff[]>;
  /** The bridge's `moonvane.cloud.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (id: string, blob: string) => Promise<string[]>;
  /** Goes back to the session's view. */
  onBack: () => void;
  mac?: boolean;
}) {
  const { session, diff, lines, onBack, mac = isMac() } = props;
  const { id } = session;
  const sha = session.pushed?.sha;
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [split, setSplit] = useSplit();
  const [viewed, setViewedNow] = useState(NONE);
  const [viewedError, setViewedError] = useState<string | null>(null);

  // Read again when the branch has a new commit: the review is of what GitHub has now. What shows stays until the
  // new changes are read, as a session's review keeps its place over a round.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sha` is what says the branch changed.
  useEffect(() => {
    let current = true;
    setLoaded((was) => (was.state === "ready" ? was : { state: "loading" }));
    diff(id).then(
      (files) => current && setLoaded({ state: "ready", files }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, id, sha]);

  // The marks are kept under the session's id, which its row keeps across launches.
  useEffect(() => {
    try {
      setViewedNow(readViewed(id));
      setViewedError(null);
    } catch (err) {
      setViewedNow(NONE);
      setViewedError(`Couldn't read which files you viewed: ${errorText(err)}`);
    }
  }, [id]);

  const mark = (marked: FileDiff[], on: boolean) => {
    const next = new Map(viewed);
    for (const f of marked) {
      if (on) next.set(f.path, f.blob);
      else next.delete(f.path);
    }
    try {
      writeViewed(id, next);
      setViewedError(null);
    } catch (err) {
      setViewedError(`Couldn't keep which files you viewed: ${errorText(err)}`);
    }
    setViewedNow(next);
  };
  const toggle = (f: FileDiff) => mark([f], !isViewed(viewed, f));

  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  const diffs = useDiffs(files, viewed);
  const filter = useRef<HTMLInputElement>(null);

  const onKeyDown = (e: KeyboardEvent) => {
    if (letGo(e)) return;
    const key = keyOf(e);
    if (!key) return;
    e.preventDefault();
    if (key === "filter") filter.current?.focus();
    else if (key === "viewed") {
      const file = diffs.fileForV(e.target as Element);
      if (file) toggle(file);
    } else diffs.move(key.to, key.step, false);
  };

  return (
    <section className="kd-review" aria-label="Review the branch" onKeyDown={onKeyDown}>
      <header className="kd-review-bar">
        <h2 className="kd-review-title">Review</h2>
        <span>
          {session.branch} against {session.from}
        </span>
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
          <Button variant="secondary" kbd={modKey(mac, "R", true)} onClick={onBack}>
            Back to the session
          </Button>
        </span>
      </header>
      <p className="kd-review-note">
        This is what {cloudHost(session.repository)} has of the branch. You write to the session on claude.ai, so this
        review takes no comments.
      </p>
      {viewedError && (
        <p className="kd-review-error" role="alert">
          {viewedError}
        </p>
      )}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <EmptyState scene="same" line={`${session.branch} has the same files as ${session.from}.`} />
      )}
      {files.length > 0 && (
        <ReviewBody
          files={
            <FileList
              files={files}
              here={diffs.inView.file?.path}
              isViewed={(f) => isViewed(viewed, f)}
              isChanged={(f) => isChanged(viewed, f)}
              onToggleViewed={toggle}
              onMarkAll={mark}
              comments={NO_COMMENTS}
              onPick={(f) => diffs.go({ path: f.path, line: null })}
              filter={filter}
              mac={mac}
            />
          }
          filesShown
          rail={null}
          railShown={false}
        >
          <div className="kd-review-main">
            <Diffs
              of={diffs}
              acts={{ onToggle: toggle, lines: (f) => lines(id, f.blob ?? "") }}
              writing={null}
              notes={[]}
              file={(f) => ({ folded: isViewed(viewed, f), drafts: [], split, mac })}
            />
            <footer className="kd-review-legend">
              {[
                ["J K", "hunk"],
                ["[ ]", "file"],
                ["V", "viewed"],
                [modKey(mac, "P"), "find file"],
              ].map(([keys, what]) => (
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
