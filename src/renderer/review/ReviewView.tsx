// Klådler's Review tab (plan step 6b2): what Claude changed in one session, as a file list and a unified diff.

import { useEffect, useState } from "react";
import type { FileDiff } from "../../diff.js";
import type { ReviewScope } from "../../review.js";
import { Code, DiffLine, FileRow } from "../../ui/components/Diff.js";
import { familyOf, tokenize } from "./syntax.js";

const SCOPES: { scope: ReviewScope; label: string }[] = [
  { scope: "turn", label: "This turn" },
  { scope: "session", label: "Whole session" },
  { scope: "branch", label: "Branch vs main" },
];

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; files: FileDiff[] };

const STATUS = { added: "A", deleted: "D", modified: "M", renamed: "M" } as const;

type ReviewProps = {
  sessionId: string;
  /** The bridge's `kladler.review.diff`. */
  diff: (sessionId: string, scope: ReviewScope) => Promise<FileDiff[]>;
};

export function ReviewView({ sessionId, diff }: ReviewProps) {
  const [scope, setScope] = useState<ReviewScope>("session");
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set());

  // What was viewed belongs to one session's review; another session can change a file of the same name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the reset runs because the session changed.
  useEffect(() => setViewed(new Set()), [sessionId]);

  useEffect(() => {
    let current = true;
    setLoaded({ state: "loading" });
    diff(sessionId, scope).then(
      (files) => current && setLoaded({ state: "ready", files }),
      (err: unknown) =>
        current && setLoaded({ state: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, sessionId, scope]);

  const toggle = (path: string) =>
    setViewed((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const files = loaded.state === "ready" ? loaded.files : [];
  const seen = files.filter((f) => viewed.has(f.path)).length;
  return (
    <section className="kd-review" aria-label="Review changes">
      <header className="kd-review-bar">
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
        {loaded.state === "ready" && files.length > 0 && (
          <span className="kd-review-count">
            {seen} of {files.length} viewed
          </span>
        )}
      </header>
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && <p className="kd-review-note">No changes in this scope.</p>}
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
                viewed={viewed.has(f.path)}
                changed={false}
                onToggleViewed={() => toggle(f.path)}
              />
            ))}
          </nav>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys. */}
          <section className="kd-review-diffs" aria-label="Diffs" tabIndex={0}>
            {files.map((f) => (
              <FileDiffView key={f.path} file={f} folded={viewed.has(f.path)} />
            ))}
          </section>
        </div>
      )}
    </section>
  );
}

/** One file's hunks; a viewed file folds to its header. */
function FileDiffView({ file, folded }: { file: FileDiff; folded: boolean }) {
  const family = familyOf(file.path);
  return (
    <article className="kd-review-file" aria-label={file.path}>
      <h3 className="kd-review-file-name">{file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}</h3>
      {!folded && file.binary && <p className="kd-review-note">Binary file, not shown.</p>}
      {!folded &&
        file.hunks.map((h) => (
          <div key={`${h.oldStart},${h.newStart}`} className="kd-review-hunk">
            <div className="kd-review-hunk-head">
              @@ −{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@ {h.section}
            </div>
            {h.lines.map((l, i) => (
              <DiffLine
                // Lines have no identity of their own; a hunk's lines only change when the whole list is replaced.
                // biome-ignore lint/suspicious/noArrayIndexKey: the index is the line's place in an immutable hunk.
                key={i}
                kind={l.kind === "context" ? "ctx" : l.kind}
                oldNo={l.old}
                newNo={l.new}
              >
                {tokenize(l.text, family).map((t, j) =>
                  t.role ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
                    <Code key={j} kind={t.role}>
                      {t.text}
                    </Code>
                  ) : (
                    t.text
                  ),
                )}
              </DiffLine>
            ))}
          </div>
        ))}
    </article>
  );
}
