import type { Chapter, FirstRead, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import type { FileComments, Viewed } from "../review/ReviewView.js";
import { backToWriting } from "../review/range.js";
import { Description } from "./About.js";
import { OverviewSide, startOf } from "./OverviewSide.js";
import { StepColumns, StepFoot, StepList, StepView } from "./Steps.js";

/** What a chapter changes: its files' lines added and removed, as the review's diff counts them. */
function linesOf(chapter: Chapter, files: FileDiff[]) {
  const mine = files.filter((f) => chapter.paths.includes(f.path));
  return { added: mine.reduce((n, f) => n + f.added, 0), removed: mine.reduce((n, f) => n + f.removed, 0) };
}

/** Claude's summary and its tags, for a read without a walkthrough, and for no read yet. */
function ReadHead({ read }: { read: FirstRead | null }) {
  return (
    <>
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
    </>
  );
}

/** Where to look and what changed by chapter, for a read without a walkthrough. */
function ReadBody(props: { read: FirstRead | null; files: FileDiff[]; onShow: (path: string) => void }) {
  const { read, files, onShow } = props;
  return (
    <>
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
    </>
  );
}

/** The width the tab needs to open every step at once: three code columns, their gaps and the right column. */
const COLUMNS_FROM = 2040;

/** Whether the tab has that room, by its own width, so a review in a pane goes by the pane. */
function useColumns(root: RefObject<HTMLElement | null>): boolean {
  const [columns, setColumns] = useState(false);
  // Before the first paint, so a wide window doesn't show the narrower layout first.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // A session that isn't shown has no width: it keeps the layout it had.
    const measure = () => el.offsetWidth > 0 && setColumns(el.offsetWidth >= COLUMNS_FROM);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [root]);
  return columns;
}

/**
 * The Overview tab of a pull request's review (board PRD-Overview, plan WO3): what the pull request does in a sentence,
 * its description, and Claude's walkthrough of it step by step, beside your review so far, the policies and the
 * reviewers. J and K step, ↵ opens the step's lines in Files and C drafts a comment on them; S starts with the
 * riskiest file or goes on where you left off. A read without steps shows where to look (its suggested comments) and
 * what changed by chapter, and there ↵ starts. With room for three columns every step is open at once (plan WO4).
 */
export function OverviewTab(props: {
  pull: InboxPull;
  files: FileDiff[];
  viewed: Viewed;
  /** Your draft comments. */
  drafts: number;
  now: number;
  /** The open step of the walkthrough, from 0. */
  step: number;
  onStep: (step: number) => void;
  /** A file's lines now, by blob id. */
  lines: (blob: string) => Promise<string[]>;
  /** A file's draft comments, and the one being written. */
  commentsOn: (path: string) => FileComments;
  mac: boolean;
  /** Files, at this file, and at this line of it. */
  onShow: (path: string, line?: number) => void;
}) {
  const { pull, files, viewed, drafts, now, step, onStep, lines, commentsOn, mac, onShow } = props;
  const read = pull.firstRead?.state === "read" ? pull.firstRead.read : null;
  const walk = read?.walk ?? null;
  const at = Math.min(step, (walk?.steps.length ?? 1) - 1);
  const open = walk?.steps[at];
  const first = startOf(pull, files, viewed)?.path ?? files[0]?.path;
  const root = useRef<HTMLElement>(null);
  const columns = useColumns(root);
  useEffect(() => root.current?.focus(), []);
  // The review's keys go on from the step, not from the row or button that opened it.
  const goTo = (to: number) => {
    // A comment being written on this step would go with it, so its box takes the focus instead.
    if (backToWriting(root.current)) return;
    onStep(to);
    root.current?.focus();
  };
  const start = () => first && onShow(first);
  const showStep = () => (open ? onShow(open.path, open.from) : start());
  const keys: Record<string, () => void> = {
    enter: showStep,
    ...(walk &&
      open && {
        j: () => goTo(Math.min(at + 1, walk.steps.length - 1)),
        k: () => goTo(Math.max(at - 1, 0)),
        s: start,
        // The step's own button, which knows the lines it shows.
        c: () => root.current?.querySelector<HTMLButtonElement>(".kd-tour[data-current] .kd-tour-file button")?.click(),
      }),
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as Element;
    const act = keys[e.key.toLowerCase()];
    if (!act || target.closest("input, textarea")) return;
    if (e.key === "Enter" && target.closest("button, a, summary")) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };
  return (
    <section
      ref={root}
      className="kd-overview"
      aria-label="Overview tab"
      data-columns={(columns && walk !== null) || undefined}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="kd-overview-main">
        <div className="kd-overview-top">
          {walk ? (
            <header>
              <h2 className="kd-pulls-caps">Claude's summary</h2>
              <p className="kd-overview-summary" data-lead="">
                {walk.lead}
              </p>
            </header>
          ) : (
            <ReadHead read={read} />
          )}
          <Description pull={pull} />
        </div>
        {walk && open && columns && (
          <StepColumns
            steps={walk.steps}
            at={at}
            files={files}
            lines={lines}
            commentsOn={commentsOn}
            mac={mac}
            onAt={goTo}
            onOpen={(s) => onShow(s.path, s.from)}
          />
        )}
        {walk && open && !columns && (
          <div className="kd-tour-body">
            <StepList steps={walk.steps} at={at} files={files} onAt={goTo} />
            <div className="kd-tour-open">
              <StepView
                key={at}
                step={open}
                no={at + 1}
                file={files.find((f) => f.path === open.path)}
                lines={lines}
                comments={commentsOn(open.path)}
                mac={mac}
              />
              <StepFoot steps={walk.steps} at={at} onAt={goTo} onOpen={showStep} />
            </div>
          </div>
        )}
        {!walk && <ReadBody read={read} files={files} onShow={onShow} />}
      </div>
      <OverviewSide
        pull={pull}
        files={files}
        viewed={viewed}
        drafts={drafts}
        now={now}
        startKey={walk ? "S" : "↵"}
        onShow={onShow}
      />
    </section>
  );
}
