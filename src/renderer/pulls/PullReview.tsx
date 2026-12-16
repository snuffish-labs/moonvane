import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { FileDiff } from "../../diff.js";
import type { InboxPull } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";
import { FileRow } from "../../ui/components/Diff.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { FileDiffView, isChanged, isViewed, STATUS, type Viewed } from "../review/ReviewView.js";
import { inReadOrder } from "./read-order.js";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; files: FileDiff[] };

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Pull request ids repeat across organizations and repositories, so viewed marks are kept by all three. */
const keyOf = (p: InboxPull) => `${p.organization}/${p.repositoryId}/${p.id}`;
// Kept while the page lives, so going back to the inbox and opening the pull request again keeps them.
const viewedByPull = new Map<string, Viewed>();
const NONE: Viewed = new Map();

/**
 * A teammate's pull request in the review view (plan M3 R4b): its latest iteration's files and diff, read-only. You
 * can mark files viewed and read the lines around a change; comments and a vote stay in Azure DevOps for now.
 */
export function PullReview({
  pull,
  diff,
  lines,
  onBack,
}: {
  pull: InboxPull;
  /** The bridge's `kladler.pulls.diff`. */
  diff: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<FileDiff[]>;
  /** The bridge's `kladler.pulls.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (blob: string) => Promise<string[]>;
  /** Back to the inbox. */
  onBack: () => void;
}) {
  const key = keyOf(pull);
  const { organization, repositoryId, id, head } = pull;
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [split, setSplit] = useState(false);
  const [viewed, setViewedNow] = useState<Viewed>(() => viewedByPull.get(key) ?? NONE);

  // Read again only when the branch moves, not on every sync that hands over a new copy of the same pull request.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `head` is read only to load again after a push.
  useEffect(() => {
    let current = true;
    setLoaded({ state: "loading" });
    diff({ organization, repositoryId, id }).then(
      (files) => current && setLoaded({ state: "ready", files }),
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, organization, repositoryId, id, head]);

  const files = loaded.state === "ready" ? inReadOrder(loaded.files, pull.firstRead) : [];
  const toggle = (f: FileDiff) => {
    const next = new Map(viewed);
    if (isViewed(viewed, f)) next.delete(f.path);
    else next.set(f.path, f.blob);
    viewedByPull.set(key, next);
    setViewedNow(next);
  };

  // V: as in a session's review, the file the focus is in, else the first one not viewed yet. Escape: the inbox.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onBack();
      return;
    }
    if (e.key.toLowerCase() !== "v") return;
    e.preventDefault();
    const path = (e.target as Element).closest(".kd-review-file")?.getAttribute("aria-label");
    const file = files.find((f) => f.path === path) ?? files.find((f) => !isViewed(viewed, f));
    if (file) toggle(file);
  };

  // Review changes unmounts the button that had focus: take it here, so Esc and V work at once.
  const root = useRef<HTMLElement>(null);
  useEffect(() => root.current?.focus(), []);

  const seen = files.filter((f) => isViewed(viewed, f)).length;
  return (
    <section ref={root} className="kd-review" aria-label={`Review !${pull.id}`} tabIndex={-1} onKeyDown={onKeyDown}>
      <header className="kd-review-bar">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          Pull requests
        </Button>
        <span className="kd-review-pull">
          !{pull.id} {pull.title}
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
        {files.length > 0 && (
          <span className="kd-review-count">
            {seen} of {files.length} viewed <Kbd keys="V" />
          </span>
        )}
        <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps ↗
        </a>
      </header>
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes from Azure DevOps…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <p className="kd-review-note">This pull request changes no files.</p>
      )}
      {files.length > 0 && (
        <div className="kd-review-body">
          <nav className="kd-review-files" aria-label="Changed files">
            {files.map((f) => (
              <FileRow
                key={f.path}
                status={STATUS[f.status]}
                name={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                adds={f.added}
                dels={f.removed}
                viewed={isViewed(viewed, f)}
                changed={isChanged(viewed, f)}
                onToggleViewed={() => toggle(f)}
              />
            ))}
          </nav>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys. */}
          <section className="kd-review-diffs" aria-label="Diffs" tabIndex={0}>
            {files.map((f) => (
              <FileDiffView
                key={f.path}
                file={f}
                folded={isViewed(viewed, f)}
                lines={() => lines(f.blob ?? "")}
                split={split}
              />
            ))}
          </section>
        </div>
      )}
    </section>
  );
}
