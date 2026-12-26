import type { Chapter, FirstRead, InboxPull, PushRange, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import type { FileComments } from "../review/Drafts.js";
import { OVERVIEW, useSidePanel } from "../review/panels.js";
import { backToWriting } from "../review/range.js";
import { isViewed, type Viewed } from "../review/viewed.js";
import { Description } from "./About.js";
import type { PullDraft } from "./drafts.js";
import { isCalm, OverviewSide, readOf, startOf, voteOf } from "./OverviewSide.js";
import { BiggestFiles, biggestFirst, DraftList, FinishedNote, NoReadNote, PushedNote } from "./OverviewStates.js";
import type { Pushed } from "./pushed.js";
import { type Stand, StepColumns, StepFoot, StepList, StepView } from "./Steps.js";
import { endKey } from "./zen.js";

/** What a chapter changes: its files' lines added and removed, as the review's diff counts them. */
function linesOf(chapter: Chapter, files: FileDiff[]) {
  const mine = files.filter((f) => chapter.paths.includes(f.path));
  return { added: mine.reduce((n, f) => n + f.added, 0), removed: mine.reduce((n, f) => n + f.removed, 0) };
}

/** Claude's summary and its tags, for a read without a walkthrough. */
function ReadHead({ read }: { read: FirstRead }) {
  return (
    <>
      <header className="kd-overview-head">
        <Spark size={16} />
        <h2 className="kd-pull-part-title">Claude's first read</h2>
        <span className="kd-threads-meta">read-only session</span>
      </header>
      <p className="kd-overview-summary">{read.summary}</p>
      {read.signals && (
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
function ReadBody(props: { read: FirstRead; files: FileDiff[]; onShow: (path: string) => void }) {
  const { read, files, onShow } = props;
  return (
    <>
      <div className="kd-overview-boxes">
        {read.comments.length > 0 && (
          <section className="kd-pull-part-files" aria-label="Where to look">
            <h3 className="kd-pulls-caps">Where to look</h3>
            <ul>
              {read.comments.map((c) => (
                <li key={`${c.path}:${c.line}`}>
                  <span className="kd-pull-part-file">
                    <code className="kd-post-where">
                      {c.path.slice(c.path.lastIndexOf("/") + 1)}:{c.line}
                    </code>
                    <CommentMarkdown source={c.text} />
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
        {read.chapters && (
          <section className="kd-pull-part-files" aria-label="What changed">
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

/** Whether the tab has steps and that room, by its own width, so a review in a pane goes by the pane. */
function useColumns(root: RefObject<HTMLElement | null>, stepped: boolean): boolean {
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
  return columns && stepped;
}

type ReadAgain = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;

/** Runs the tab's single keys, but never while you write or for a button's own Enter. */
const onKeys = (keys: Record<string, () => void>) => (e: KeyboardEvent) => {
  const target = e.target as Element;
  const act = keys[e.key.toLowerCase()];
  if (!act || target.closest("input, textarea")) return;
  if (e.key === "Enter" && target.closest("button, a, summary")) return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  act();
};

/** The open step; -1 while your drafts stand in its place, which they do until you go to a step. */
function useWalked(step: number, onStep: (step: number) => void, drafts: boolean): [number, (step: number) => void] {
  const [stepping, setStepping] = useState(false);
  const go = (to: number) => {
    onStep(to);
    setStepping(true);
  };
  return [drafts && !stepping ? -1 : step, go];
}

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

/** How each step stands: its file viewed, or pushed to since you looked. */
function standsOf(files: FileDiff[], viewed: Viewed, pushed: Pushed | null) {
  const isRead = (path: string) => files.some((f) => f.path === path && isViewed(viewed, f));
  return {
    standOf: ({ path }: Step): Stand => {
      if (isRead(path)) return "read";
      return pushed?.paths.has(path) ? "changed" : null;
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
  onNew: () => void;
  readAgain: ReadAgain | undefined;
}) {
  const { pull, steps, drafts, finished, pushed, onNew, readAgain } = props;
  const { organization, repositoryId, id } = pull;
  const again = readAgain && (() => readAgain({ organization, repositoryId, id }));
  return (
    <>
      {pushed && !finished && <PushedNote pushed={pushed} steps={steps} onNew={onNew} />}
      {pull.firstRead?.state !== "read" && <NoReadNote read={pull.firstRead} onReadAgain={again} />}
      {finished && <FinishedNote drafts={drafts} voted={voteOf(pull) !== 0} />}
    </>
  );
}

/** What the pull request does, as Claude says it in the walkthrough's lead or its summary, and as its author did. */
function Top({ pull, read }: { pull: InboxPull; read: FirstRead | null }) {
  return (
    <div className="kd-overview-top">
      {read?.walk && (
        <header>
          <h2 className="kd-pulls-caps">Claude's summary</h2>
          <p className="kd-overview-summary" data-lead="">
            {read.walk.lead}
          </p>
        </header>
      )}
      {read && !read.walk && <ReadHead read={read} />}
      <Description pull={pull} />
    </div>
  );
}

/** Claude's walkthrough: every step at once with room for it, else the list beside the open step. */
function Tour(props: {
  read: FirstRead;
  steps: Step[];
  at: number;
  columns: boolean;
  files: FileDiff[];
  standOf: (step: Step) => Stand;
  lines: (blob: string) => Promise<string[]>;
  commentsOn: (path: string) => FileComments;
  mac: boolean;
  onAt: (at: number) => void;
  onOpen: (step: Step) => void;
  /** Shown in the open step's place while none is. */
  instead: ReactNode;
}) {
  const { read, steps, at, columns, files, standOf, lines, commentsOn, mac, onAt, onOpen, instead } = props;
  const open = steps[at];
  const calm = isCalm(read) && (
    <p className="kd-pulls-note">Claude found nothing to ask about. That isn't proof there are no bugs.</p>
  );
  const shared = { lines, mac };
  if (columns)
    return (
      <>
        {instead}
        <StepColumns
          {...shared}
          steps={steps}
          at={at}
          files={files}
          standOf={standOf}
          commentsOn={commentsOn}
          onAt={onAt}
          onOpen={onOpen}
        />
        {calm}
      </>
    );
  return (
    <div className="kd-tour-body">
      <StepList steps={steps} at={at} files={files} standOf={standOf} onAt={onAt} />
      <div className="kd-tour-open">
        {!open && instead}
        {open && (
          <>
            <StepView
              {...shared}
              key={at}
              step={open}
              no={at + 1}
              file={files.find((f) => f.path === open.path)}
              comments={commentsOn(open.path)}
            />
            <StepFoot steps={steps} at={at} onAt={onAt} onOpen={() => onOpen(open)} />
          </>
        )}
        {calm}
      </div>
    </div>
  );
}

/**
 * The Overview tab of a pull request's review (board PRD-Overview, plan WO3): what the pull request does in a sentence,
 * its description, and Claude's walkthrough of it step by step, beside your review so far, the policies and the
 * reviewers. J and K step, ↵ opens the step's lines in Files and C drafts a comment on them; S starts with the
 * riskiest file or goes on where you left off. A read without steps shows where to look (its suggested comments) and
 * what changed by chapter, and there ↵ starts. With room for three columns every step is open at once (plan WO4).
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
  onNew: (range: PushRange) => void;
  onFinish: () => void;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
}) {
  const { pull, active, files, viewed, drafts, older, now, step, onStep, lines, commentsOn, mac } = props;
  const { onShow, onJump, readAgain, pushed, onNew, onFinish, wrap = false } = props;
  const read = readOf(pull);
  const steps = read?.walk?.steps ?? null;
  const biggest = read ? [] : biggestFirst(files);
  const start = startOf(pull, files, viewed)?.path;
  const finished = files.length > 0 && start === undefined;
  const last = (steps ?? biggest).length - 1;
  const root = useRef<HTMLElement>(null);
  const pendingG = useRef(false);
  const side = useSidePanel(root, OVERVIEW);
  const columns = useColumns(root, steps !== null);
  const listsDrafts = finished && drafts.length > 0;
  const walked = useWalked(step, onStep, listsDrafts && !columns);
  const picked = useState(0);
  const [place, setPlace] = steps ? walked : picked;
  const at = Math.min(place, last);
  // A review opens on this tab, so it may be drawn while you type elsewhere or look at another pane.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens.
  useEffect(() => {
    const at = document.activeElement;
    const nowhere = at === null || at.contains(root.current);
    if (root.current?.closest(".kd-pull-review")?.contains(at) || (active && nowhere)) root.current?.focus();
  }, []);
  // The review's keys go on from the step, not from the row or button that opened it.
  const goTo = (to: number) => {
    // A comment being written on this step would go with it, so its box takes the focus instead.
    if (backToWriting(root.current)) return;
    setPlace(to);
    root.current?.focus();
  };
  const showNew = () => pushed && onNew(pushed.range);
  const { standOf, unread } = standsOf(files, viewed, pushed);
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
  const keys: Record<string, () => void> = {
    enter: openAt,
    s: begin,
    // The buttons that know the lines the step shows, and how a read asked for again went.
    c: press(".kd-tour[data-current] .kd-tour-file button"),
    r: press("[data-read-again]"),
    n: press("[data-show-new]"),
    ...moves(at, last, goTo, wrap),
  };
  const runKey = onKeys(keys);
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      last >= 0 &&
      endKey(
        e,
        pendingG,
        () => goTo(0),
        () => goTo(last),
      )
    )
      return;
    runKey(e);
  };
  const draftList = listsDrafts && <DraftList drafts={drafts} onJump={onJump} />;
  return (
    <section
      ref={root}
      className="kd-overview"
      style={side.style}
      aria-label="Overview tab"
      data-columns={columns || undefined}
      tabIndex={-1}
      data-view-focus=""
      onKeyDown={onKeyDown}
    >
      <div className="kd-overview-main">
        <Notes
          pull={pull}
          steps={steps}
          drafts={drafts.length}
          finished={finished}
          pushed={pushed}
          onNew={showNew}
          readAgain={readAgain}
        />
        <Top pull={pull} read={read} />
        {read && steps && (
          <Tour
            read={read}
            steps={steps}
            at={at}
            columns={columns}
            files={files}
            standOf={standOf}
            lines={lines}
            commentsOn={commentsOn}
            mac={mac}
            onAt={goTo}
            onOpen={(s) => onShow(s.path, s.from)}
            instead={draftList}
          />
        )}
        {!steps && draftList}
        {read && !steps && <ReadBody read={read} files={files} onShow={onShow} />}
        {!read && <BiggestFiles files={biggest} at={at} onShow={onShow} />}
      </div>
      {side.divider}
      <OverviewSide
        pull={pull}
        files={files}
        viewed={viewed}
        drafts={drafts.length}
        older={older}
        now={now}
        startKey={read && !steps ? "↵" : "S"}
        mac={mac}
        pushed={unread}
        onNew={showNew}
        onShow={onShow}
        onFinish={onFinish}
      />
    </section>
  );
}
