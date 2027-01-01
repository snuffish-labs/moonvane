import type {
  Definitions,
  Inbox,
  InboxPull,
  PostAt,
  PostComment,
  PostOutcome,
  PostSettle,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type CSSProperties, type RefObject, useContext, useEffect, useMemo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { useFindField } from "../find/find-key.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { typing } from "../keys.js";
import { Linked } from "../linked.js";
import { useBesideSize } from "../list/beside.js";
import { shareOfParent, usePanelSize } from "../panel-size.js";
import { Nowhere } from "../places/Nowhere.js";
import type { CameFrom } from "../window/came-from.js";
import { AskMerge, type Merge } from "./AskMerge.js";
import type { Reviewing } from "./count.js";
import { findLead } from "./find.js";
import { type BothInbox, onGitHub } from "./host.js";
import { foldOf, leadOf } from "./lead.js";
import { KeepsReview } from "./left.js";
import { type LinkedTo, useLinkedTo } from "./linked-place.js";
import { MarkReady } from "./MarkReady.js";
import type { MergePull } from "./MergeFrame.js";
import type { NextStep, Step } from "./NextStep.js";
import { byNext, keyOf, type NextPull } from "./next.js";
import { type OwnStep, STEPS, stepOf } from "./own-step.js";
import type { Vote } from "./PostSheet.js";
import { type Acts, GroupPanel, PullBody, PullPanel, type ReadsPull } from "./PullDetail.js";
import { folding, PullList } from "./PullList.js";
import { PullReview } from "./PullReview.js";
import { asEnter, askedOf, hasLatePush, hasNews, hasToWorkThrough, type OpenAt, type PullsAt } from "./place.js";
import { type PullLines, TABS, usePullLines } from "./pull-lines.js";
import { draftOf, isReady, isSent, MARKED, mergeOf, sentKey } from "./ready.js";
import { SyncState } from "./SyncState.js";
import { syncWords } from "./sync-words.js";
import { LeftOut, ViewMenu } from "./ViewMenu.js";
import { PLAIN, peopleIn, repositoriesIn } from "./view.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

/** The keys the list answers to, at its foot, on a line where ↵ does `enter`. `starts`: Claude can start on it. */
const footOn = (chips: Chips, enter: string, starts: boolean): readonly KeyHint[] => [
  [["J", "K"], "next, previous"],
  [["↵"], enter],
  ...(starts ? [[[chips("pulls.start")], "start with Claude"] satisfies KeyHint] : []),
  [[chips("pulls.next")], "next to review"],
  [["⇥"], "switch list"],
];
/** The same in a narrow view, where the picked one opens under its row. */
const NARROW_FOOT: readonly KeyHint[] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, close here"],
  [["↵"], "review"],
];
/** While the View menu is open, where the keys are its. */
const VIEW_FOOT: readonly KeyHint[] = [
  [["↑", "↓"], "next, previous"],
  [["↵"], "pick"],
  [["Esc"], "close"],
];
/** While you look for something, where the keys are the Find box's. */
const FIND_FOOT: readonly KeyHint[] = [
  [["Esc"], "clear"],
  [["↑", "↓"], "next, previous"],
  [["↵"], "go to it"],
];

/** What ↵ on a row does, in its menu's words. */
function rowOpens(pull: InboxPull): string {
  if (hasLatePush(pull)) return "See the push";
  if (pull.group === "yours") return hasToWorkThrough(pull) ? "Work through comments" : "Open";
  return hasNews(pull) ? "Review what's new" : "Start review";
}

/** The buttons for what comes next, without the words that can stand in their place. */
const buttonsOf = ({ step, also }: { step: NextStep; also: Step | null }): Step[] =>
  [step, also].filter((s) => s !== null && typeof s !== "string");

/** The group of board B1 for a row: what the open row's primary button and its Start review beside it do. */
function rowMenu(
  { pull, reason }: NextPull,
  picked: boolean,
  chips: Chips,
  act: Pick<Acts, "onReview" | "onWhole" | "onSelfReview" | "step" | "also" | "linkedTo">,
) {
  // Enter starts the review of the picked row only; a right-click doesn't pick.
  const first: MenuAction = {
    label: rowOpens(pull),
    ...(picked && !act.linkedTo ? { keys: "↵" } : {}),
    onSelect: act.onReview,
  };
  const next = buttonsOf(act).map((step) => ({
    label: step.label,
    ...(picked ? { keys: chips(step.shortcut) } : {}),
    onSelect: step.run,
  }));
  const whole = {
    label: "Whole pull request",
    ...(picked ? { keys: chips("pulls.whole") } : {}),
    onSelect: act.onWhole,
  };
  if (hasNews(pull)) return [[...next, first, whole]];
  // What was pushed is looked at before a merge, but after what stops it.
  const ways = reason?.why === "late" ? [first, ...next] : [...next, first];
  return [[...ways, ...(pull.group === "yours" ? [{ label: "Start review", onSelect: act.onSelfReview }] : [])]];
}

/** What asks for Claude's first read of the review's pull request: a sync reads a teammate's, the review your own. */
function readerOf(pull: InboxPull, yours: YoursActions): YoursActions["read"] | undefined {
  return pull.group === "yours" ? yours.read : undefined;
}

/** Where the pull requests come from: "contoso/web" when they share one project, else how many projects. */
export function sourceOf(pulls: InboxPull[]): string | null {
  const projects = [...new Set(pulls.map((p) => `${p.organization}/${p.project}`))];
  if (projects.length === 0) return null;
  return projects.length === 1 ? (projects[0] ?? null) : `${projects.length} projects`;
}

/** "synced 2m ago", as the head says it, with where from on hover. */
function SyncLine({ inbox, now }: { inbox: BothInbox; now: number }) {
  if (inbox.state === "signed-out") return null;
  if (inbox.state !== "synced")
    return <p className="kd-pulls-sync">{inbox.state === "syncing" ? "first sync" : "not synced"}</p>;
  const source = sourceOf(inbox.pulls);
  const hosts = { too: "Azure DevOps and GitHub", alone: "GitHub" };
  const host = inbox.gitHub ? hosts[inbox.gitHub] : "Azure DevOps";
  return (
    <p className="kd-pulls-sync" title={`${host}${source ? ` · ${source}` : ""}`}>
      {inbox.reading ? `reading ${inbox.reading}` : syncWords(inbox, now)}
    </p>
  );
}

/** Looks through every pull request of the shown tab, also those in a folded group (board PL-find). Its key and ⌘F go to it. */
function Find({ find }: { find: PullLines["find"] }) {
  useFindField(find.box);
  const chips = useKeys();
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
      <Kbd keys={find.query ? "Esc" : chips("pulls.find")} />
    </label>
  );
}

/** Where the list would be when it has none to show: nothing found, all left out by the view, or an empty tab. */
function NoRows({ tab, setTab, find, viewing }: PullLines) {
  const { place } = viewing.view;
  if (place && viewing.shownRepositories?.length === 0)
    return <Nowhere line={`No pull request is open in ${place.name} right now.`} />;
  if (find.of === 0 && viewing.hides > 0)
    return (
      <EmptyState scene="same" line={`The view leaves out every pull request here, ${viewing.hides} in all.`}>
        <Button variant="secondary" onClick={() => viewing.bringBack(PLAIN)}>
          Show them
        </Button>
      </EmptyState>
    );
  if (find.words.length === 0 || find.of === 0)
    return (
      <EmptyState scene="calm" line={tab.none}>
        {tab.value !== "everything" && (
          <Button variant="secondary" onClick={() => setTab("everything")}>
            Show all
          </Button>
        )}
      </EmptyState>
    );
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
function Head(props: { inbox: BothInbox; now: number; lines: PullLines; from: CameFrom | null; onBack: () => void }) {
  const { inbox, now, lines, from, onBack } = props;
  const { all, entries, viewing } = lines;
  return (
    <header className="kd-pulls-head">
      {from && (
        <Button variant="quiet" {...(lines.find.query ? {} : { kbd: "Esc" })} onClick={onBack}>
          {from.name}
        </Button>
      )}
      <h1 className="kd-pulls-title">
        Pull requests
        <HelpMark part="pulls" />
      </h1>
      {all.length > 0 && (
        <div className="kd-pulls-tabs">
          <RadioGroup
            className="kd-tab-strip"
            aria-label="Show"
            value={lines.tab.value}
            onValueChange={(v) => lines.setTab(TABS.find((t) => t.value === v)?.value ?? "everything")}
          >
            {TABS.map((t) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={t.value} className="kd-tab">
                <Radio value={t.value} className="kd-sr-only" />
                {t.value === "everything" ? t.label : `${t.label} · ${entries.filter(t.fits).length}`}
              </label>
            ))}
          </RadioGroup>
          <Kbd keys="⇥" />
          <HelpMark part="pulls.tabs" />
        </div>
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
function footOf(inbox: Inbox, lines: PullLines, step: NextStep, chips: Chips): readonly KeyHint[] {
  const { viewing, find, listed, room, at } = lines;
  // With no list to show, all there is to do is to try again.
  if (inbox.state === "failed") return [[[chips("pulls.sync")], "try again"]];
  if (listed.length === 0 && find.words.length === 0) return [];
  if (viewing.open) return VIEW_FOOT;
  if (find.words.length > 0) return listed.length > 0 ? FIND_FOOT : FIND_FOOT.slice(0, 1);
  if (!room.beside) return NARROW_FOOT;
  if (at && !at.pull) return footOn(chips, at.together ? "review together" : "unfold group", false);
  return footOn(chips, "review", step !== null && typeof step !== "string" && step.shortcut === "pulls.start");
}

const Foot = ({ keys: foot }: { keys: readonly KeyHint[] }) => <HelpKeys hints={foot} />;

/** Whether the latest sync read all there is. */
const isWhole = (inbox: BothInbox) =>
  inbox.state === "synced" && inbox.error === null && inbox.failures.length === 0 && !inbox.reading;

/** Presses the open row's Read again, which has the key when it shows, and otherwise syncs. */
function readAgainOr(sync: () => void, view: HTMLElement | null): void {
  const again = view?.querySelector<HTMLButtonElement>("[data-read-again]");
  if (again) again.click();
  else sync();
}

/** Syncs now, or has Claude read the open pull request again when its read failed. On the window, since a view with no row to focus leaves the focus outside it. */
function useSyncKey(view: RefObject<HTMLElement | null>, on: boolean, onSyncNow: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isKey(e, "pulls.sync") || e.defaultPrevented || typing(e.target)) return;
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

/** The list's share of a wide view beside the picked one, in percent. */
const LIST = { usual: 58.5, min: 40, max: 65 };
type ReadAgain = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;

/** The picked PR or folded/batch group panel beside the list. */
function SidePanel(props: {
  lines: PullLines;
  now: number;
  acts: (e: NextPull) => Acts;
  reads: ReadsPull;
  onTogether: (pulls: InboxPull[]) => void;
}) {
  const { lines, now, acts, reads, onTogether } = props;
  const { at, listed, room } = lines;
  if (!room.beside || !at) return null;
  const { together } = at;
  if (together)
    return (
      <GroupPanel
        key={at.key}
        over="Dependency updates"
        title={`${together.length} passed and can be reviewed in one go`}
        note="Opens the first and steps to the next after each vote."
        pulls={together}
        now={now}
        onRest={lines.refocus}
        action={`Review ${together.length} together`}
        onAction={() => onTogether(together)}
      />
    );
  if (folding(at.group)) {
    const entries = listed.filter((e) => e.group === at.group);
    if (!at.pull)
      return (
        <GroupPanel
          key={at.key}
          over="Later"
          {...foldOf(at.group, entries, now)}
          pulls={entries.map((e) => e.pull)}
          now={now}
          onRest={lines.refocus}
          action="Unfold group"
          onAction={() => lines.fold(at.group, false)}
        />
      );
  }
  const shown = listed.find((e) => e.pull === at.pull);
  if (!shown) return null;
  return (
    <PullPanel
      key={keyOf(shown.pull)}
      entry={shown}
      picked
      now={now}
      wide={room.wide}
      onRest={lines.refocus}
      {...acts(shown)}
      {...reads}
    />
  );
}

type Size = ReturnType<typeof usePanelSize>;

/** The divider beside the picked one: in the widest windows it sizes the list, by its share, or else the panel. */
const SideEdge = ({ wide, list, panel }: { wide: boolean; list: Size; panel: Size }) =>
  wide ? (
    <Divider {...list} className="kd-pull-divider" what="pull request list" dir="row" step={5} unit={shareOfParent} />
  ) : (
    <Divider {...panel} className="kd-pull-divider" what="pull request panel" dir="row" side="after" step={16} />
  );

/** Marking your own drafts ready: the one the dialog asks about, and those the host took, until the list has them so too. */
function useMarking(inbox: BothInbox, { all, pick }: PullLines) {
  const [entry, setEntry] = useState<NextPull | null>(null);
  const [keys, setKeys] = useState<readonly string[]>([]);
  const marked = keys.filter((key) => all.some((e) => e.pull.draft && keyOf(e.pull) === key));
  // One made a draft again can be marked again.
  if (marked.length < keys.length) setKeys(marked);
  return {
    entry,
    close: () => setEntry(null),
    onSent: () => entry && setKeys((was) => [...was, keyOf(entry.pull)]),
    isMarked: (pull: InboxPull) => marked.includes(keyOf(pull)),
    /** What Claude can do about what is in its way comes first, with Mark ready… beside it. */
    stepsOf(e: NextPull, claude: NextStep): Pick<Acts, "step" | "also"> {
      const draft = draftOf(e, inbox, marked);
      if (draft === null) return { step: claude, also: null };
      if (draft !== "can") return { step: claude ?? draft, also: null };
      const run = () => {
        pick(keyOf(e.pull));
        setEntry(e);
      };
      const mark = { label: "Mark ready…", shortcut: "pulls.merge" as const, note: "Asks before it sends.", run };
      return claude === null ? { step: mark, also: null } : { step: claude, also: mark };
    },
  };
}

function AskReady(props: {
  marking: ReturnType<typeof useMarking>;
  now: number;
  yours: YoursActions;
  onLate: (why: string) => void;
  onRest: () => void;
}) {
  const { marking, now, yours, onLate, onRest } = props;
  const { entry } = marking;
  if (!entry) return null;
  return (
    <MarkReady
      pull={entry.pull}
      reason={entry.reason}
      now={now}
      markReady={yours.markReady}
      leftHere={yours.leftHere}
      onSent={marking.onSent}
      onLate={onLate}
      onClose={() => {
        marking.close();
        onRest();
      }}
    />
  );
}

/** The inbox itself: its head, the list with what stands over it, the picked one beside it where there is room, and its keys. */
function InboxList(props: {
  inbox: BothInbox;
  now: number;
  lines: PullLines;
  onSignIn: () => void;
  onSyncNow: () => void;
  onReview: (pull: InboxPull) => void;
  onSeePush: (key: string) => void;
  onWhole: (pull: InboxPull) => void;
  onSelfReview: (pull: InboxPull) => void;
  onTogether: (pulls: InboxPull[]) => void;
  readAgain: ReadAgain | undefined;
  merge: Merge;
  yours: YoursActions;
  onMergeFailed: (why: string) => void;
  startStep: (pull: InboxPull, step: OwnStep) => void;
  starting: readonly string[];
  reads: ReadsPull;
  from: CameFrom | null;
  linkedTo: LinkedTo | null;
}) {
  const {
    inbox,
    now,
    lines,
    onSignIn,
    onSyncNow,
    onReview,
    onSeePush,
    onWhole,
    onSelfReview,
    onTogether,
    readAgain,
    merge,
    yours,
    onMergeFailed,
    startStep,
    starting,
    from,
    linkedTo,
  } = props;
  const links = useContext(Linked);
  const onBack = () => from && links?.onBack(from.to);
  const { all, listed, find, viewing, at, opened, room } = lines;
  const finding = find.words.length > 0;
  useSyncKey(lines.region, inbox.state !== "signed-out", onSyncNow);
  const chips = useKeys();
  const leftOut = <LeftOut view={viewing.view} onView={viewing.bringBack} />;
  const left = all.filter((a) => !lines.ordered.some((e) => e.pull === a.pull));
  const isPicked = (p: InboxPull) => keyOf(p) === at?.key;
  const [merging, setMerging] = useState<MergePull | null>(null);
  // The host has these: the list shows them until a sync drops them.
  const [sent, setSent] = useState<readonly string[]>([]);
  const marking = useMarking(inbox, lines);
  const claudeStep = (e: NextPull): NextStep => {
    const step = stepOf(e);
    if (!step) return null;
    // Only Azure DevOps' list is kept from the last run; one from GitHub was read in this one.
    if (inbox.state !== "synced" || (inbox.kept && !onGitHub(e.pull))) return "When synced";
    if (inbox.offline) return "When you're online";
    const key = keyOf(e.pull);
    if (starting.includes(key)) return "Starting Claude…";
    const run = () => {
      lines.pick(key);
      startStep(e.pull, step);
    };
    return { ...STEPS[step], shortcut: "pulls.start" as const, run };
  };
  /** What is on its way for a pull request, which its row says instead of its reason. */
  const doing = (e: NextPull) => {
    const { pull } = e;
    if (starting.includes(keyOf(pull))) return "Starting Claude…";
    const { head } = pull;
    // One that Azure DevOps stopped has a reason again, and isn't ready.
    return isReady(e) && head !== null && isSent({ ...pull, head }, sent) ? "Merge sent" : null;
  };
  const nextStep = (e: NextPull): Pick<Acts, "step" | "also"> => {
    const ready = mergeOf(e, inbox, sent);
    if (ready === null) return marking.stepsOf(e, claudeStep(e));
    if (typeof ready === "string") return { step: ready, also: null };
    const run = () => {
      lines.pick(keyOf(e.pull));
      setMerging(ready);
    };
    const note =
      e.reason?.why === "late" ? "Once you have seen it, it goes back to Ready to merge." : "Asks before it merges.";
    return { step: { label: "Merge…", shortcut: "pulls.merge" as const, note, run }, also: null };
  };
  const acts = (e: NextPull) => ({
    onReview: () => onReview(e.pull),
    onWhole: () => onWhole(e.pull),
    onSelfReview: () => onSelfReview(e.pull),
    onReadAgain: readAgain && (() => readAgain(e.pull)),
    readKey: isWhole(inbox),
    ...nextStep(e),
    linkedTo: isPicked(e.pull) ? linkedTo : null,
  });
  const width = usePanelSize("pull-list", LIST);
  const beside = useBesideSize("pull-panel", lines.region, room.roomy ? 480 : 400);
  const entry = listed.find((e) => isPicked(e.pull));
  const next = entry ? nextStep(entry) : { step: null, also: null };
  const keys = footOf(inbox, lines, next.step, chips);
  const escBack = from !== null && !finding && !viewing.open;
  const foot: readonly KeyHint[] = escBack ? [...keys, [["Esc"], `back to ${from.name}`]] : keys;
  const hasPanel = room.beside && at !== undefined;
  return (
    <section
      ref={lines.region}
      className="kd-pulls"
      aria-label="Pull requests"
      tabIndex={-1}
      style={{ "--pull-list": `${width.value}%`, "--beside": `${beside.value}px` } as CSSProperties}
      onKeyDown={(e) => {
        if (escBack && e.key === "Escape" && !e.repeat && !e.defaultPrevented && !typing(e.target)) {
          e.preventDefault();
          return onBack();
        }
        if (all.length === 0) return;
        lines.onKeyDown(e, {
          review: linkedTo?.onGo ?? onReview,
          whole: entry && hasNews(entry.pull) ? () => onWhole(entry.pull) : null,
          together: onTogether,
          steps: buttonsOf(next),
        });
      }}
    >
      <Head {...{ inbox, now, lines, from, onBack }} />
      <div className="kd-pulls-main">
        <SyncState inbox={inbox} now={now} onSignIn={onSignIn} onSyncNow={onSyncNow} />
        {all.length > 0 && listed.length === 0 && (
          <>
            {leftOut}
            <NoRows {...lines} />
          </>
        )}
        {listed.length > 0 && (
          <PullList
            sections={lines.sections}
            by={viewing.view.group}
            only={viewing.shownRepositories?.length === 1 ? (viewing.shownRepositories[0] ?? null) : null}
            lead={finding ? findLead(lines.ordered, find.of, find.query) : leadOf(lines.ordered, left, isWhole(inbox))}
            words={find.words}
            now={now}
            picked={at?.key ?? null}
            onPick={lines.pick}
            folds={lines.folds}
            onFold={lines.fold}
            room={lines.room}
            opened={room.beside ? undefined : opened}
            onOpen={(key) => {
              lines.pick(key);
              lines.toggle(key);
            }}
            onReview={onReview}
            onTogether={onTogether}
            body={(e) => <PullBody entry={e} now={now} picked={isPicked(e.pull)} {...acts(e)} />}
            doing={(e) => (marking.isMarked(e.pull) ? MARKED : doing(e))}
            menu={(e) => rowMenu(e, isPicked(e.pull), chips, acts(e))}
          >
            {leftOut}
          </PullList>
        )}
      </div>
      {hasPanel && (
        <>
          <SideEdge wide={room.wide} list={width} panel={beside} />
          <SidePanel lines={lines} now={now} acts={acts} reads={props.reads} onTogether={onTogether} />
        </>
      )}
      {foot.length > 0 && <Foot keys={foot} />}
      <AskReady {...{ marking, now, yours }} onLate={onMergeFailed} onRest={lines.refocus} />
      {merging && (
        <AskMerge
          pull={merging}
          now={now}
          merge={merge}
          onSeePush={() => {
            setMerging(null);
            onSeePush(keyOf(merging));
          }}
          onSent={() => setSent((s) => [...s, sentKey(merging)])}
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
 * to do next (plan PL2), with the picked one beside them, or open under its row in a narrow view (plan PV).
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
  startOwn,
  starting,
  yours,
  at,
  onAt,
  onOpen,
  onReviewing,
  onTogether,
  wrap = false,
}: {
  inbox: BothInbox;
  now: number;
  /** Opens Settings, where Accounts signs in. */
  onSignIn: () => void;
  /** The bridge's `moonvane.pulls.syncNow`, for its key and Try again. */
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
  at: PullsAt;
  onAt: (change: (was: PullsAt) => PullsAt) => void;
  /** Opens a pull request in its session (RS2, RS5), or here where it has none. */
  onOpen: (pull: InboxPull, at: OpenAt) => void;
  /** The teammate's pull request open in the review, for the window's breadcrumb and status bar. */
  onReviewing: (r: Reviewing | null) => void;
  /** Reviews these one after another, each once the one before has your vote; without it the first one opens. */
  onTogether?: (pulls: InboxPull[]) => void;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: Vote,
    at: PostAt,
  ) => Promise<PostOutcome>;
  merge: Merge;
  /** Why a merge or marking ready failed, when this view was left before Azure DevOps answered, or its push can't be shown. */
  onMergeFailed: (why: string) => void;
  /** Has Claude start on what is in the way of your own pull request, in its session. */
  startStep: (pull: InboxPull, step: OwnStep) => void;
  /** Starts the session of your own pull request, and shows the page over it. */
  startOwn: (pull: InboxPull) => void;
  /** Those whose session wasn't told yet, by key: until then a second press would ask twice. */
  starting: readonly string[];
  /** Settings › Vim's Wrap at the ends, for the review's motions. */
  wrap?: boolean;
}) {
  const entries = inbox.state === "synced" ? byNext(inbox.pulls, now) : [];
  // By its key, so a sync's new copy of the open one keeps its review open.
  const { open } = at;
  const reviewed = entries.find((e) => keyOf(e.pull) === open?.key)?.pull;
  const onPick = (row: string | null) => onAt((was) => (was.row === row ? was : { ...was, row, place: null }));
  const inList = usePullLines(entries, at.row, onPick, !reviewed, at.from);
  // One object for each time it was opened, since a new one asks again.
  const asked = useMemo(() => open && askedOf(open), [open]);
  const onBack = () => onAt((was) => ({ ...was, open: null }));
  const review = (p: InboxPull) => onOpen(p, asEnter(p));
  const seePush = (key: string) => {
    // Gone from the list when a sync since has it merged.
    const pull = entries.find((e) => keyOf(e.pull) === key)?.pull;
    if (pull) return onOpen(pull, { asReviewer: false, thread: null, part: "new" });
    onMergeFailed(
      "It isn't in your list any more: someone may have merged or closed it, so its push can't be shown here.",
    );
    inList.refocus();
  };
  const line = inList.at;
  const linkedTo = useLinkedTo(line?.key === at.row ? line?.pull : null, at.place, threads, onOpen);
  /** What Start with Claude waits for on your own page, in the words of its button; null when it can be pressed. */
  const waitOf = (pull: InboxPull) => {
    if (starting.includes(keyOf(pull))) return "Starting…";
    return inbox.state === "synced" && inbox.kept && !onGitHub(pull) ? "When synced" : null;
  };
  // Your own pull request opens in the author view, unless you chose to read it as a reviewer does.
  if (open && reviewed?.group === "yours" && !open.asReviewer)
    return (
      <KeepsReview key={`yours ${keyOf(reviewed)}`} pull={reviewed}>
        <YourPull
          pull={reviewed}
          threads={threads}
          actions={yours}
          diff={diff}
          iterations={iterations}
          lines={lines}
          start={open.thread}
          starts={{ onStart: () => startOwn(reviewed), wait: waitOf(reviewed) }}
          place={open.place}
          asked={asked}
          now={now}
          onBack={onBack}
          wrap={wrap}
        />
      </KeepsReview>
    );
  if (reviewed)
    return (
      <KeepsReview key={keyOf(reviewed)} pull={reviewed}>
        <PullReview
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
          asked={asked}
          readYours={readerOf(reviewed, yours)}
          onBack={onBack}
          wrap={wrap}
        />
      </KeepsReview>
    );
  return (
    <InboxList
      inbox={inbox}
      now={now}
      lines={inList}
      onSignIn={onSignIn}
      onSyncNow={onSyncNow}
      onReview={review}
      onSeePush={seePush}
      onWhole={(p) => onOpen(p, { asReviewer: true, thread: null, part: "whole" })}
      onTogether={onTogether ?? (([first]) => first && review(first))}
      onSelfReview={(p) => onOpen(p, { asReviewer: true, thread: null })}
      readAgain={readAgain}
      merge={merge}
      yours={yours}
      onMergeFailed={onMergeFailed}
      startStep={startStep}
      starting={starting}
      reads={{ diff, lines }}
      from={at.from}
      linkedTo={linkedTo}
    />
  );
}
