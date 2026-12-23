import type {
  Definitions,
  Inbox,
  InboxPull,
  MergeAsk,
  MergeState,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { typing } from "../keys.js";
import { shareOfParent, usePanelSize } from "../panel-size.js";
import type { Asked, Part } from "./asked.js";
import type { Reviewing } from "./count.js";
import { findLead } from "./find.js";
import { leadOf } from "./lead.js";
import { MergeDialog, type MergePull } from "./MergeDialog.js";
import { type NextStep, StepInRow } from "./NextStep.js";
import { byNext, keyOf, type NextPull } from "./next.js";
import { type OwnStep, STEPS, stepOf } from "./own-step.js";
import { hasNews, opensAuthorView, PullBody, PullPanel, type ReadsPull } from "./PullDetail.js";
import { PullList } from "./PullList.js";
import { PullReview } from "./PullReview.js";
import { type PullLines, TABS, usePullLines } from "./pull-lines.js";
import { mergeOf, sentKey } from "./ready.js";
import { SyncState } from "./SyncState.js";
import { syncWords } from "./sync-words.js";
import { LeftOut, ViewMenu } from "./ViewMenu.js";
import { PLAIN, peopleIn, repositoriesIn } from "./view.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

/** The keys the list answers to, at its foot. */
const FOOT: readonly [keys: readonly string[], what: string][] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, close here"],
  [["↵"], "review"],
  [["N"], "next to review"],
  [["S"], "start with Claude"],
  [["⇥"], "switch list"],
  [["V"], "group, sort, filter"],
  [["/"], "find"],
];
/** While the View menu is open, where the keys are its. */
const VIEW_FOOT: typeof FOOT = [
  [["↑", "↓"], "next, previous"],
  [["↵"], "pick"],
  [["Esc"], "close"],
];
/** While you look for something, where the keys are the Find box's. */
const FIND_FOOT: typeof FOOT = [
  [["Esc"], "clear"],
  [["↑", "↓"], "next, previous"],
  [["↵"], "open"],
];

/** With no list to show, all there is to do is to try again. */
const FAILED_FOOT: typeof FOOT = [[["R"], "try again"]];

/** The group of board B1 for a row: what the open row's primary button and its Start review beside it do. */
function rowMenu(
  pull: InboxPull,
  picked: boolean,
  act: { onReview: () => void; onWhole: () => void; onSelfReview: () => void; step: NextStep },
) {
  // Enter starts the review of the picked row only; a right-click doesn't pick.
  const first: MenuAction = {
    label: opensAuthorView(pull) ? "Work through comments" : hasNews(pull) ? "Review what's new" : "Start review",
    ...(picked ? { keys: "↵" } : {}),
    onSelect: act.onReview,
  };
  const { step } = act;
  const next =
    step !== null && typeof step !== "string"
      ? [{ label: step.label, ...(picked ? { keys: step.kbd } : {}), onSelect: step.run }]
      : [];
  const whole = { label: "Whole pull request", ...(picked ? { keys: "A" } : {}), onSelect: act.onWhole };
  if (hasNews(pull)) return [[...next, first, whole]];
  return [[...next, first, ...(opensAuthorView(pull) ? [{ label: "Start review", onSelect: act.onSelfReview }] : [])]];
}

/** What asks for Claude's first read of the review's pull request: a sync reads a teammate's, the review your own. */
function readerOf(pull: InboxPull, yours: YoursActions): YoursActions["read"] | undefined {
  return pull.group === "yours" ? yours.read : undefined;
}

/**
 * How a pull request opens: read as a reviewer does, or worked through as its author, on one thread or the first.
 * `part`: what of one you have reviewed; absent to leave it as it was.
 */
export type OpenAt = { asReviewer: boolean; thread: number | null; part?: Part };

/** Where the pull requests come from: "contoso/web" when they share one project, else how many projects. */
export function sourceOf(pulls: InboxPull[]): string | null {
  const projects = [...new Set(pulls.map((p) => `${p.organization}/${p.project}`))];
  if (projects.length === 0) return null;
  return projects.length === 1 ? (projects[0] ?? null) : `${projects.length} projects`;
}

/** "synced 2m ago", as the head says it, with where from on hover. */
function SyncLine({ inbox, now }: { inbox: Inbox; now: number }) {
  if (inbox.state === "signed-out") return null;
  if (inbox.state !== "synced")
    return <p className="kd-pulls-sync">{inbox.state === "syncing" ? "first sync" : "not synced"}</p>;
  const source = sourceOf(inbox.pulls);
  return (
    <p className="kd-pulls-sync" title={`Azure DevOps${source ? ` · ${source}` : ""}`}>
      {syncWords(inbox, now)}
    </p>
  );
}

/** Looks through every pull request of the shown tab, also those in a folded group (board PL-find). */
function Find({ find }: { find: PullLines["find"] }) {
  return (
    <label className="kd-pulls-find">
      <input
        ref={find.box}
        aria-label="Find a pull request"
        placeholder="Find"
        spellCheck={false}
        value={find.query}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={find.onKeyDown}
      />
      <Kbd keys={find.query ? "Esc" : "/"} />
    </label>
  );
}

/** Where the list would be when it has none to show: nothing found, all left out by the view, or an empty tab. */
function NoRows({ tab, find, viewing }: PullLines) {
  if (find.of === 0 && viewing.hides > 0)
    return (
      <EmptyState scene="same" line={`The view leaves out every pull request here, ${viewing.hides} in all.`}>
        <Button variant="secondary" onClick={() => viewing.bringBack(PLAIN)}>
          Show them
        </Button>
      </EmptyState>
    );
  if (find.words.length === 0 || find.of === 0) return <p className="kd-pulls-note">{tab.none}</p>;
  const under = tab.value === "everything" ? "No open pull request" : `No pull request under ${tab.label}`;
  const where = viewing.hides > 0 ? `${under} that the view shows` : under;
  return (
    <EmptyState
      scene="same"
      line={`${where} matches “${find.query.trim()}”. Titles, numbers, people, branches and tasks were searched.`}
    >
      <Button variant="secondary" kbd="Esc" onClick={find.clear}>
        Clear
      </Button>
    </EmptyState>
  );
}

/** The view's head (board PL-list): the title, the tabs with how many each lists, and where the list comes from. */
function Head(props: { inbox: Inbox; now: number; lines: PullLines }) {
  const { inbox, now, lines } = props;
  const { all, entries, viewing } = lines;
  return (
    <header className="kd-pulls-head">
      <h1 className="kd-pulls-title">Pull requests</h1>
      {all.length > 0 && (
        <RadioGroup
          className="kd-segmented"
          aria-label="Show"
          value={lines.tab.value}
          onValueChange={(v) => lines.setTab(TABS.find((t) => t.value === v)?.value ?? "everything")}
        >
          {TABS.map((t) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={t.value} className="kd-segment">
              <Radio value={t.value} className="kd-sr-only" />
              {t.value === "everything" ? t.label : `${t.label}, ${entries.filter(t.fits).length}`}
            </label>
          ))}
        </RadioGroup>
      )}
      <SyncLine inbox={inbox} now={now} />
      {all.length > 0 && (
        <>
          <Find find={lines.find} />
          <ViewMenu
            view={viewing.view}
            onView={viewing.set}
            open={viewing.open}
            onOpen={viewing.setOpen}
            repositories={repositoriesIn(all)}
            people={peopleIn(all)}
          />
        </>
      )}
    </header>
  );
}

/** The keys that act now. */
function footOf(inbox: Inbox, { viewing, find, listed }: PullLines): typeof FOOT {
  if (inbox.state === "failed") return FAILED_FOOT;
  if (listed.length === 0 && find.words.length === 0) return [];
  if (viewing.open) return VIEW_FOOT;
  if (find.words.length === 0) return FOOT;
  return listed.length > 0 ? FIND_FOOT : FIND_FOOT.slice(0, 1);
}

function Foot({ keys: foot }: { keys: typeof FOOT }) {
  return (
    <footer className="kd-pulls-foot">
      {foot.map(([keys, what]) => (
        <span key={what}>
          {keys.map((k) => (
            <Kbd key={k} keys={k} />
          ))}
          {what}
        </span>
      ))}
    </footer>
  );
}

/** Whether the latest sync read all there is. */
const isWhole = (inbox: Inbox) => inbox.state === "synced" && inbox.error === null && inbox.failures.length === 0;

/** Presses the open row's Read again, which has R when it shows, and otherwise syncs. */
function readAgainOr(sync: () => void, view: HTMLElement | null): void {
  const again = view?.querySelector<HTMLButtonElement>("[data-read-again]");
  if (again) again.click();
  else sync();
}

/** R syncs now, or has Claude read the open pull request again when its read failed. On the window, since a view with no row to focus leaves the focus outside it. */
function useSyncKey(view: RefObject<HTMLElement | null>, on: boolean, onSyncNow: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      const at = e.target instanceof Node ? e.target : null;
      const here = view.current?.contains(at) || at?.contains(view.current);
      if (!here || (at instanceof Element && at.closest("[role=menu]"))) return;
      e.preventDefault();
      readAgainOr(onSyncNow, view.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, on, onSyncNow]);
}

/** The bridge's `moonvane.pulls.merge`: asked only by the dialog's button. */
type Merge = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, ask: MergeAsk) => Promise<MergeState>;

/** The list's share of the view beside the picked one, in percent: five parts of eight at first. */
const LIST = { usual: 62.5, min: 40, max: 65 };
type ReadAgain = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;

/** The inbox itself: its head, the list with what stands over it, the picked one beside it when wide, and its keys. */
function InboxList(props: {
  inbox: Inbox;
  now: number;
  list: RefObject<HTMLDivElement | null>;
  lines: PullLines;
  onSignIn: () => void;
  onSyncNow: () => void;
  onReview: (pull: InboxPull) => void;
  onWhole: (pull: InboxPull) => void;
  onSelfReview: (pull: InboxPull) => void;
  onTogether: (pulls: InboxPull[]) => void;
  readAgain: ReadAgain | undefined;
  merge: Merge;
  onMergeFailed: (why: string) => void;
  startStep: (pull: InboxPull, step: OwnStep) => void;
  starting: readonly string[];
  reads: ReadsPull;
}) {
  const {
    inbox,
    now,
    list,
    lines,
    onSignIn,
    onSyncNow,
    onReview,
    onWhole,
    onSelfReview,
    onTogether,
    readAgain,
    merge,
    onMergeFailed,
    startStep,
    starting,
  } = props;
  const { all, listed, find, viewing, at, opened, wide } = lines;
  const finding = find.words.length > 0;
  const foot = footOf(inbox, lines);
  useSyncKey(lines.region, inbox.state !== "signed-out", onSyncNow);
  const chips = <LeftOut view={viewing.view} onView={viewing.bringBack} />;
  const left = all.filter((a) => !lines.ordered.some((e) => e.pull === a.pull));
  const isPicked = (p: InboxPull) => keyOf(p) === at?.key;
  // A sync can move the focused row to another group, which draws it anew: put the focus back on the picked row.
  const focused = useRef<Element | null>(null);
  const onPick = (key: string) => {
    focused.current = document.activeElement;
    lines.pick(key);
  };
  const [merging, setMerging] = useState<MergePull | null>(null);
  // Azure DevOps has these: the list shows them until a sync drops them.
  const [sent, setSent] = useState<readonly string[]>([]);
  const claudeStep = (e: NextPull): NextStep => {
    const step = stepOf(e);
    if (!step) return null;
    if (inbox.state !== "synced" || inbox.kept) return "When synced";
    if (inbox.offline) return "When you're online";
    const key = keyOf(e.pull);
    if (starting.includes(key)) return "Starting Claude…";
    const run = () => {
      onPick(key);
      startStep(e.pull, step);
    };
    return { ...STEPS[step], kbd: "S", run };
  };
  const nextStep = (e: NextPull): NextStep => {
    const ready = mergeOf(e, inbox, sent);
    if (ready === null) return claudeStep(e);
    if (typeof ready === "string") return ready;
    const run = () => {
      onPick(keyOf(e.pull));
      setMerging(ready);
    };
    return { label: "Merge…", kbd: "M", note: "Asks before it merges.", run };
  };
  const acts = (e: NextPull) => ({
    onReview: () => onReview(e.pull),
    onWhole: () => onWhole(e.pull),
    onSelfReview: () => onSelfReview(e.pull),
    onReadAgain: readAgain && (() => readAgain(e.pull)),
    readKey: isWhole(inbox),
    step: nextStep(e),
  });
  useEffect(() => {
    if (!focused.current || focused.current.isConnected || document.activeElement !== document.body) return;
    focused.current = null;
    list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  });
  const width = usePanelSize("pull-list", LIST);
  const beside = listed.find((e) => e.pull === (at?.pull ?? listed[0]?.pull));
  return (
    <section
      ref={lines.region}
      className="kd-pulls"
      aria-label="Pull requests"
      tabIndex={-1}
      style={{ "--pull-list": `${width.value}%` } as CSSProperties}
      onKeyDown={(e) => {
        if (all.length === 0) return;
        const entry = listed.find((x) => isPicked(x.pull));
        const step = entry ? nextStep(entry) : null;
        lines.onKeyDown(e, {
          review: onReview,
          whole: entry && hasNews(entry.pull) ? () => onWhole(entry.pull) : null,
          together: onTogether,
          step: typeof step === "string" ? null : step,
        });
      }}
    >
      <Head inbox={inbox} now={now} lines={lines} />
      <div ref={list} className="kd-pulls-main">
        <SyncState inbox={inbox} now={now} onSignIn={onSignIn} onSyncNow={onSyncNow} />
        {all.length > 0 && listed.length === 0 && (
          <>
            {chips}
            <NoRows {...lines} />
          </>
        )}
        {listed.length > 0 && (
          <PullList
            sections={lines.sections}
            by={viewing.view.group}
            lead={finding ? findLead(lines.ordered, find.of, find.query) : leadOf(lines.ordered, left, isWhole(inbox))}
            words={find.words}
            now={now}
            picked={at?.key ?? null}
            onPick={onPick}
            folds={lines.folds}
            onFold={lines.fold}
            room={lines.room}
            opened={wide ? undefined : opened}
            onOpen={(key) => {
              onPick(key);
              lines.toggle(key);
            }}
            onTogether={onTogether}
            body={(e) => <PullBody entry={e} picked={isPicked(e.pull)} {...acts(e)} />}
            // Once it is open, its body has the button.
            step={(e) => {
              const step = nextStep(e);
              return step && (wide || keyOf(e.pull) !== opened) ? <StepInRow step={step} /> : null;
            }}
            menu={(e) => rowMenu(e.pull, isPicked(e.pull), acts(e))}
          >
            {chips}
          </PullList>
        )}
      </div>
      {wide && beside && (
        <>
          <Divider
            {...width}
            className="kd-pull-divider"
            what="pull request list"
            dir="row"
            step={5}
            unit={shareOfParent}
          />
          <PullPanel entry={beside} picked={isPicked(beside.pull)} {...acts(beside)} {...props.reads} />
        </>
      )}
      {foot.length > 0 && <Foot keys={foot} />}
      {merging && (
        <MergeDialog
          pull={merging}
          merge={async (ask) => {
            const state = await merge(merging, ask);
            setSent((s) => [...s, sentKey(merging)]);
            return state;
          }}
          onLate={onMergeFailed}
          onClose={() => {
            setMerging(null);
            lines.refocus();
          }}
        />
      )}
    </section>
  );
}

/**
 * The pull request inbox (⇧⌘P, plan M3 R3): teammates' Azure DevOps pull requests you review, and your own, by what
 * to do next (plan PL2), the first one open in place (plan PL3), or beside the list in a wide window.
 */
export function PullsView({
  inbox,
  now,
  onSignIn,
  onSyncNow,
  diff,
  iterations,
  pushRead,
  lines,
  definitions,
  readAgain,
  threads,
  post,
  merge,
  onMergeFailed,
  startStep,
  starting,
  yours,
  startReview,
  row = null,
  open: request,
  onOpened,
  onReviewing,
  onTogether,
  wrap = false,
}: {
  inbox: Inbox;
  now: number;
  /** Opens Settings, where Accounts signs in. */
  onSignIn: () => void;
  /** The bridge's `moonvane.pulls.syncNow`, for R and Try again. */
  onSyncNow: () => void;
  /** The bridge's `moonvane.pulls.diff`, `lines`, `threads` and `post`, for Start review. */
  diff: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range?: PushRange) => Promise<FileDiff[]>;
  iterations: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullIteration[]>;
  pushRead: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range: PushRange) => Promise<PushRead>;
  lines: (blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.pulls.readAgain`, for a first read that failed. */
  readAgain?: ReadAgain;
  /** The bridge's `moonvane.pulls.definitions`, for the review's peek. */
  definitions?: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    name: string,
    path: string,
  ) => Promise<Definitions>;
  threads: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullThread[]>;
  /** What the author view of your own pull request does (plan M6). */
  yours: YoursActions;
  /**
   * Shows a pull request's session, starting it if it has none: a teammate's review (RS2), or your own at `at` (RS5).
   * False when Claude may not read its code, or the session couldn't start: the pull request opens in this view, as it
   * does without this.
   */
  startReview?: (pull: InboxPull, at: OpenAt) => Promise<boolean>;
  /** The row to pick as the view opens, by key: the pull request whose review Esc came back from. */
  row?: string | null;
  /**
   * "list" to go back to the list, or a pull request to open from elsewhere, by key: Needs you's (YP8) in the author
   * view on one thread, the palette's (no thread) as ↵ on its row opens it. Null when none is asked.
   */
  open: { key: string; thread: number | null } | "list" | null;
  /** The asked pull request is open (or gone), so the request can be dropped. */
  onOpened: () => void;
  /** The teammate's pull request open in the review, for the window's breadcrumb and status bar. */
  onReviewing: (r: Reviewing | null) => void;
  /** Reviews these one after another, each once the one before has your vote; without it the first one opens. */
  onTogether?: (pulls: InboxPull[]) => void;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: PostVote,
  ) => Promise<PostOutcome>;
  merge: Merge;
  /** Why a merge failed, when this view was left before Azure DevOps answered. */
  onMergeFailed: (why: string) => void;
  /** Has Claude start on what is in the way of your own pull request, in its session. */
  startStep: (pull: InboxPull, step: OwnStep) => void;
  /** Those whose session wasn't told yet, by key: until then a second press would ask twice. */
  starting: readonly string[];
  /** Settings › Vim's Wrap at the ends, for the review's motions. */
  wrap?: boolean;
}) {
  // The pull request whose changes are open, by key, so a sync's new copy of it keeps the review open.
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Your own pull request opens in the author view, unless you chose to read it as a reviewer does.
  const [asReviewer, setAsReviewer] = useState(false);
  const [part, setPart] = useState<Asked | null>(null);
  const entries = inbox.state === "synced" ? byNext(inbox.pulls, now) : [];
  const inList = usePullLines(entries, row);
  const reviewed = entries.find((e) => keyOf(e.pull) === reviewing)?.pull;
  const show = (p: InboxPull, at: OpenAt) => {
    inList.pick(keyOf(p));
    const here = () => {
      setReviewing(keyOf(p));
      setAsReviewer(at.asReviewer);
      setStartAt(at.thread);
      setPart(at.part ? { part: at.part } : null);
    };
    if (!startReview) return here();
    void startReview(p, at).then((inSession) => inSession || here());
  };
  const review = (p: InboxPull) =>
    show(p, { asReviewer: !opensAuthorView(p), thread: null, ...(hasNews(p) && { part: "new" }) });
  // Needs you or the palette asked for a pull request: open it, once. Needs you's opens the author view on its thread;
  // the palette's opens as ↵ on its row does.
  const [startAt, setStartAt] = useState<number | null>(null);
  const asked = useRef({ show, review, pick: inList.pick });
  asked.current = { show, review, pick: inList.pick };
  useEffect(() => {
    if (request === null) return;
    if (request === "list") {
      setReviewing(null);
      return onOpened();
    }
    const p = inbox.state === "synced" ? inbox.pulls.find((x) => keyOf(x) === request.key) : undefined;
    if (p && request.thread === null) asked.current.review(p);
    else if (p) asked.current.show(p, { asReviewer: false, thread: request.thread });
    else {
      // Not synced yet: it opens here once a sync brings it.
      asked.current.pick(request.key);
      setReviewing(request.key);
      setAsReviewer(false);
      setStartAt(request.thread);
      setPart(null);
    }
    onOpened();
  }, [request, onOpened, inbox]);
  // A sync that drops the pull request (merged, abandoned) ends its review for good: the inbox shows again.
  useEffect(() => {
    if (reviewing !== null && !reviewed) setReviewing(null);
  }, [reviewing, reviewed]);
  // Leaving a review unmounts what had focus, and the window refocuses only when the view changes: put focus back on
  // the picked row, so J/K work again, unless the user already moved it somewhere.
  const list = useRef<HTMLDivElement>(null);
  const wasReviewing = useRef(false);
  useEffect(() => {
    const back = wasReviewing.current && reviewing === null;
    wasReviewing.current = reviewing !== null;
    const idle = document.activeElement === null || document.activeElement === document.body;
    if (back && idle) list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [reviewing]);
  if (reviewed?.group === "yours" && !asReviewer)
    return (
      <YourPull
        pull={reviewed}
        threads={threads}
        actions={yours}
        diff={diff}
        lines={lines}
        start={startAt}
        onBack={() => {
          setReviewing(null);
          setStartAt(null);
        }}
      />
    );
  if (reviewed)
    return (
      <PullReview
        key={reviewing}
        pull={reviewed}
        now={now}
        syncedAt={inbox.state === "synced" ? inbox.at : ""}
        diff={diff}
        iterations={iterations}
        pushRead={pushRead}
        lines={lines}
        definitions={definitions}
        readAgain={readAgain}
        threads={threads}
        post={post}
        onReviewing={onReviewing}
        asked={part}
        readYours={readerOf(reviewed, yours)}
        onBack={() => setReviewing(null)}
        wrap={wrap}
      />
    );
  return (
    <InboxList
      inbox={inbox}
      now={now}
      list={list}
      lines={inList}
      onSignIn={onSignIn}
      onSyncNow={onSyncNow}
      onReview={review}
      onWhole={(p) => show(p, { asReviewer: true, thread: null, part: "whole" })}
      onTogether={onTogether ?? (([first]) => first && review(first))}
      onSelfReview={(p) => show(p, { asReviewer: true, thread: null })}
      readAgain={readAgain}
      merge={merge}
      onMergeFailed={onMergeFailed}
      startStep={startStep}
      starting={starting}
      reads={{ diff, lines }}
    />
  );
}
