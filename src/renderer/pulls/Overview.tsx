import type { Chapter, FirstRead, InboxPull, PushRange, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Button } from "../../ui/components/Button.js";
import { actOf, useKeys } from "../bound-keys.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { HelpMark } from "../help/HelpMark.js";
import { FIELDS } from "../keys.js";
import { Avatar } from "../parts/Avatar.js";
import { WithCode } from "../parts/WithCode.js";
import type { FileComments } from "../review/Drafts.js";
import { OVERVIEW, useSidePanel } from "../review/panels.js";
import { backToWriting } from "../review/range.js";
import { isViewed, type Viewed } from "../review/viewed.js";
import { Description, Details, Part } from "./About.js";
import type { PullDraft } from "./drafts.js";
import { verdictWord } from "./host.js";
import { useFocusBack } from "./left.js";
import { isCalm, OverviewSide, readOf, startOf, voteOf } from "./OverviewSide.js";
import { BiggestFiles, biggestFirst, DraftList, FinishedNote, NoReadNote, PushedNote } from "./OverviewStates.js";
import type { Pushed } from "./pushed.js";
import { Rest, type Stand, StepParts } from "./Steps.js";
import { endKey } from "./tab-keys.js";

/** What a chapter changes: its files' lines added and removed, as the review's diff counts them. */
function linesOf(chapter: Chapter, files: FileDiff[]) {
  const mine = files.filter((f) => chapter.paths.includes(f.path));
  return { added: mine.reduce((n, f) => n + f.added, 0), removed: mine.reduce((n, f) => n + f.removed, 0) };
}

/** What the pull request does, as Claude says it in the walkthrough's lead, or in its summary with its tags. */
function Summary({ read }: { read: FirstRead }) {
  const { signals } = read;
  return (
    <Part name="Claude's summary">
      {read.walk ? (
        <p className="kd-overview-summary" data-lead="">
          <WithCode text={read.walk.lead} />
        </p>
      ) : (
        <p className="kd-overview-summary">{read.summary}</p>
      )}
      {!read.walk && signals && (
        <p className="kd-pulls-read-tags">
          <span className="kd-pulls-tag">~{signals.minutes} min review</span>
          {signals.likelyBugs > 0 && (
            <span className="kd-pulls-tag" data-tone="warning">
              {signals.likelyBugs} likely {signals.likelyBugs === 1 ? "bug" : "bugs"}
            </span>
          )}
          <span className="kd-pulls-tag" data-tone={signals.testsAdded ? "success" : undefined}>
            {signals.testsAdded ? "tests added" : "no tests added"}
          </span>
        </p>
      )}
    </Part>
  );
}

/** Where to look and what changed by chapter, for a read without a walkthrough. */
function ReadBody(props: { read: FirstRead; files: FileDiff[]; onShow: (path: string) => void }) {
  const { read, files, onShow } = props;
  return (
    <>
      {read.comments.length > 0 && (
        <Part name="Where to look">
          <ul className="kd-overview-tile">
            {read.comments.map((c) => (
              <li key={`${c.path}:${c.line}`}>
                <div>
                  <code className="kd-post-where">
                    {c.path.slice(c.path.lastIndexOf("/") + 1)}:{c.line}
                  </code>
                  <CommentMarkdown source={c.text} />
                </div>
                <Button variant="quiet" kbd="↵" aria-label={`Show ${c.path} in Files`} onClick={() => onShow(c.path)} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {read.chapters && (
        <Part name="What changed">
          <ul className="kd-overview-tile">
            {read.chapters.map((c) => {
              const { added, removed } = linesOf(c, files);
              return (
                <li key={c.title}>
                  <b>{c.title}</b>
                  <span className="kd-threads-meta">{c.paths.length === 1 ? "1 file" : `${c.paths.length} files`}</span>
                  <span className="kd-pull-counts">
                    <span data-kind="add">+{added}</span>
                    <span data-kind="del">−{removed}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
      )}
    </>
  );
}

type ReadAgain = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;

/** Runs the tab's single keys, but never while you write or for a button's own Enter. */
const onKeys =
  (acts: Partial<Record<ShortcutId, () => void>>, keys: Record<string, () => void>, mac: boolean) =>
  (e: KeyboardEvent) => {
    const target = e.target as Element;
    const plain = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    const act = actOf(e.nativeEvent, acts, mac) ?? (plain ? keys[e.key.toLowerCase()] : undefined);
    if (!act || target.closest(FIELDS)) return;
    if (e.key === "Enter" && target.closest("button, a, summary")) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };

/** J/K/Arrow/Home/End/G motions, wrapping at ends when `wrap` is enabled. */
const moves = (at: number, last: number, goTo: (to: number) => void, wrap: boolean): Record<string, () => void> => {
  if (last < 0) return {};
  const step = (by: 1 | -1) => () => {
    const next = at + by;
    goTo(wrap ? (next + last + 1) % (last + 1) : Math.min(last, Math.max(0, next)));
  };
  return { j: step(1), k: step(-1), arrowdown: step(1), arrowup: step(-1), home: () => goTo(0), end: () => goTo(last) };
};

/** Where ↵ goes in Files: the open step's lines, or the picked file. */
function spotAt(steps: Step[] | null, biggest: FileDiff[], at: number): { path: string; line?: number } | undefined {
  const step = steps?.[at];
  return step ? { path: step.path, line: step.from } : biggest[at] && { path: biggest[at].path };
}

/** How each step stands: its file viewed, or its lines changed since you looked. */
function standsOf(files: FileDiff[], viewed: Viewed, pushed: Pushed | null, changed: ReadonlySet<Step> | null) {
  const isRead = (path: string) => files.some((f) => f.path === path && isViewed(viewed, f));
  return {
    standOf: (step: Step): Stand => {
      if (isRead(step.path)) return "read";
      return changed?.has(step) ? "changed" : null;
    },
    /** What is new, until you viewed it all. */
    unread: files.some((f) => pushed?.paths.has(f.path) && !isRead(f.path)) ? pushed : null,
  };
}

/** Where the review stands: what is new, why there is no walkthrough, or that every file is viewed. */
function Notes(props: {
  pull: InboxPull;
  steps: Step[] | null;
  drafts: number;
  finished: boolean;
  pushed: Pushed | null;
  changed: ReadonlySet<Step> | null;
  onNew: () => void;
  readAgain: ReadAgain | undefined;
}) {
  const { pull, steps, drafts, finished, pushed, changed, onNew, readAgain } = props;
  const { organization, repositoryId, id } = pull;
  const again = readAgain && (() => readAgain({ organization, repositoryId, id }));
  return (
    <>
      {pushed && !finished && <PushedNote {...{ pushed, steps, changed }} onNew={onNew} />}
      {pull.firstRead?.state !== "read" && <NoReadNote read={pull.firstRead} onReadAgain={again} />}
      {finished && <FinishedNote drafts={drafts} voted={voteOf(pull) !== 0} word={verdictWord(pull)} />}
    </>
  );
}

/**
 * The Overview tab of a pull request's review (board PRD-Overview), laid out as a work item's page: the whole
 * title over who wrote it, then a part each for what it does, its description, its details and every step of Claude's
 * walkthrough, beside your review so far, the policies and the reviewers. J and K step, ↵ opens the step's lines in
 * Files and C drafts a comment on them; S starts with the riskiest file or goes on where you left off. A read without
 * steps shows where to look (its suggested comments) and what changed by chapter, and there ↵ starts.
 * What was pushed since you looked comes first (N, and S until you viewed it).
 * Without a read it says why and lists the files, biggest first; once every file is viewed, your drafts (plan WO5).
 */
export function OverviewTab(props: {
  pull: InboxPull;
  /** Whether the window's keys act on this review. */
  active: boolean;
  files: FileDiff[];
  viewed: Viewed;
  /** Your draft comments Finish review sends, and how many others stay. */
  drafts: PullDraft[];
  older: number;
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
  /** Files, at this draft. */
  onJump: (draft: PullDraft) => void;
  /** The bridge's `moonvane.pulls.readAgain`; undefined where nothing can read again. */
  readAgain: ReadAgain | undefined;
  /** What was pushed since you looked, and Files with only that. */
  pushed: Pushed | null;
  /** The steps that changed then; null until that is known. */
  changed: ReadonlySet<Step> | null;
  onNew: (range: PushRange) => void;
  onFinish: () => void;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
  /** The Reviews panel stands in its right column's place. */
  isAlone?: boolean;
}) {
  const { pull, active, files, viewed, drafts, older, now, step, onStep, lines, commentsOn, mac } = props;
  const { onShow, onJump, readAgain, pushed, changed, onNew, onFinish, wrap = false, isAlone = false } = props;
  const chips = useKeys(mac);
  const read = readOf(pull);
  const steps = read?.walk?.steps ?? null;
  const biggest = read ? [] : biggestFirst(files);
  const start = startOf(pull, files, viewed)?.path;
  const finished = files.length > 0 && start === undefined;
  const last = (steps ?? biggest).length - 1;
  const root = useRef<HTMLElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const pendingG = useRef(false);
  const side = useSidePanel(root, OVERVIEW);
  const [picked, setPicked] = useState(0);
  const at = Math.min(steps ? step : picked, last);
  // In what scrolls, so that Space and Page Down scroll it.
  const focusText = () => text.current?.focus({ preventScroll: true });
  const showStep = (to: number) => text.current?.querySelectorAll("article")[to]?.scrollIntoView?.({ block: "start" });
  // A review opens on this tab, so it may be drawn while you type elsewhere or look at another pane.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the tab opens.
  useEffect(() => {
    const had = document.activeElement;
    const nowhere = had === null || had.contains(root.current);
    if (root.current?.closest(".kd-pull-review")?.contains(had) || (active && nowhere)) focusText();
    // What was pushed is said on top, so the page stays there.
    if (steps && at > 0 && !pushed) showStep(at);
  }, []);
  // After that, since it takes the focus from the text.
  const viewFocus = useFocusBack(root);
  // The review's keys go on from the step, not from the row or button that opened it.
  const goTo = (to: number) => {
    // A comment being written on this step would go with it, so its box takes the focus instead.
    if (backToWriting(root.current)) return false;
    if (steps) onStep(to);
    else setPicked(to);
    focusText();
    return true;
  };
  // The keys take you there too, also to the step they already act on when you have scrolled away from it.
  const walkTo = (to: number) => {
    if (goTo(to) && steps) showStep(to);
  };
  const showNew = () => pushed && onNew(pushed.range);
  const { standOf, unread } = standsOf(files, viewed, pushed, changed);
  const begin = () => {
    if (unread) return showNew();
    const path = start ?? files[0]?.path;
    if (path) onShow(path);
  };
  const openAt = () => {
    const spot = spotAt(steps, biggest, at);
    if (spot) onShow(spot.path, spot.line);
    else begin();
  };
  const press = (button: string) => () => root.current?.querySelector<HTMLButtonElement>(button)?.click();
  const acts = {
    "pull.start": begin,
    // The buttons that know the lines the step shows, and how a read asked for again went.
    "review.comment": press("[data-current] [data-comment]"),
    "pull.reply": press("[data-read-again]"),
    "pull.onlyNew": press("[data-show-new]"),
  };
  const runKey = onKeys(acts, { enter: openAt, ...moves(at, last, walkTo, wrap) }, mac);
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      last >= 0 &&
      endKey(
        e,
        pendingG,
        () => walkTo(0),
        () => walkTo(last),
      )
    )
      return;
    runKey(e);
  };
  return (
    // Takes the focus of a click on what isn't a control, so the keys go on.
    <section
      ref={root}
      className="kd-overview"
      style={side.style}
      aria-label="Overview tab"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="kd-overview-main">
        <Notes
          pull={pull}
          steps={steps}
          drafts={drafts.length}
          finished={finished}
          pushed={pushed}
          changed={changed}
          onNew={showNew}
          readAgain={readAgain}
        />
        <header className="kd-overview-title">
          <h2>
            {pull.title}
            <HelpMark part="review.overview" />
          </h2>
          <p>
            <Avatar name={pull.author.name} avatar={pull.author.avatar} />
            {pull.author.name}
          </p>
        </header>
        <div ref={text} className="kd-overview-text" tabIndex={-1} data-view-focus={viewFocus}>
          <div className="kd-overview-top">
            {read && <Summary read={read} />}
            <Description pull={pull} />
            <Details pull={pull} now={now} />
          </div>
          {finished && drafts.length > 0 && <DraftList drafts={drafts} onJump={onJump} />}
          {read && steps && (
            <>
              <StepParts
                steps={steps}
                at={at}
                files={files}
                standOf={standOf}
                lines={lines}
                commentsOn={commentsOn}
                mac={mac}
                onAt={goTo}
                onOpen={(s) => onShow(s.path, s.from)}
              />
              <Rest steps={steps} files={files} />
              {isCalm(read) && (
                <p className="kd-overview-by">Claude found nothing to ask about. That isn't proof there are no bugs.</p>
              )}
            </>
          )}
          {read && !steps && <ReadBody read={read} files={files} onShow={onShow} />}
          {!read && <BiggestFiles files={biggest} at={at} onShow={onShow} />}
        </div>
      </div>
      {!isAlone && side.divider}
      {!isAlone && (
        <OverviewSide
          pull={pull}
          files={files}
          viewed={viewed}
          drafts={drafts.length}
          older={older}
          startKey={read && !steps ? "↵" : chips("pull.start")}
          mac={mac}
          pushed={unread}
          onNew={showNew}
          onShow={onShow}
          onFinish={onFinish}
        />
      )}
    </section>
  );
}
