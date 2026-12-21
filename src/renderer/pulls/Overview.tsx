import type { Chapter, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Button } from "../../ui/components/Button.js";
import { PrPicture } from "../../ui/components/PrPicture.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isGenerated } from "../review/generated.js";

/** A vote in Azure DevOps's own words, lower case as the board writes them in the reviewers list. */
const VOTES: Record<number, string> = {
  10: "approved",
  5: "approved with suggestions",
  0: "no vote",
  [-5]: "waiting for author",
  [-10]: "rejected",
};

/** "AL" for Anna Lind: the first letters of the first two words. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** What a chapter changes: its files' lines added and removed, as the review's diff counts them. */
function linesOf(chapter: Chapter, files: FileDiff[]) {
  const mine = files.filter((f) => chapter.paths.includes(f.path));
  return { added: mine.reduce((n, f) => n + f.added, 0), removed: mine.reduce((n, f) => n + f.removed, 0) };
}

/**
 * The Overview tab of a pull request's review (board PRD-Overview, plan M3 PC2): Claude's first read, where to look
 * (its suggested comments, each a ↵ away in Files), what changed by chapter, and beside them your review so far, the
 * policies and the reviewers. ↵ starts with the riskiest file: the first in Claude's order.
 */
export function OverviewTab(props: {
  pull: InboxPull;
  files: FileDiff[];
  /** Files you have viewed, and your draft comments. */
  viewed: number;
  drafts: number;
  /** Files, at this file. */
  onShow: (path: string) => void;
}) {
  const { pull, files, viewed, drafts, onShow } = props;
  const read = pull.firstRead?.state === "read" ? pull.firstRead.read : null;
  const first = files[0]?.path;
  const root = useRef<HTMLElement>(null);
  useEffect(() => root.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as Element;
    if (e.key !== "Enter" || !first || target.closest("button, a, input, textarea")) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    onShow(first);
  };
  const mine = pull.reviewers.find((r) => r.id === pull.me);
  return (
    <section ref={root} className="kd-overview" aria-label="Overview tab" tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="kd-overview-main">
        <header className="kd-overview-head">
          <Spark size={16} />
          <h2 className="kd-chapter-title">Claude's first read</h2>
          <span className="kd-threads-meta">read-only session</span>
        </header>
        {!read && <p className="kd-pulls-note">Claude hasn't read this push yet.</p>}
        {read && <p className="kd-overview-summary">{read.summary}</p>}
        {read?.signals && (
          <p className="kd-pulls-read-tags">
            <span className="kd-pulls-tag">~{read.signals.minutes} min review</span>
            {read.signals.likelyBugs > 0 && (
              <span className="kd-pulls-tag" data-tone="warning">
                {read.signals.likelyBugs} likely {read.signals.likelyBugs === 1 ? "bug" : "bugs"}
              </span>
            )}
            <span className="kd-pulls-tag" data-tone={read.signals.testsAdded ? "success" : undefined}>
              {read.signals.testsAdded ? "tests added" : "no tests added"}
            </span>
          </p>
        )}
        <div className="kd-overview-boxes">
          {read && read.comments.length > 0 && (
            <section className="kd-chapter-files" aria-label="Where to look">
              <h3 className="kd-pulls-caps">Where to look</h3>
              <ul>
                {read.comments.map((c) => (
                  <li key={`${c.path}:${c.line}`}>
                    <span className="kd-chapter-file">
                      <code className="kd-post-where">
                        {c.path.slice(c.path.lastIndexOf("/") + 1)}:{c.line}
                      </code>
                      <span>{c.text}</span>
                    </span>
                    <Button
                      variant="quiet"
                      kbd="↵"
                      aria-label={`Show ${c.path} in Files`}
                      onClick={() => onShow(c.path)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {read?.chapters && (
            <section className="kd-chapter-files" aria-label="What changed">
              <h3 className="kd-pulls-caps">What changed</h3>
              <ul>
                {read.chapters.map((c) => {
                  const { added, removed } = linesOf(c, files);
                  return (
                    <li key={c.title} className="kd-overview-chapter">
                      <b>{c.title}</b>
                      <span className="kd-threads-meta">
                        {c.paths.length === 1 ? "1 file" : `${c.paths.length} files`}
                      </span>
                      <span className="kd-pull-counts">
                        <span data-kind="add">+{added}</span>
                        <span data-kind="del">−{removed}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
        <PrPicture read={read} />
      </div>
      <aside className="kd-overview-side" aria-label="Your review">
        <h3 className="kd-pulls-caps">Your review</h3>
        <p className="kd-overview-line">
          {viewed} of {files.filter((f) => !isGenerated(f)).length} files viewed
        </p>
        <p className="kd-overview-line">{drafts === 1 ? "1 comment drafted" : `${drafts} comments drafted`}</p>
        <p className="kd-overview-line">{mine && mine.vote !== 0 ? `You voted: ${VOTES[mine.vote]}` : "No vote yet"}</p>
        {first && (
          <Button variant="primary" kbd="↵" onClick={() => onShow(first)}>
            Start with the riskiest file
          </Button>
        )}
        <h3 className="kd-pulls-caps">Policies</h3>
        {"error" in pull.checks ? (
          <p className="kd-pulls-error">Couldn't read the checks: {pull.checks.error}</p>
        ) : (
          <ul className="kd-pulls-policies">
            {pull.checks.list.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: one sync's list, never reordered; names can repeat.
              <li key={i}>
                <StatusRing state={p.state === "passed" ? "done" : "idle"} size={12} />
                {p.name}
              </li>
            ))}
          </ul>
        )}
        <h3 className="kd-pulls-caps">Reviewers</h3>
        <ul className="kd-pulls-reviewers">
          {pull.reviewers.map((r) => (
            <li key={r.id} className="kd-pulls-reviewer">
              <span className="kd-pulls-avatar" aria-hidden="true">
                {initials(r.name)}
              </span>
              <span className="kd-pulls-reviewer-name">
                {r.id === pull.me ? "You" : r.name}
                {r.required && " · required"}
              </span>
              <span className="kd-pulls-vote" data-vote={r.vote}>
                {VOTES[r.vote]}
              </span>
            </li>
          ))}
        </ul>
        <p className="kd-threads-meta kd-overview-foot">
          Claude reads the branch; nothing in it runs. It cannot push, comment or vote.
        </p>
      </aside>
    </section>
  );
}
