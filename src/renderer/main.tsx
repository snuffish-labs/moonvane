// MoonVane's renderer (plan 0d4b). It draws the window's chrome (step 2b: title bar, sidebar, status bar), Needs you
// (4b), and every session main runs (2a), each shown with vc's session view and MoonVane's own chat column in vc's
// chat slot (0d4c2c2).

import type { ImageInput, RecentFolder } from "@moonvane/core/protocol";
import {
  type ComponentProps,
  lazy,
  type ReactNode,
  type RefObject,
  StrictMode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { errorText } from "./error-text.js";
import type { ReviewAsk } from "./review/ReviewView.js";
import { ReadImage } from "./review/read-image.js";
import { type SettingMsg, sessionShortcuts } from "./session/types.js";
import "@ui-sdk/core/web.css";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import "./chat/reading.css";
import "./chat/turn.css";
import "./chat/fold.css";
import "./chat/composer.css";
import "./chat/mine.css";
import "./chat/band.css";
import "./chat/proposal.css";
import "./chat/receipt.css";
import "./chat/ended.css";
import "./window/window.css";
import "./needs-you/needs-you.css";
import "./review/review.css";
import "./home/home.css";
import "./usage/usage.css";
import "./session-menu/session-menu.css";
import "./handoff/handoff.css";
import "./new-plan/new-plan.css";
import type {
  Builds,
  Discussion,
  Discussions,
  ExplainedBuild,
  FailedStep,
  Inbox,
  InboxPull,
  NewComment,
  Work,
  WorkItemKey,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { CloudRow } from "../main/cloud/cloud-sessions.js";
import type { PhaseNext, WrittenHandoff } from "../main/plans/handoffs.js";
import type { PlanView } from "../main/plans/plans.js";
import type { ReviewPull, SessionInfo, SessionItem } from "../main/sessions/sessions.js";
import type { SetupCheck } from "../main/sessions/setup-checks.js";
import {
  buildsTrouble,
  cardsOf,
  counted,
  type Entry,
  type PastAsk,
  type Waiting,
  waitingBuilds,
} from "../shared/cards.js";
import { pickedFor } from "../shared/copied.js";
import { foldersOf, startedInOf } from "../shared/folders.js";
import type { PastDecision } from "../shared/ipc.js";
import { DEFAULT_KEY_MAP, type KeyMap, type VimKeys } from "../shared/key-map.js";
import type { Limits } from "../shared/limits.js";
import { DEFAULT_SETTINGS, type QueueOrder, vimOf } from "../shared/settings.js";
import { dividers, resize, type Target, type Workspace } from "../shared/workspaces.js";
import { bridge } from "./bridge.js";
import { PlanPane } from "./chat/PlanPane.js";
import { PlanStrip } from "./chat/PlanStrip.js";
import { chime } from "./chime.js";
import { type CoordinatorTab, useCoordinatorTab } from "./coordinator/coordinator-tab.js";
import type { RuleDrafts } from "./coordinator/rule-drafts.js";
import { allSessions, type TabWords, workCount, workWords } from "./devops/groups.js";
import type { OpenItem } from "./devops/item/WorkItemPage.js";
import { useOpenItems } from "./devops/open-items.js";
import { DEVOPS_START, threadKey } from "./devops/place.js";
import type { ItemDraft } from "./devops/start/item-draft.js";
import { messageWith } from "./devops/start/message.js";
import { drawMarks } from "./feedback/draw.js";
import type { Next } from "./handoff/StartsWith.js";
import { FolderDrop } from "./home/FolderDrop.js";
import { type FirstMessage, Home, type HomeProps, type StartIn, useHomeDraft } from "./home/Home.js";
import { SetupChecks } from "./home/SetupChecks.js";
import type { Where } from "./home/WhereMenu.js";
import type { ShortcutScope } from "./keys.js";
import { useLaunchView } from "./launch-view.js";
import { type Filter, fits, type Listed, landingCard, listed, NeedsYou, nextCard } from "./needs-you/NeedsYou.js";
import { useOutbox } from "./needs-you/outbox.js";
import type { PaletteContext } from "./palette/items.js";
import { ReadAvatar } from "./pulls/Avatar.js";
import type { Asked } from "./pulls/asked.js";
import { pullsCount, pullsWords, type Reviewing } from "./pulls/count.js";
import { onDrafts } from "./pulls/drafts.js";
import { forget, spent } from "./pulls/ended.js";
import { fixMessage } from "./pulls/fix-message.js";
import { keyOf } from "./pulls/next.js";
import type { OwnStep } from "./pulls/own-step.js";
import type { OpenAt } from "./pulls/PullsView.js";
import { useRefused } from "./pulls/refused.js";
import { samePull } from "./pulls/same-pull.js";
import { useTogether } from "./pulls/together.js";
import { useSyncOnline } from "./pulls/use-sync-online.js";
import type { YoursActions } from "./pulls/YourPull.js";
import { type SessionSnapshot, SessionViews } from "./session/session-views.js";
import { dispatchSurfaceCommand } from "./session/surface-commands.js";
import type { FromSession, RunPlace } from "./session-menu/RunIn.js";
import { resetTo, SessionMenu } from "./session-menu/SessionMenu.js";
import { LimitBanner } from "./usage/LimitBanner.js";
import { UsageMeters } from "./usage/UsageMeters.js";
import {
  afterPhase,
  archive,
  archiveEnded,
  backToCli,
  markDone,
  scopeOf,
  stopOwn,
  viewName,
  warnsOfWaiting,
} from "./window/actions.js";
import { coordinatorRows } from "./window/coordinator-rows.js";
import { type SessionDrag, useSessionDrag } from "./window/drag.js";
import { ErrorBanner } from "./window/ErrorBanner.js";
import { focusMessageBoxOf, scrollToDecided } from "./window/focus.js";
import { stageShows, uncoverChat, useEscRestores } from "./window/maximize.js";
import { useStatusMessages } from "./window/messages.js";
import { Drops, Panes } from "./window/Panes.js";
import { type Maximize, type PaneIntent, placeKey } from "./window/pane-keys.js";
import type { RowActions } from "./window/row-menu.js";
import { useRowOrder } from "./window/row-order.js";
import {
  ageOf,
  cloudRows,
  commentsOn,
  folderName,
  isCloud,
  movedSince,
  nameOf,
  oneRowEach,
  ownRow,
  pick,
  placeOf,
  planRows,
  reviewRow,
  shortPath,
  stageOf,
  waitsAloud,
  withClashes,
  workspaceRows,
} from "./window/sessions.js";
import {
  DEVOPS,
  HISTORY,
  HOME,
  NEEDS_YOU,
  PULLS,
  type SessionEntry,
  Window,
  type WorkspaceEntry,
} from "./window/Window.js";

// Views and sheets the window doesn't show at first paint load on first use, so its main chunk stays small (PB5).
const CloudReview = lazy(async () => ({ default: (await import("./cloud/CloudReview.js")).CloudReview }));
const CloudView = lazy(async () => ({ default: (await import("./cloud/CloudView.js")).CloudView }));
const FeedbackView = lazy(async () => ({ default: (await import("./feedback/FeedbackView.js")).FeedbackView }));
const HandoffSheet = lazy(async () => ({ default: (await import("./handoff/HandoffSheet.js")).HandoffSheet }));
const NewPlanSheet = lazy(async () => ({ default: (await import("./new-plan/NewPlanSheet.js")).NewPlanSheet }));
const HistoryView = lazy(async () => ({ default: (await import("./history/HistoryView.js")).HistoryView }));
const PaletteOverlay = lazy(async () => ({
  default: (await import("./palette/PaletteOverlay.js")).PaletteOverlay,
}));
const DevOpsView = lazy(async () => ({ default: (await import("./devops/DevOpsView.js")).DevOpsView }));
const OwnPull = lazy(async () => ({ default: (await import("./pulls/OwnPull.js")).OwnPull }));
const PullsView = lazy(async () => ({ default: (await import("./pulls/PullsView.js")).PullsView }));
const ReviewSession = lazy(async () => ({ default: (await import("./pulls/ReviewSession.js")).ReviewSession }));
const RenameSheet = lazy(async () => ({ default: (await import("./session-menu/RenameSheet.js")).RenameSheet }));
const RunPhase = lazy(async () => ({ default: (await import("./session-menu/RunPhase.js")).RunPhase }));
const LandingPage = lazy(async () => ({ default: (await import("./coordinator/Landing.js")).LandingPage }));
const NotesPage = lazy(async () => ({ default: (await import("./coordinator/Notes.js")).NotesPage }));
const WorksIn = lazy(async () => ({ default: (await import("./coordinator/WorksIn.js")).WorksIn }));
const RulesPage = lazy(async () => ({ default: (await import("./coordinator/Rules.js")).RulesPage }));
const ReviewView = lazy(async () => ({ default: (await import("./review/ReviewView.js")).ReviewView }));
const ShortcutsSheet = lazy(async () => ({ default: (await import("./shortcuts/ShortcutsSheet.js")).ShortcutsSheet }));

/** Ages are in whole minutes, so the rows redraw twice a minute. */
const TICK_MS = 30_000;
const mac = navigator.userAgent.includes("Macintosh");
/** The Review tab's diff from main; one function, since the view reloads when it changes. */
const reviewDiff = bridge().review.diff;
const reviewed = bridge().review.reviewed;
const reviewLines = bridge().review.lines;
const reviewImage = bridge().review.image;
const reviewRevert = bridge().review.revert;
const reviewOpen = bridge().review.open;
const spendByDay = bridge().spendByDay;
const appErrors = bridge().errors;
/** What a pull request's review asks of main, in Pull requests and in a review session. */
const { diff, iterations, pushRead, lines, definitions, threads, post, readAgain, merge } = bridge().pulls;
const pullCalls = { diff, iterations, pushRead, lines, definitions, threads, post, readAgain };

/** What a session asked its Review tab to show, until that view has switched. */
type AskReview = { id: string; ask: ReviewAsk } | null;
const askOf = (asked: AskReview, session: string): ReviewAsk | null => (asked?.id === session ? asked.ask : null);

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The title bar's light or dark switch; main saves it as Settings' theme. */
function switchTheme(notice: (message: string) => void): void {
  bridge()
    .toggleTheme()
    .catch((err: unknown) => notice(`Couldn't switch light or dark: ${errorText(err)}`));
}

/** The title bar's traffic-light controls off macOS (close, minimise, maximise). */
function controlWindow(action: "close" | "minimize" | "maximize", notice: (message: string) => void): void {
  bridge()
    .controlWindow(action)
    .catch((err: unknown) => notice(`Couldn't ${action} the window: ${errorText(err)}`));
}

/** A dropped folder's path; null, with the status bar saying so, for one that isn't on this computer. */
function droppedPath(folder: File, notice: (message: string) => void): string | null {
  const path = bridge().pathOf(folder);
  if (!path) notice("That isn't a folder on this computer.");
  return path || null;
}

/** The status bar's word for a shown session main can't reach yet; its process may be gone, as its row also says. */
function connection(shown: SessionSnapshot | undefined): string | null {
  // A review goes on without its session, and says itself when that has stopped.
  if (!shown || shown.connected || shown.info.pull) return null;
  // Nothing connects to one that stopped or waits in the queue, which the status bar says as its row does.
  if (shown.info.stoppedAt !== undefined || shown.info.state === "queued") return null;
  return shown.unreachable ? "Can't reach the session" : "Connecting…";
}

/** The usage warning from Settings, which main pushes again whenever it changes. */
function useUsageWarning(onError: (message: string) => void): number | null {
  const [warnAt, setWarnAt] = useState<number | null>(null);
  useEffect(
    () => bridge().onUsageWarning(setWarnAt, (err) => onError(`Couldn't read the usage warning: ${err.message}`)),
    [onError],
  );
  return warnAt;
}

/** Settings › Sessions' Suggest a handoff at, for the plan strip's meter in a plan session; null outside one. */
function useHandoffAt(inPlan: boolean, onError: (message: string) => void): number | null {
  const [at, setAt] = useState<number | null>(null);
  useEffect(
    () => bridge().onHandoffAt(setAt, (err) => onError(`Couldn't read when to suggest a handoff: ${err.message}`)),
    [onError],
  );
  return inPlan ? at : null;
}

/** The working spinner from Settings, as an attribute on the page's root that spark.css reads. */
function useWorkingSpinner(onError: (message: string) => void): void {
  useEffect(
    () =>
      bridge().onWorkingSpinner(
        (spinner) => {
          document.documentElement.dataset.workingSpinner = spinner;
        },
        (err) => onError(`Couldn't read the working spinner: ${err.message}`),
      ),
    [onError],
  );
}

/** The limits coordinators' sessions are held to, for `views` and the rows; main pushes each change. */
function useLimits(views: SessionViews, onError: (message: string) => void): void {
  useEffect(
    () =>
      bridge().limits(
        (limits) => views.setLimits(limits),
        (err) => onError(`Couldn't read the limits of coordinators' sessions: ${err.message}`),
      ),
    [views, onError],
  );
}

/** Settings › Vim's settings, which main pushes again whenever one changes; the defaults until main answers. */
function useVimKeys(onError: (message: string) => void): VimKeys {
  const [vim, setVim] = useState<VimKeys>(() => ({ ...vimOf(DEFAULT_SETTINGS), keys: DEFAULT_KEY_MAP }));
  useEffect(
    () => bridge().onVimKeys(setVim, (err) => onError(`Couldn't read the Vim settings: ${err.message}`)),
    [onError],
  );
  return vim;
}

/** The Azure DevOps pull request inbox, which main pushes again after each sync. */
function useInbox(onError: (message: string) => void): { inbox: Inbox; syncNow: () => void } {
  const [inbox, setInbox] = useState<Inbox>({ state: "syncing" });
  useEffect(
    () => bridge().pulls.onChange(setInbox, (err) => onError(`Couldn't read the pull requests: ${err.message}`)),
    [onError],
  );
  const syncNow = useCallback(
    () =>
      void bridge()
        .pulls.syncNow()
        .catch((err: unknown) => onError(`Couldn't sync your pull requests: ${errorText(err)}`)),
    [onError],
  );
  useSyncOnline(inbox, syncNow);
  return { inbox, syncNow };
}

/** Your open work items in Azure DevOps, which main pushes again after each read. */
function useWork(onError: (message: string) => void): Work {
  const [work, setWork] = useState<Work>({ state: "syncing" });
  useEffect(
    () => bridge().work.onChange(setWork, (err) => onError(`Couldn't read your work items: ${err.message}`)),
    [onError],
  );
  return work;
}

/** The discussions on work items that concern you (plan DO8), which main pushes again after each read. */
function useDiscussions(onError: (message: string) => void): Discussions {
  const [discussions, setDiscussions] = useState<Discussions>({ state: "syncing" });
  useEffect(
    () =>
      bridge().discussions.onChange(setDiscussions, (err) => onError(`Couldn't read your discussions: ${err.message}`)),
    [onError],
  );
  return discussions;
}

/** The failed builds on your branches (plan DO17), which main pushes again after each read and as Claude explains them. */
function useBuilds(onError: (message: string) => void): Builds {
  const [builds, setBuilds] = useState<Builds>({ state: "syncing" });
  useEffect(
    () => bridge().builds.onChange(setBuilds, (err) => onError(`Couldn't read your failed builds: ${err.message}`)),
    [onError],
  );
  return builds;
}

/** New reviewer comments on your own pull requests (plan M6, YP8), which main pushes again after each sync. */
function useNewComments(onError: (message: string) => void): NewComment[] {
  const [comments, setComments] = useState<NewComment[]>([]);
  useEffect(
    () => bridge().pulls.onComments(setComments, (err) => onError(`Couldn't read the new comments: ${err.message}`)),
    [onError],
  );
  return comments;
}

type Queue = { waiting: readonly Entry[]; sending: readonly Waiting[]; order: QueueOrder };

/** Needs you's list as main keeps it: all it shows, and the cards whose answer is in the outbox. */
function useQueue(): Queue {
  const [queue, setQueue] = useState<Queue>({ waiting: [], sending: [], order: DEFAULT_SETTINGS.queueOrder });
  useEffect(
    () =>
      bridge().needsYou.onQueue((waiting, sending, order = DEFAULT_SETTINGS.queueOrder) =>
        setQueue({ waiting, sending, order }),
      ),
    [],
  );
  return queue;
}

/** The asks that left Needs you, newest first, as main keeps them (issue 518). */
function useEarlier(): readonly PastAsk[] {
  const [asks, setAsks] = useState<readonly PastAsk[]>([]);
  useEffect(() => bridge().needsYou.onEarlier(setAsks), []);
  return asks;
}

/** Folders from the Claude Code history, read when home shows. */
function useRecentFolders(onError: (message: string) => void): RecentFolder[] {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  useEffect(() => {
    bridge()
      .recentFolders()
      .then(setRecent, (err: unknown) => onError(`Couldn't read recent folders: ${errorText(err)}`));
  }, [onError]);
  return recent;
}

/** The model a session starts on without a pick, in words (`Opus 5.5 · high`); null until known or when unknown. */
function useDefaultModel(onError: (message: string) => void): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    bridge()
      .claudeDefaultModel()
      .then(setLabel, (err: unknown) => onError(`Couldn't read your default model: ${errorText(err)}`));
  }, [onError]);
  return label;
}

/** Home's setup checks, read when home shows and updated live if sign-in or alert settings change. */
function useSetupChecks(home: boolean, onError: (message: string) => void): ReactNode {
  const [checks, setChecks] = useState<SetupCheck[]>([]);
  useEffect(() => {
    if (!home) return;
    return bridge().onSetupChecks(setChecks, (err) => onError(`Couldn't check the setup: ${errorText(err)}`));
  }, [home, onError]);
  return home ? <SetupChecks checks={checks} onOpenSettings={(find) => void bridge().openSettings(find)} /> : null;
}

/**
 * Starts a session where home says, in the mode and on the model picked there: the folder's coordinator with `coordinate`,
 * or one in a new worktree, whose branch is named after `text`.
 */
const startAt = ({ cwd, mode, model }: StartIn, item?: SessionItem, where: Where = "folder", text = "") =>
  bridge().start(
    cwd,
    mode ?? undefined,
    model ?? undefined,
    item,
    where === "coordinate",
    where === "worktree" ? text : undefined,
  );

/** What home had when a plan was picked: its folder, picks, message and work item. */
type PlanFrom = { at: StartIn; first: FirstMessage; item: SessionItem | undefined };
/** For the New plan sheet, home's message apart: it is the plan's goal, and `first` what came with it. */
type NewPlanFrom = PlanFrom & { goal: string };

/** Runs a plan's next phase with home's message, if any, after the line naming the phase; home is then blank again. */
async function runFromHome(
  draft: HomeProps["draft"],
  { at, first, item }: PlanFrom,
  file: string | null,
  onStarted: (id: string, message: string, images?: ImageInput[]) => void,
): Promise<void> {
  const { text, images } = first;
  const run = await bridge().plan.run(at.cwd, at.mode ?? undefined, at.model ?? undefined, item, file);
  if (!run) return;
  onStarted(run.id, text ? `${run.message}\n\n${text}` : run.message, images);
  draft.clear();
}

/** The New plan sheet; nothing while none is open. In the window, not in home, so a jump to a session keeps its text. */
function NewPlan(props: {
  from: NewPlanFrom | null;
  draft: HomeProps["draft"];
  notice: (text: string) => void;
  onStarted: (id: string, message: string, images?: ImageInput[]) => void;
  onClose: () => void;
}) {
  const { from, ...rest } = props;
  return from && <OpenNewPlan from={from} {...rest} />;
}

function OpenNewPlan(props: Parameters<typeof NewPlan>[0] & { from: NewPlanFrom }) {
  const { from, draft, notice, onStarted, onClose } = props;
  const { cwd, mode, model } = from.at;
  return (
    <PlanSheet
      cwd={cwd}
      from={null}
      picks={{ mode, model }}
      goal={from.goal}
      beside={from.first.text}
      notice={notice}
      start={(file, next) => runFromHome(draft, { ...from, at: { cwd, ...next } }, file, onStarted)}
      onClose={() => {
        onClose();
        draft.focus();
      }}
    />
  );
}

/** The New plan sheet on the folder `cwd`. */
function PlanSheet(
  props: Pick<ComponentProps<typeof NewPlanSheet>, "from" | "picks" | "goal" | "start" | "onClose"> & {
    cwd: string;
    /** What Claude gets to read after the goal; the plan doesn't keep it. */
    beside: string;
    notice: (text: string) => void;
  },
) {
  const { cwd, beside, notice, ...sheet } = props;
  const defaultModel = useDefaultModel(notice);
  return (
    <Suspense fallback={null}>
      <NewPlanSheet
        {...sheet}
        mac={mac}
        folder={folderName(cwd)}
        defaultModel={defaultModel}
        ending={() => bridge().plan.ending(cwd)}
        draftFrom={(goal) => bridge().plan.draft(cwd, [goal, beside].filter(Boolean).join("\n\n"))}
        change={(plan, asked) => bridge().plan.change(cwd, plan, asked)}
        cancelDraft={() =>
          void bridge()
            .plan.cancelDraft()
            .catch((err: unknown) => notice(`Couldn't stop Claude: ${errorText(err)}`))
        }
        save={(plan, file) => bridge().plan.save(cwd, plan, file)}
        onSaved={notice}
      />
    </Suspense>
  );
}

/** Home, shown whenever no session is and on ⌘N: what each of its buttons starts. */
function HomeView(
  props: Pick<HomeProps, "draft" | "lastFolder" | "now" | "covered" | "onContinue" | "onResume" | "onNewPlan"> & {
    newPlan: NewPlanFrom | null;
    views: SessionViews;
    onStarted: (id: string, message: string, images?: ImageInput[]) => void;
    /** A cloud session was opened on claude.ai: its row is the one to show. */
    onCloud: (id: string) => void;
    onReview: (id: string) => void;
    onError: (m: string) => void;
  },
) {
  const { views, onStarted, onCloud, onReview, onError, covered, newPlan, ...home } = props;
  const recent = useRecentFolders(onError);
  const defaultModel = useDefaultModel(onError);
  const busy = useSyncExternalStore(views.subscribe, views.getSnapshot)
    .filter((s) => s.ring === "working" || s.ring === "waiting")
    .map((s) => ({ id: s.info.id, name: nameOf(s.info) }));
  return (
    <Home
      {...home}
      covered={covered || newPlan !== null}
      defaultModel={defaultModel}
      mac={mac}
      recent={recent}
      pickFolder={bridge().pickFolder}
      readFolder={bridge().folderAt}
      busy={busy}
      onStart={async (at, { text, images }, where) => {
        const id = await startAt(at, home.draft.from?.item ?? undefined, where, text);
        const info = views.getSnapshot().find((s) => s.info.id === id)?.info;
        // One that works in several folders can't tell which you picked here. A worktree isn't one it knows.
        const its = where === "coordinate" && info?.folders ? (await bridge().folderAt(at.cwd)).coordinator : undefined;
        onStarted(id, its === undefined ? text : pickedFor(its, text), images);
        home.draft.clear();
      }}
      onOpenCloud={async (cwd, task) => {
        const id = await bridge().cloud.start(cwd, task);
        home.draft.clear();
        onCloud(id);
      }}
      openPlans={bridge().plan.open}
      onRunPlan={(at, first, file) =>
        runFromHome(home.draft, { at, first, item: home.draft.from?.item ?? undefined }, file, onStarted)
      }
      onReview={async (at) => onReview(await startAt(at))}
    />
  );
}

const sessionItemOf = (item: WorkItemRow | null) =>
  item && { organization: item.organization, id: item.id, project: item.project, title: item.title };

/**
 * Reads what home starts a session from: a work item, or a failed build. Going elsewhere, or to another one, before it is
 * read leaves the user there. `notice` says it is being read, and `failed` that it couldn't be.
 */
function useStartFrom(
  shown: string,
  [said, onNotice]: readonly [string | null, (message: string | null) => void],
  open: (d: ItemDraft) => void,
) {
  const latest = useRef({ shown, open, said, asked: 0 });
  latest.current = { shown, open, said, asked: latest.current.asked };
  return useCallback(
    (
      notice: string,
      failed: string,
      read: (drafts: typeof import("./devops/start/item-draft.js")) => Promise<ItemDraft>,
    ) => {
      latest.current.asked += 1;
      const { asked, shown: from } = latest.current;
      const stays = () => latest.current.asked === asked && latest.current.shown === from;
      onNotice(notice);
      import("./devops/start/item-draft.js").then(read).then(
        (draft) => {
          if (latest.current.said === notice) onNotice(null);
          if (stays()) latest.current.open(draft);
        },
        (err: unknown) => onNotice(`${failed}: ${errorText(err)}`),
      );
    },
    [onNotice],
  );
}

/** Sidebar entries that show a view of the window's own instead of a session; a cloud session has no session here. */
const ownView = (id: string | null) =>
  id === NEEDS_YOU || id === HISTORY || id === PULLS || id === DEVOPS || isCloud(id);

/** The cloud sessions main keeps, newest first (decision 1546), and how the window removes one's row. */
function useCloudSessions(onError: (message: string) => void) {
  const [cloud, setCloud] = useState<readonly CloudRow[]>([]);
  useEffect(
    () => bridge().cloud.on(setCloud, (err) => onError(`Couldn't read the cloud sessions: ${errorText(err)}`)),
    [onError],
  );
  const remove = useCallback(
    (id: string) =>
      void bridge()
        .cloud.remove(id)
        .catch((err: unknown) => onError(`Couldn't remove the row: ${errorText(err)}`)),
    [onError],
  );
  return { cloud, remove };
}

/** A cloud session has only its row to remove; every other row's actions are its session's. */
const withCloudRows = (actions: RowActions, remove: (id: string) => void): RowActions => ({
  ...actions,
  archive: (id) => (isCloud(id) ? remove(id) : actions.archive(id)),
});

/** Opens claude.ai for a cloud session: where its question is answered, and its task is sent. */
const openCloudWith = (onError: (message: string) => void) => (id: string) =>
  void bridge()
    .cloud.show(id)
    .catch((err: unknown) => onError(`Couldn't open claude.ai: ${errorText(err)}`));

const cloudWork = (id: string) => bridge().cloud.work(id);
const cloudDiff = (id: string) => bridge().cloud.diff(id);
const cloudLines = (id: string, blob: string) => bridge().cloud.lines(id, blob);
const cloudImage = (id: string, blob: string) => bridge().cloud.image(id, blob);

/** The cloud session picked in the sidebar, in the stage's place; nothing while another row or view shows. */
function ShownCloud(props: {
  cloud: readonly CloudRow[];
  selected: string | null;
  now: number;
  onRemove: (id: string) => void;
  onError: (message: string) => void;
}) {
  const session = props.cloud.find((c) => c.id === props.selected);
  // The session whose Review shows; another row, or this one again later, starts on its own view.
  const [reviewed, setReviewed] = useState<string | null>(null);
  const id = session?.id ?? null;
  // Review needs a pushed branch and the branch it started from to compare with.
  const reviewable = !!session?.pushed && session.from !== null;
  useEffect(() => {
    if (id === null || !reviewable) return setReviewed(null);
    // ⇧⌘R, as on a session: the window's own handler leaves it alone where no session shows.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "r") return;
      e.preventDefault();
      setReviewed((was) => (was === id ? null : id));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, reviewable]);
  if (!session) return null;
  if (reviewed === session.id)
    return (
      <div className="kd-window-review">
        <Suspense fallback={null}>
          <ReadImage value={(blob) => cloudImage(session.id, blob)}>
            <CloudReview session={session} diff={cloudDiff} lines={cloudLines} onBack={() => setReviewed(null)} />
          </ReadImage>
        </Suspense>
      </div>
    );
  return (
    <Suspense fallback={null}>
      <CloudView
        session={session}
        now={props.now}
        onReview={reviewable ? () => setReviewed(session.id) : null}
        onOpen={() => openCloudWith(props.onError)(session.id)}
        onRemove={() => props.onRemove(session.id)}
        readWork={cloudWork}
        onOpenPull={() =>
          void bridge()
            .cloud.pull(session.id)
            .catch((err: unknown) => props.onError(`Couldn't open the pull request: ${errorText(err)}`))
        }
        onCheck={() =>
          void bridge()
            .cloud.check()
            .catch((err: unknown) => props.onError(errorText(err)))
        }
      />
    </Suspense>
  );
}

/** What the sidebar shows as selected: what the user picked while it is there, else the first row's session. */
function useSelected(
  sessions: readonly SessionSnapshot[],
  rows: readonly SessionEntry[],
  cloud: readonly CloudRow[],
  onError: (message: string) => void,
): [string | null, (id: string) => void] {
  const [picked, setPicked] = useState<string | null>(null);
  // A cloud session's row can be removed while it shows.
  const there = isCloud(picked)
    ? cloud.some((c) => c.id === picked)
    : ownView(picked) || sessions.some((s) => s.info.id === picked);
  const selected = picked === HOME ? null : there ? picked : (rows[0]?.id ?? null);
  useLaunchView({
    sessions: sessions.map((s) => s.info),
    unpicked: picked === null,
    pick: setPicked,
    shownCwd: sessions.find((s) => s.info.id === selected)?.info.cwd ?? null,
    readOpenAt: bridge().openAt,
    onError,
  });
  return [selected, setPicked];
}

/**
 * The session shown last, while it is still in the window: its folder is History's "This project", and while it runs, a
 * past surface can be opened in it.
 */
function useLastSession(selected: string | null, views: SessionViews, show: (id: string) => void) {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (selected !== null && !ownView(selected)) setLast(selected);
  }, [selected]);
  const info = views.getSnapshot().find((s) => s.info.id === last)?.info;
  // A review session holds a teammate's code: no project of yours, and nothing past opens in it.
  if (!info || info.pull) return { folder: null, project: null, running: undefined };
  const open = async (message: string) => {
    views.sendChat(info.id, message);
    show(info.id);
  };
  // A coordinator has no tool to show a past surface with.
  const opens = info.state === "running" && !info.coordinator;
  // A session has the worktree MoonVane made for it to itself; its project is where you or its coordinator started it.
  const by = views.getSnapshot().find((s) => s.info.id === info.startedBy)?.info;
  const its = by ? startedInOf(info, by) : null;
  return {
    folder: its ?? info.worktreeOf?.folder ?? info.cwd,
    // History knows a folder's repository only from a session that ran there, as this one did.
    project: its ?? info.cwd,
    running: opens ? { name: nameOf(info), open } : undefined,
  };
}

/**
 * Tells main which session you look at: the one shown, while the window has the focus (plan AW3). `away`: a page
 * stands in place of its conversation.
 */
function useLooked(
  sessions: readonly SessionSnapshot[],
  selected: string | null,
  away: boolean,
  onError: (message: string) => void,
) {
  // Needs you, History and the other views of the window's own are no session.
  const shown = !away && sessions.some((s) => s.info.id === selected) ? selected : null;
  useEffect(() => {
    const tell = () => {
      bridge()
        .look(document.hasFocus() ? shown : null)
        .catch((err: unknown) => onError(`Couldn't note which session you look at: ${errorText(err)}`));
    };
    tell();
    window.addEventListener("focus", tell);
    window.addEventListener("blur", tell);
    return () => {
      window.removeEventListener("focus", tell);
      window.removeEventListener("blur", tell);
    };
  }, [shown, onError]);
}

/** Opening a review session sees the push that waits there: it is shown while the window has the focus. */
function useSeenPush(shown: SessionInfo | undefined, onError: (message: string) => void) {
  const waits = shown?.push ? shown.id : null;
  useEffect(() => {
    if (waits === null) return;
    const see = () => {
      if (!document.hasFocus()) return;
      bridge()
        .seePush(waits)
        .catch((err: unknown) => onError(`Couldn't mark the push as seen: ${errorText(err)}`));
    };
    see();
    window.addEventListener("focus", see);
    return () => window.removeEventListener("focus", see);
  }, [waits, onError]);
}

/** Archives each review whose pull request ended with nothing of yours left unsent, once; the others ask in their view. */
function useEndedReviews(sessions: readonly SessionSnapshot[], notice: (text: string) => void) {
  const gone = useRef(new Set<string>());
  useEffect(() => {
    const check = () => {
      for (const info of spent(sessions)) {
        if (!info.ended || gone.current.has(info.id)) continue;
        gone.current.add(info.id);
        archiveEnded(info, info.ended, notice);
      }
    };
    check();
    // The last draft can go without a change to the sessions: discarded, or sent as the pull request ended.
    return onDrafts(check);
  }, [sessions, notice]);
}

/** The sessions shown, most recent first, so the palette can offer the one shown before this one first. */
function useVisited(selected: string | null): readonly string[] {
  const [visited, setVisited] = useState<readonly string[]>([]);
  useEffect(() => {
    if (selected !== null && !ownView(selected)) setVisited((v) => [selected, ...v.filter((id) => id !== selected)]);
  }, [selected]);
  return visited;
}

/** The plan each session runs a phase of, for the sidebar's one row per plan, kept up to date as plan files change. */
function usePlans(ids: readonly string[]): ReadonlyMap<string, PlanView> {
  const [plans, setPlans] = useState<ReadonlyMap<string, PlanView>>(new Map());
  // Sorted, so the sidebar reordering its rows doesn't ask main again.
  const key = [...ids].sort().join(" ");
  useEffect(() => {
    const watched = key === "" ? [] : key.split(" ");
    const stops = watched.map((id) =>
      bridge().plan.watch(id, (view) =>
        setPlans((now) => {
          const next = new Map(now);
          if (view) next.set(id, view);
          else next.delete(id);
          return next;
        }),
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [key]);
  return plans;
}

/** The sidebar's rows: a session each, and one per plan for its phases' sessions. */
function useRows(
  sessions: readonly SessionSnapshot[],
  now: number,
  reviews: ReadonlyMap<string, Reviewing>,
  comments: readonly NewComment[],
  limits: Limits | null,
): SessionEntry[] {
  const plans = usePlans(sessions.map((s) => s.info.id));
  const found = new Map(sessions.flatMap((s) => (s.info.wouldConflict ? [[s.info.id, s.info.wouldConflict]] : [])));
  const rows = planRows(
    sessions.map((s) => {
      const row = {
        id: s.info.id,
        name: nameOf(s.info),
        ring: s.ring,
        status: s.status,
        age: ageOf(Math.max(0, now - s.since)),
        path: placeOf(s.info),
        ...(s.info.worktreeOf !== undefined && { folder: shortPath(s.info.cwd) }),
        activeAt: s.info.activeAt ?? 0,
        asks: s.info.asked !== undefined && s.info.state === "running",
        done: s.info.done === true,
        stopped: s.info.state !== "running",
        starting: s.starting,
        readOnly: s.info.readOnly === true,
        coordinator: s.info.coordinator !== undefined,
        queued: s.info.state === "queued",
        ...(s.info.item && { item: s.info.item }),
        ...(s.info.sinceLooked && { since: s.info.sinceLooked }),
        // A card, a screen or a turn in a done session shows instead of Done, and so instead of how it was checked.
        ...(s.info.checked && s.status === "Done" && { checked: s.info.checked }),
        // Once its pull request ended, the status line says it in words.
        ...(s.info.workLeft !== undefined && !s.info.ended && { workLeft: s.info.workLeft }),
      };
      if (s.info.pull) return reviewRow(row, s.info.pull, reviews.get(s.info.id));
      return s.info.own ? ownRow(row, s.info.own, comments) : row;
    }),
    plans,
  );
  return withClashes(coordinatorRows(rows, sessions, limits), found);
}

/**
 * The sidebar's rows from main's workspaces (decision 0026), as it sends them after each change. Until the first
 * comes, each session has a row of its own, so the sidebar never shows none while there are sessions.
 */
function useWorkspaceRows(entries: readonly SessionEntry[], onError: (message: string) => void) {
  const [workspaces, setWorkspaces] = useState<readonly Workspace[] | null>(null);
  // A divider being dragged (WS3): drawn where the pointer is, and told to main once let go, so main saves it once.
  const [drag, setDrag] = useState<{ split: string; ratio: number } | null>(null);
  useEffect(
    () => bridge().workspaces.on(setWorkspaces, (err) => onError(`Couldn't read the workspaces: ${errorText(err)}`)),
    [onError],
  );
  const resizeTo = useCallback(
    (split: string, ratio: number, done: boolean) => {
      if (!done) return setDrag({ split, ratio });
      bridge()
        .workspaces.resize(split, ratio)
        .then(
          () => setDrag(null),
          (err: unknown) => {
            setDrag(null);
            onError(`Couldn't move the divider: ${errorText(err)}`);
          },
        );
    },
    [onError],
  );
  if (!workspaces) return { rows: oneRowEach(entries), resizeTo };
  // A split that went while it was dragged is drawn as main has it; letting go then says main has no such split.
  const held = drag && workspaces.some((w) => dividers(w.root).some((d) => d.split.id === drag.split));
  const shaped = drag && held ? resize(workspaces, drag.split, drag.ratio) : workspaces;
  return { rows: workspaceRows(shaped, entries), resizeTo };
}

/** A session's name in the sidebar, for a card or a palette row; "Session 3" once it has left the window. */
function nameIn(sessions: readonly SessionSnapshot[], id: string): string {
  const s = sessions.find((x) => x.info.id === id);
  return s ? nameOf(s.info) : `Session ${id}`;
}

/** The dialogs over the window: the `?` sheet and the ⌘K palette, one at a time. */
type Overlay = "shortcuts" | "palette" | null;

function Overlays(props: {
  open: Overlay;
  /** The key map, for the leader, hint and command line keys as bound. */
  keys: KeyMap;
  scope: ShortcutScope;
  onClose: () => void;
  palette: Omit<PaletteContext, "records">;
  /** The last shown session's folder: the palette lists its repository's decisions first. */
  folder: string | null;
  onError: (message: string) => void;
}) {
  const { open, scope, onClose, palette, onError } = props;
  // Read on each open, so a key rebound in the session view shows.
  if (open === "shortcuts")
    return (
      <Suspense fallback={null}>
        <ShortcutsSheet
          mac={mac}
          session={sessionShortcuts()}
          keys={props.keys}
          scope={scope}
          onKeyboardSettings={() => {
            onClose();
            palette.settings("Keyboard");
          }}
          onClose={onClose}
        />
      </Suspense>
    );
  if (open === "palette")
    return (
      <Suspense fallback={null}>
        <PaletteOverlay palette={palette} folder={props.folder} onClose={onClose} onError={onError} />
      </Suspense>
    );
  return null;
}

/**
 * A handoff for the handoff sheet: one main is writing from a session (HO1c), with the session's id, or one a session
 * started from, opened from its banner to read (HO1d), with the file as its id.
 */
type HandingOff = { id: string; pending: Promise<WrittenHandoff>; readOnly: boolean; again: () => void };

/** The Plan pane for a session that runs a plan's phase, while the user hasn't hidden it; nothing otherwise. */
function PlanSide(props: {
  plan: PlanView | null;
  open: boolean;
  /** The session's context, from its usage; unknown until it has read it. */
  context: { tokens: number } | null | undefined;
  maximized: boolean;
  onMaximize: () => void;
  onHide: () => void;
  onOpenHandoff: (file: string) => void;
  split: boolean;
  starting: boolean;
}) {
  const { plan, open, context, ...rest } = props;
  return plan && open ? <PlanPane plan={plan} tokens={context?.tokens ?? null} {...rest} /> : null;
}

/**
 * The strip over the stage: a coordinator's says where it works. A review session (`bare`) has no plan and no Hand off,
 * so none; in a workspace laid out in panes its bar stays, empty, so a click in it doesn't move the panes from under
 * the pointer.
 */
function StageStrip({
  shown,
  sessions,
  bare,
  split,
  tab,
  onTab,
  ...strip
}: {
  shown: SessionSnapshot | undefined;
  sessions: readonly SessionSnapshot[];
  bare: boolean;
  split: boolean;
  /** A coordinator's. */
  tab: CoordinatorTab;
  onTab: (tab: CoordinatorTab) => void;
} & ComponentProps<typeof PlanStrip>) {
  if (shown?.info.coordinator) {
    const { id } = shown.info;
    const its = sessions.filter(({ info }) => info.startedBy === id && info.state !== "queued");
    const folders = foldersOf(shown.info).map((folder) => ({
      folder,
      worktrees: its.filter(({ info }) => startedInOf(info, shown.info) === folder).length,
    }));
    return (
      <Suspense fallback={<div className="kd-plan-strip" />}>
        <WorksIn key={id} {...{ id, folders, tab, onTab }} starting={strip.starting} />
      </Suspense>
    );
  }
  if (!bare) return <PlanStrip {...strip} />;
  return split ? <div className="kd-plan-strip" /> : null;
}

/** The page of a coordinator's that its strip has in front; nothing while that is its conversation. */
function CoordinatorPage(props: {
  coordinator: SessionSnapshot | undefined;
  sessions: readonly SessionSnapshot[];
  pages: ReturnType<typeof useCoordinatorTab>;
  drafts: RuleDrafts;
  limits: Limits | null;
  now: number;
  onOpen: (session: string) => void;
}) {
  const { coordinator, sessions, pages, drafts, limits, now, onOpen } = props;
  if (!coordinator || !pages.onPage) return null;
  const { id } = coordinator.info;
  // A folder that is added brings rules and notes of its own, which the page then asks for.
  const key = [id, ...foldersOf(coordinator.info)].join("\n");
  if (pages.tab === "Landing")
    return (
      <Suspense fallback={null}>
        <LandingPage
          key={key}
          coordinator={coordinator.info}
          sessions={sessions}
          source={bridge().landing}
          onOpen={onOpen}
        />
      </Suspense>
    );
  if (pages.tab === "Notes")
    return (
      <Suspense fallback={null}>
        <NotesPage key={key} {...{ id, now }} source={bridge().notes} drafts={pages.notes} onDraft={pages.draftNote} />
      </Suspense>
    );
  return (
    <Suspense fallback={null}>
      <RulesPage
        key={key}
        coordinator={coordinator}
        source={bridge().rules}
        drafts={drafts}
        at={pages.draft}
        limits={limits}
        now={now}
      />
    </Suspense>
  );
}

/** The plan session `id` runs a phase of, kept up to date as its plan file changes; null when it runs none. */
function usePlan(id: string | undefined): PlanView | null {
  const [plan, setPlan] = useState<{ id: string; view: PlanView | null } | null>(null);
  useEffect(() => {
    if (id === undefined) return;
    return bridge().plan.watch(id, (view) => setPlan({ id, view }));
  }, [id]);
  // Until the new session's plan arrives, not the last one's.
  return plan !== null && plan.id === id ? plan.view : null;
}

/**
 * The handoff sheet's state: Hand off (⇧⌘H) asks main for a handoff once, while no sheet is open, and Try again asks
 * once more. Main is asked from the click, not from a render, so React's double renders never write two handoffs.
 */
function useHandOff() {
  const [open, setOpen] = useState<HandingOff | null>(null);
  const write = (id: string) =>
    setOpen({ id, pending: bridge().handoff.write(id), readOnly: false, again: () => write(id) });
  const read = (file: string, readOnly: boolean) =>
    setOpen({ id: file, pending: bridge().handoff.read(file), readOnly, again: () => read(file, readOnly) });
  return {
    open,
    start: (id: string) => open === null && write(id),
    view: (file: string) => open === null && read(file, true),
    /** Edit on an auto-started phase's banner (HO4b): the handoff main wrote, to change and start again. */
    edit: (file: string) => open === null && read(file, false),
    retry: () => open?.again(),
    close: () => setOpen(null),
  };
}

/** The handoff sheet; nothing while no handoff is open. Saving says where the file went, at the status bar. */
function HandOffSheet(props: {
  handOff: ReturnType<typeof useHandOff>;
  notice: (text: string) => void;
  onStarted: (id: string, message: string) => void;
}) {
  const { open, retry, close } = props.handOff;
  if (!open) return null;
  return <OpenHandOff key={open.id} open={open} retry={retry} close={close} {...props} />;
}

/** The open sheet, with the default model read as it opens for Next session's model chip. */
function OpenHandOff(props: {
  open: HandingOff;
  retry: () => void;
  close: () => void;
  notice: (text: string) => void;
  onStarted: (id: string, message: string) => void;
}) {
  const defaultModel = useDefaultModel(props.notice);
  return (
    <Suspense fallback={null}>
      <HandoffSheet
        mac={mac}
        pending={props.open.pending}
        readOnly={props.open.readOnly}
        retry={props.retry}
        save={(file, outline) => bridge().handoff.save(file, outline)}
        onSaved={props.notice}
        defaultModel={defaultModel}
        start={(file, mode, model) => bridge().handoff.start(file, mode ?? undefined, model ?? undefined)}
        onStarted={props.onStarted}
        onClose={props.close}
      />
    </Suspense>
  );
}

/** The Rename sheet for the session being renamed; nothing while none is. */
function Renaming(props: { session: SessionInfo | null; onClose: () => void }) {
  const { session, onClose } = props;
  if (!session) return null;
  return (
    <Suspense fallback={null}>
      <RenameSheet
        name={session.title ?? ""}
        unnamed={session.task ?? folderName(session.cwd)}
        rename={(title) => bridge().rename(session.id, title)}
        onClose={onClose}
      />
    </Suspense>
  );
}

/** What Run in says of a session; one that left the list can't be picked. */
function fromSession(session: SessionSnapshot | undefined): FromSession {
  if (!session) return { context: null, whyNot: "It was archived." };
  return {
    context: session.usage.context,
    whyNot: session.info.state === "stopped" ? "It isn't running." : null,
  };
}

/** What a phase run from a session does once main has it: shows the session it runs in and sends it the message. */
type AfterRun = {
  onJoined: (id: string, message: string) => void;
  onStarted: (id: string, message: string) => void;
};

/** Runs the next phase of plan `file` in a session or a new one in its folder; false when the user picks no file. */
async function runFromSession(
  { id, cwd }: Pick<SessionInfo, "id" | "cwd">,
  file: string | null,
  { where, mode, model }: Next & { where: RunPlace },
  { onJoined, onStarted }: AfterRun,
): Promise<boolean> {
  const { plan } = bridge();
  const ran = await (where === "this"
    ? plan.runIn(id, file)
    : plan.run(cwd, mode ?? undefined, model ?? undefined, undefined, file));
  if (ran) (where === "this" ? onJoined : onStarted)(ran.id, ran.message);
  return ran !== null;
}

/** Your own model and mode, as a session starts with when nothing else is picked. */
const OWN: Next = { mode: null, model: null };

/** Run a phase, for the session its menu was opened on, and the New plan sheet it opens; nothing while none is. */
function RunningPhase(
  props: AfterRun & {
    /** The session the menu was opened on. */
    id: string | null;
    sessions: readonly SessionSnapshot[];
    notice: (text: string) => void;
    onClose: () => void;
  },
) {
  const { id, sessions, notice, onClose, ...after } = props;
  const session = sessions.find((s) => s.info.id === id);
  // The folder is kept apart: a plan you are writing outlives its session.
  const [planning, setPlanning] = useState<{ id: string; cwd: string; where: RunPlace } | null>(null);
  if (planning)
    return (
      <PlanSheet
        cwd={planning.cwd}
        from={{ ...fromSession(sessions.find((s) => s.info.id === planning.id)), where: planning.where }}
        picks={OWN}
        goal=""
        beside=""
        notice={notice}
        start={async (file, next, where) => void (await runFromSession(planning, file, { ...next, where }, after))}
        onClose={() => setPlanning(null)}
      />
    );
  if (!session) return null;
  const { cwd } = session.info;
  return (
    <Suspense fallback={null}>
      <RunPhase
        {...fromSession(session)}
        folder={folderName(cwd)}
        read={() => bridge().plan.open(cwd)}
        run={(file, where) => runFromSession(session.info, file, { ...OWN, where }, after)}
        onNew={(where) => {
          setPlanning({ id: session.info.id, cwd, where });
          onClose();
        }}
        onClose={onClose}
      />
    </Suspense>
  );
}

/** Help › Send feedback (⇧⌘F): the feedback view over the frozen window, while it is open. */
function Feedback({ view, onSaved }: { view: string; onSaved: (said: string) => void }) {
  const [open, setOpen] = useState<{ shot: string; folder: string; repo: string } | null>(null);
  // ⇧⌘F toggles: pressed again while the view is open, it closes it rather than stacking a screenshot of itself.
  useEffect(
    () => bridge().feedback.onOpen((shot, folder, repo) => setOpen((now) => (now ? null : { shot, folder, repo }))),
    [],
  );
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <FeedbackView
        mac={mac}
        shot={open.shot}
        folder={open.folder}
        view={view}
        draw={drawMarks}
        send={bridge().feedback.send}
        repo={open.repo}
        onSent={({ folder, issue }) => {
          setOpen(null);
          onSaved(
            "error" in issue
              ? `Feedback saved in ${folder}, but not filed as an issue: ${issue.error}`
              : `Feedback saved in ${folder} and filed as issue #${issue.number}.`,
          );
        }}
        onClose={() => setOpen(null)}
      />
    </Suspense>
  );
}

/**
 * Shows `session`'s view, or none, and its workspace's other panes beside it when it holds more than the one session
 * (WS3); returns that workspace, laid out in panes, or null. vc's hotkeys act on the whole page (⇧⌘↵ is also Request
 * changes), so behind the Review tab no view shows and the session's unmounts.
 */
function useStage(
  views: SessionViews,
  rows: readonly WorkspaceEntry[],
  selected: string | null,
  reviewing: boolean,
  maximized: string | null,
) {
  const session = reviewing ? null : selected;
  const stage = stageOf(rows, session, maximized);
  const places = stage?.panes.map(({ active, x, y, w, h }) => ({ session: active.id, x, y, w, h })) ?? [];
  // Every render: `places` is new each time, and show() does nothing while they are the same. Before the window's
  // effects, so its focus lands in the view now shown, not the one quiet beside it.
  useLayoutEffect(() => views.show(session, places));
  return stage;
}

/**
 * The pane that fills its workspace (TL14), until Restore, Esc, or anything that shows another pane or moves one;
 * not kept across launches. `toggle` maximizes the pane holding a session, or restores it.
 */
function useMaximizedPane(rows: readonly WorkspaceEntry[], session: string | null, covered: boolean) {
  const [maximized, setMaximized] = useState<string | null>(null);
  const paneOf = (id: string | null) => {
    const row = rows.find((r) => r.sessions.some((s) => s.id === id));
    return row && row.panes.length > 1 ? row.panes.find((p) => p.tabs.some((t) => t.id === id))?.id : undefined;
  };
  // Settings and the inbox show no session; back from them, the pane is as it was left.
  if (maximized !== null && session !== null && paneOf(session) !== maximized) setMaximized(null);
  const restore = useCallback(() => setMaximized(null), []);
  useEscRestores(maximized !== null && session !== null && !covered, "workspace", restore);
  return { maximized, restore, toggle: (id: string) => setMaximized(maximized === null ? (paneOf(id) ?? null) : null) };
}

/** The Plan pane beside the chat: whether it is open, and whether it is maximized over the shown session (TL14). */
function usePlanSide(hasPlan: boolean, session: string | null, covered: boolean) {
  const [open, setOpen] = useState(true);
  // The session it covers, so another session's chat isn't covered with it.
  const [over, setOver] = useState<string | null>(null);
  const maximized = hasPlan && open && over !== null && over === session && !covered;
  return {
    open,
    maximized,
    maximize: () => setOver(maximized ? null : session),
    close: () => {
      setOver(null);
      setOpen(false);
    },
    /** The strip's plan: from behind a maximized stage it brings the plan back, else shows or hides it. */
    toggle: () => {
      const behind = session !== null && stageShows(session, true);
      uncoverChat();
      setOver(null);
      setOpen(behind || !open);
    },
    /** Whether Space w f means the plan: while it covers the chat, or stands beside it with no stage there. */
    isBeside: (id: string) => maximized || (hasPlan && open && !stageShows(id)),
  };
}

/** Maximize or Restore from a key or the palette, for the shown `session`. */
function maximizeIn(
  session: string,
  what: Maximize,
  pane: ReturnType<typeof useMaximizedPane>,
  plan: ReturnType<typeof usePlanSide>,
  notice: (text: string) => void,
): void {
  if (what === "pane") pane.toggle(session);
  else if (plan.isBeside(session)) plan.maximize();
  else if (stageShows(session)) dispatchSurfaceCommand({ kind: "maximize-stage" }, session);
  else notice("Nothing stands beside this chat to maximize");
}

/**
 * Where session views mount, under the frames of the shown session's workspace when it is laid out in panes (WS3). A
 * click in a quiet pane's view shows its session, as its tab does.
 */
function StageArea(p: {
  host: RefObject<HTMLDivElement | null>;
  stage: WorkspaceEntry | null;
  /** The shown session's workspace, which a dragged session can drop into even while the session shows alone. */
  row: WorkspaceEntry | undefined;
  session: string | null;
  drag: SessionDrag;
  onSelect: (id: string) => void;
  onResize: (split: string, ratio: number, done: boolean) => void;
  /** The maximized pane, if one is; Maximize or Restore for a session's pane. */
  maximized: string | null;
  onMaximize: (session: string) => void;
  /** The maximized plan covers the views, which stay mounted. */
  hidden: boolean;
  notice: (text: string) => void;
  /** What a tab's right-click menu does, as the sidebar rows' does. */
  menu: Pick<ComponentProps<typeof Panes>, "mac" | "vimKeys" | "actions" | "onPlace">;
  /** The review sessions' reviews, each drawn in its session's box: here, so a click in a quiet one shows it too. */
  children: ReactNode;
}) {
  const { stage, session } = p;
  return (
    <div
      className="kd-window-area"
      hidden={p.hidden}
      onPointerDownCapture={(e) => {
        const at = (e.target as Element).closest<HTMLElement>("[data-session]")?.dataset.session;
        if (stage && at && at !== session) p.onSelect(at);
      }}
    >
      <div ref={p.host} className="kd-window-stage" />
      {p.children}
      {stage && session && (
        <Panes
          row={stage}
          shown={session}
          onSelect={p.onSelect}
          onOwnRow={(id) =>
            bridge()
              .workspaces.move(id, "own")
              .catch((err: unknown) => p.notice(`Couldn't move the session to its own row: ${errorText(err)}`))
          }
          onResize={p.onResize}
          onMaximize={(p.row?.panes.length ?? 0) > 1 ? p.onMaximize : null}
          maximized={p.maximized !== null}
          drag={p.drag}
          {...p.menu}
        />
      )}
      {session && p.row && <Drops panes={(stage ?? p.row).panes} drag={p.drag} />}
    </div>
  );
}

/** What a pane key needs: to show a session, move one (and show it where it lands), and the status bar. */
interface PaneActs {
  select: (id: string) => void;
  moveTo: (id: string, to: Target) => void;
  maximize: (what: Maximize) => void;
  notice: (text: string | null) => void;
}

/**
 * Asks main for what a pane key wants (WS5); why a key can't act goes to the status bar, and one that can clears what
 * the last one said.
 */
function runPanes(intent: PaneIntent, p: PaneActs): void {
  if ("say" in intent) {
    p.notice(intent.say);
    return;
  }
  p.notice(null);
  if ("show" in intent) p.select(intent.show);
  else if ("move" in intent) p.moveTo(intent.move, intent.to);
  else if ("maximize" in intent) p.maximize(intent.maximize);
  else {
    bridge()
      .workspaces.even(intent.even)
      .catch((err: unknown) => p.notice(`Couldn't even out the panes: ${errorText(err)}`));
  }
}

/** What each review session's review last said of itself, by session, while its pull request is in the inbox. */
function useReviews(): [ReadonlyMap<string, Reviewing>, (id: string, r: Reviewing | null) => void] {
  const [reviews, setReviews] = useState<ReadonlyMap<string, Reviewing>>(new Map());
  const onReviewing = useCallback((id: string, r: Reviewing | null) => {
    setReviews((now) => {
      const next = new Map(now);
      if (r) next.set(id, r);
      else next.delete(id);
      return next;
    });
  }, []);
  return [reviews, onReviewing];
}

/**
 * Whether a session has no Review tab, plan or Hand off: a review of a teammate's pull request, a coordinator, or one
 * that is queued, which has no folder yet.
 */
const isBare = (info: SessionInfo | undefined) =>
  info?.pull !== undefined || info?.coordinator !== undefined || info?.state === "queued";

/** Whether the session shown is a review (RS2), and the review open there or in Pull requests with its words. */
function usePullShown(
  sessions: readonly SessionSnapshot[],
  selected: string | null,
  reviews: ReadonlyMap<string, Reviewing>,
  pullOpen: Reviewing | null,
  inbox: Inbox,
  reviewTab: boolean,
  ownPull: OwnOpen | null,
) {
  const shown = sessions.find((s) => s.info.id === selected)?.info;
  const pullShown = shown?.pull !== undefined;
  const ownShown = shown?.own && ownPull?.session === shown.id && ownPull.over ? ownPull : null;
  // A review of your own kept behind its session's chat says nothing meanwhile.
  const drawn = pullShown || ownShown !== null;
  const openReview = shown ? (drawn && reviews.get(shown.id)) || null : pullOpen;
  const words = pullsWords(openReview, inbox);
  // Until the session's review is drawn, its row's words say what it does, not the inbox's.
  const pullWords = shown && !openReview ? { ...words, status: null } : words;
  const bare = isBare(shown);
  const reviewing = reviewTab && !bare && !ownShown;
  return {
    pullShown,
    bare,
    openReview,
    pullWords,
    reviewing,
    review: shown ? reviewing : null,
    // The session's own view is behind its Review tab, or behind your pull request it works on.
    covered: reviewing || ownShown !== null,
    tab: ownShown ? ("Pull request" as const) : reviewing ? ("Review" as const) : ("Session" as const),
    pullView: shown?.own ? ownShown !== null : null,
  };
}

/**
 * The session whose own pull request opened, and how. It stands `over` the chat, or is kept behind it: a review is as
 * you left it when you come back from answering Claude in the chat.
 */
type OwnOpen = OpenAt & {
  session: string;
  over: boolean;
  /** Counts the opens, so asking for another thread draws the author view anew, on it. */
  times: number;
};

/** Your own pull request, over the chat of the session that works on it, until another session or view shows. */
function useOwnPull(selected: string | null) {
  const [ownPull, setOwnPull] = useState<OwnOpen | null>(null);
  useEffect(() => setOwnPull((open) => (open?.session === selected ? open : null)), [selected]);
  const toChat = useCallback(() => setOwnPull((open) => open && { ...open, over: false }), []);
  /** The breadcrumb's Pull request: the review if that is where you were, else the author view. */
  const back = (session: string) =>
    setOwnPull((open) => ({
      ...{ session, thread: null, over: true, times: open?.times ?? 0 },
      asReviewer: open?.session === session && open.asReviewer,
    }));
  const openOwnPull = (session: string, at: OpenAt) =>
    setOwnPull((open) => ({ session, ...at, over: true, times: (open?.times ?? 0) + 1 }));
  return { ownPull, toChat, back, openOwnPull };
}

/** The thread of the first new comment session `id`'s row says it needs you for; null for any other row. */
function commentedThread(sessions: readonly SessionSnapshot[], id: string, comments: readonly NewComment[]) {
  const s = sessions.find((one) => one.info.id === id);
  if (!s?.info.own || waitsAloud(s)) return null;
  return commentsOn(s.info.own, comments)[0]?.thread ?? null;
}

/** The session of your own pull request, started if it has none; null when Settings has Claude read no code there. */
const ownSession = ({ organization, repositoryId, id }: InboxPull) =>
  bridge().pulls.own({ organization, repositoryId, id });

/** Opening your own pull request: shows its session, and answers whether there is one. */
async function openOwn(
  pull: InboxPull,
  show: (session: string) => void,
  notice: (text: string) => void,
): Promise<boolean> {
  try {
    const session = await ownSession(pull);
    if (session !== null) show(session);
    return session !== null;
  } catch (err) {
    notice(`Couldn't start a session for !${pull.id}: ${errorText(err)}`);
    return false;
  }
}

/**
 * The next step on your own pull request, from the list (plan PL7): its session shows at once, and is told when what
 * Claude can't get by itself has been read.
 */
async function tellStep(
  pull: InboxPull,
  step: OwnStep,
  views: SessionViews,
  showChat: (session: string) => void,
  notice: (text: string) => void,
): Promise<void> {
  try {
    const id = await ownSession(pull);
    if (id === null) throw new Error(`Settings › Accounts has Claude read no code in ${pull.repository}`);
    showChat(id);
    const { stepMessage } = await import("./pulls/own-step.js");
    await views.sendWhenRunning(id, await stepMessage(pull, step, bridge().pulls));
  } catch (err) {
    notice(`Claude wasn't asked about !${pull.id}: ${errorText(err)}`);
  }
}

/** `starting`: the pull requests whose session wasn't told yet, by key; it is kept here since the list has gone by then. */
function useStartStep(views: SessionViews, showChat: (session: string) => void, notice: (text: string) => void) {
  const [starting, setStarting] = useState<readonly string[]>([]);
  const startStep = (pull: InboxPull, step: OwnStep) => {
    const key = keyOf(pull);
    setStarting((all) => [...all, key]);
    void tellStep(pull, step, views, showChat, notice).finally(() =>
      setStarting((all) => all.filter((k) => k !== key)),
    );
  };
  return { starting, startStep };
}

/** What the author view of your own pull request does: a fix goes to its session, which `showChat` then shows. */
function yoursActions(
  views: SessionViews,
  sessions: readonly SessionSnapshot[],
  showChat: (session: string) => void,
  notice: (text: string) => void,
): YoursActions {
  const { seen, read, reply, fixState, push, bringIn, askReReview, suggest } = bridge().pulls;
  return {
    ...{ seen, read, reply, fixState, push, bringIn, askReReview, suggest },
    fix: async (pull, thread, oneLine) => {
      const id = await ownSession(pull);
      if (id === null) throw new Error(`Settings › Accounts has Claude read no code in ${pull.repository}`);
      showChat(id);
      try {
        await views.sendWhenRunning(id, fixMessage(pull, thread, oneLine));
      } catch (err) {
        notice(`The comment wasn't sent to the session: ${errorText(err)}`);
        throw err;
      }
      return id;
    },
    ringOf: (id) => sessions.find((s) => s.info.id === id)?.ring ?? null,
    onOpenSession: showChat,
  };
}

/** Start review of a teammate's pull request: shows its session, and answers whether there is one. */
async function startReview(
  { organization, repositoryId, repository, id }: InboxPull,
  sessions: readonly SessionSnapshot[],
  show: (session: string) => void,
  notice: (text: string) => void,
): Promise<boolean> {
  try {
    const session = await bridge().pulls.review({ organization, repositoryId, id });
    if (session !== null) {
      show(session);
      return true;
    }
    // Claude may no longer read the code. A session from before keeps the review: two views of one pull request would
    // each keep its drafts over the other's.
    const before = sessions.find(({ info: { pull } }) => pull && samePull(pull, { organization, repositoryId, id }));
    if (!before) return false;
    show(before.info.id);
    notice(`Settings › Accounts has Claude read no code in ${repository}, so its session stays stopped.`);
    return true;
  } catch (err) {
    notice(`Couldn't start a session for the review of !${id}: ${errorText(err)}`);
    return false;
  }
}

type PullAsk = Asked & { key: string };

/** Every review session's review that was shown once, each drawn in its session's box on the stage. */
function Reviews({
  views,
  sessions,
  session,
  asked,
  ...rest
}: {
  views: SessionViews;
  sessions: readonly SessionSnapshot[];
  session: string | null;
  /** What the list last asked a review to show, and of which pull request, by key. */
  asked: PullAsk | null;
} & Pick<
  ComponentProps<typeof ReviewSession>,
  "inbox" | "now" | keyof typeof pullCalls | "onReviewing" | "onBack" | "onStart" | "onDiscard" | "wrap"
>) {
  return (
    <ReadAvatar value={{ read: bridge().pulls.avatar, inbox: rest.inbox }}>
      {sessions.map(
        ({ info, reviewIn }) =>
          info.pull &&
          reviewIn && (
            <Suspense key={info.id} fallback={null}>
              <ReviewSession
                {...rest}
                id={info.id}
                claude={views.client(info.id)}
                pull={info.pull}
                asked={asked?.key === keyOf(info.pull) ? asked : null}
                stopped={info.state === "stopped" ? (info.error ?? "") : null}
                ended={info.ended}
                el={reviewIn}
                shown={info.id === session}
              />
            </Suspense>
          ),
      )}
    </ReadAvatar>
  );
}

/** Your own pull request over the chat of the session that works on it, or its review kept behind that chat. */
function OwnPullOver({
  open,
  views,
  sessions,
  notice,
  ...rest
}: {
  open: OwnOpen | null;
  views: SessionViews;
  sessions: readonly SessionSnapshot[];
  notice: (text: string) => void;
} & Omit<
  ComponentProps<typeof OwnPull>,
  "id" | "pull" | "shown" | "asReviewer" | "thread" | "times" | "claude" | "stopped" | "ended" | "unpushed" | "onStart"
>) {
  const box = useRef<HTMLDivElement>(null);
  const over = open?.over ?? false;
  useEffect(() => {
    if (over) box.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [over]);
  const info = sessions.find((s) => s.info.id === open?.session)?.info;
  if (!open || !info?.own || !(open.over || open.asReviewer)) return null;
  const start = (pull: InboxPull) => {
    ownSession(pull).then(
      (id) =>
        id ??
        notice(`Settings › Accounts has Claude read no code in ${pull.repository}, so its session stays stopped.`),
      (err: unknown) => notice(`Couldn't start the session of !${pull.id}: ${errorText(err)}`),
    );
  };
  return (
    <div key={open.session} ref={box} className="kd-window-review" hidden={!open.over}>
      <Suspense fallback={null}>
        <ReadAvatar value={{ read: bridge().pulls.avatar, inbox: rest.inbox }}>
          <OwnPull
            {...rest}
            id={open.session}
            pull={info.own}
            shown={open.over}
            asReviewer={open.asReviewer}
            thread={open.thread}
            times={open.times}
            claude={views.client(open.session)}
            stopped={info.state === "stopped" ? (info.error ?? "") : null}
            ended={info.ended}
            unpushed={info.unpushed ?? null}
            onStart={start}
          />
        </ReadAvatar>
      </Suspense>
    </div>
  );
}

function App({ views }: { views: SessionViews }) {
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  // An error from outside any one view (home's folders, a first message), until the next ⌘N.
  const [notice, setNotice, messages] = useStatusMessages();
  const now = useNow();
  const [reviews, onReviewing] = useReviews();
  const comments = useNewComments(setNotice);
  const entries = useRows(sessions, now, reviews, comments, views.limits);
  const local = useWorkspaceRows(entries, setNotice);
  const { resizeTo } = local;
  const { cloud, remove: removeCloud } = useCloudSessions(setNotice);
  const rows = [...cloudRows(cloud, now), ...local.rows];
  const [selected, setShown] = useSelected(sessions, entries, cloud, setNotice);
  // Read when a session is picked, so picking stays one function while the sessions change.
  const known = useRef(sessions);
  known.current = sessions;
  const { ownPull, toChat, back, openOwnPull } = useOwnPull(selected);
  // A session picked anywhere (a row, ⌘1–9, Needs you, the palette) is the one its workspace shows and focuses.
  const setPicked = useCallback(
    (id: string) =>
      pick(id, {
        sessions: known.current.map((s) => s.info.id),
        show: setShown,
        activate: bridge().workspaces.activate,
        onError: setNotice,
      }),
    [setShown, setNotice],
  );
  const last = useLastSession(selected, views, setPicked);
  const visited = useVisited(selected);
  const queue = useQueue();
  const earlier = useEarlier();
  // History's Reopen, from the palette or an earlier ask in Needs you: the session that goes on with it.
  const reopen = (id: string) =>
    bridge()
      .history.reopen(id)
      .then(setPicked, (err: unknown) => setNotice(`Couldn't reopen the session: ${errorText(err)}`));
  // Continue on home and in an empty session: it shows a refusal beside the button.
  const continuePast = useCallback(async (past: string) => setPicked(await bridge().history.reopen(past)), [setPicked]);
  useEffect(() => views.onContinue(continuePast), [views, continuePast]);
  const { inbox, syncNow: syncPulls } = useInbox(setNotice);
  const work = useWork(setNotice);
  const [workAt, setWorkAt] = useState(DEVOPS_START);
  const [tabWords, setTabWords] = useState<TabWords | null>(null);
  const [workOpen, setWorkOpen] = useOpenItems(work);
  const discussions = useDiscussions(setNotice);
  const workSays = workWords(work, workOpen, tabWords);
  const [reviewTab, setReviewTab] = useState(false);
  const setReviewing = useCallback(
    (open: boolean) => {
      toChat();
      setReviewTab(open);
    },
    [toChat],
  );
  // The pull request open in Pull requests' review, for the breadcrumb and the status bar.
  const [pullOpen, setPullOpen] = useState<Reviewing | null>(null);
  const pullState = usePullShown(sessions, selected, reviews, pullOpen, inbox, reviewTab, ownPull);
  const { pullShown, bare, openReview, pullWords, reviewing, review, pullView, tab } = pullState;
  const shown = sessions.find((s) => s.info.id === selected);
  const pages = useCoordinatorTab(shown, pullState.covered, mac, (id) => answerInChat(id));
  const { covered } = pages;
  // The row Esc goes back to in Pull requests, from a review session.
  const [pullRow, setPullRow] = useState<string | null>(null);
  // The session that asked for its Review tab, and at what, until that view has switched.
  const [askReview, setAskReview] = useState<AskReview>(null);
  const askShown = useCallback(() => setAskReview(null), []);
  useEffect(
    () =>
      views.onReview((id, ask) => {
        setPicked(id);
        setReviewing(true);
        setAskReview({ id, ask });
      }),
    [views, setPicked, setReviewing],
  );
  // What a coordinator's conversation asks for, which is made anew on each render.
  const asksFor = useRef<{ reply: (session: string) => void; rules: (coordinator: string, draft: string) => void }>(
    null,
  );
  useEffect(
    () => views.onOpenSession((id, reply) => (reply ? asksFor.current?.reply(id) : setPicked(id))),
    [views, setPicked],
  );
  useEffect(() => views.onOpenRules((id, draft) => asksFor.current?.rules(id, draft)), [views]);
  const { showOf } = pages;
  useEffect(
    () =>
      views.onOpenLanding((id) => {
        setPicked(id);
        showOf(id, "Landing");
      }),
    [views, setPicked, showOf],
  );
  // The session whose Review tab was last open: it stays mounted behind Session for scope and scroll; drafts persist in storage.
  const [reviewOpened, setReviewOpened] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const warnAt = useUsageWarning(setNotice);
  const vim = useVimKeys(setNotice);
  useLimits(views, setNotice);
  useWorkingSpinner(setNotice);
  const buildsRead = useBuilds(setNotice);
  const builds = waitingBuilds(buildsRead);
  const setAside = ({ organization, id, comment }: Discussion, aside: boolean) =>
    void bridge()
      .discussions.setAside({ organization, id, comment: comment.id, aside })
      .catch((err: unknown) => setNotice(`Couldn't set #${id} aside: ${errorText(err)}`));
  const cards = cardsOf(queue.waiting);
  // The decision History opens on from the palette. Each ask counts up, so an open History starts over on it.
  const [openDecision, setOpenDecision] = useState<{ ask: number; decision: PastDecision | null }>({
    ask: 0,
    decision: null,
  });
  const decisionOpened = useCallback(() => setOpenDecision((d) => (d.decision ? { ...d, decision: null } : d)), []);
  // A pull request to open, until Pull requests opens it: Needs you's in the author view on one thread, or the
  // palette's as the inbox's ↵ opens it (no thread). "list" goes back from a review to the list.
  const [openPull, setOpenPull] = useState<{ key: string; thread: number | null } | "list" | null>(null);
  const refused = useRefused(inbox, setNotice);
  const together = useTogether({
    inbox,
    showing: openReview,
    post: refused.post(post),
    open: (ask) => {
      setOpenPull(ask);
      setPicked(PULLS);
    },
    onNotice: setNotice,
  });
  const calls = { ...pullCalls, post: together.post };
  const setup = useSetupChecks(selected === null, setNotice);
  const openSettings = (find?: string) =>
    bridge()
      .openSettings(find)
      .catch((err: unknown) => setNotice(`Couldn't open Settings: ${errorText(err)}`));
  const session = ownView(selected) ? null : selected;
  const link = shown?.info.link;
  const [openCard, setOpenCard] = useState<string | null>(null);
  const sessionName = (id: string) => nameIn(sessions, id);
  const outbox = useOutbox(
    {
      hold: (item, a) =>
        bridge().needsYou.hold(
          item.sessionId,
          "surfaceReply" in a
            ? { type: "surface-reply", id: item.card.id, reply: a.surfaceReply }
            : { type: "answer", id: item.card.id, answer: a },
        ),
      undo: (cardId) => bridge().needsYou.undo(cardId),
    },
    sessionName,
    setNotice,
  );
  const [filter, setFilter] = useState<Filter>("all");
  // A card the filter hides opens under All, rather than another card opening in its place.
  const reveal = (card: Listed["card"]) => {
    if (!fits(card, filter)) setFilter("all");
    setOpenCard(card.id);
  };
  // From another app (⌥⌘J) the card open in Needs you hasn't been seen since, so it is where the window lands.
  // A card named from outside (a notification, the menu bar) opens itself while it waits.
  const next = (fromElsewhere = false, cardId: string | null = null) => {
    // A review already shown is where its push is seen, and coming back to the window has just done so.
    const seen = queue.waiting.find((e) => "push" in e && e.push.sessionId === selected);
    if (seen && seen.card.id === cardId) return;
    const unseen = queue.waiting.filter((e) => e !== seen);
    // Nothing quiet brings you here from another app.
    const entries = listed(fromElsewhere ? counted(unseen) : unseen);
    const named = entries.find((w) => w.card.id === cardId);
    const to = fromElsewhere
      ? (named ?? landingCard(entries, filter, openCard))
      : nextCard(entries, filter, openCard, selected === NEEDS_YOU);
    if (!to) return;
    reveal(to.card);
    setPicked(NEEDS_YOU);
  };
  // ⌥⌘J from another app is ⌘J here; the listener reads the latest `land` without subscribing again.
  const land = (id: string | null) => next(true, id);
  const jump = useRef(land);
  jump.current = land;
  useEffect(() => bridge().needsYou.onJump((id) => jump.current(id)), []);
  useEffect(() => bridge().needsYou.onChime(chime), []);
  // From the palette: over what is open in DevOps, so Esc goes to the tab behind it.
  const openItem = useCallback(
    ({ organization, id, title }: OpenItem) => {
      setWorkOpen([{ organization, id, title }]);
      setPicked(DEVOPS);
    },
    [setWorkOpen, setPicked],
  );
  const homeDraft = useHomeDraft();
  const [newPlan, setNewPlan] = useState<NewPlanFrom | null>(null);
  // Every way to a new session: home, on `folder` or on the one it has.
  const openHome = (folder?: string) => {
    setNotice(null);
    // A folder picked for a message that was never written is forgotten: home opens where the user is now.
    if (selected !== null) homeDraft.forget();
    if (folder) homeDraft.setFolder(folder);
    setPicked(HOME);
    homeDraft.focus();
  };
  // A started session runs, so a failure to send its first message is the message's, not the start's: the status bar
  // says so, since home is gone by then and a second Send would start another session.
  const sendFirst = (id: string, firstMessage: string, images: ImageInput[] = []) => {
    if (!firstMessage && images.length === 0) return;
    views.sendFirst(id, firstMessage, images).catch((err: unknown) => {
      setNotice(`The first message wasn't sent: ${errorText(err)}`);
    });
  };
  const started = (id: string, firstMessage: string, images?: ImageInput[]) => {
    setPicked(id);
    sendFirst(id, firstMessage, images);
  };
  // Another tab or item in DevOps is elsewhere too.
  const place = `${selected} ${workAt.tab} ${workOpen.at(-1)?.id}`;
  const latest = useRef({ place, notice });
  latest.current = { place, notice };
  const startFrom = useStartFrom(place, [notice, setNotice], (draft) => {
    // Home is emptied once the session it is starting runs, and what it is from would go with it.
    if (homeDraft.starting) {
      setNotice(`A session is starting. Start from ${draft.name} again once it runs.`);
      return;
    }
    const inHome = () => {
      homeDraft.startFrom(draft);
      setPicked(HOME);
      homeDraft.focus();
    };
    // A fix has nothing left to fill in once its folder is known. What to do for an item is the user's to write.
    const { folder, words } = draft;
    if (draft.verb !== "Fix" || folder === null) return inHome();
    // Starting can take a while, and whoever went elsewhere meanwhile stays there.
    const stays = () => latest.current.place === place;
    const starting = `Starting a session for ${draft.name}…`;
    setNotice(starting);
    homeDraft.setStarting(true);
    const start = async () => {
      const { worktree } = await bridge().folderAt(folder);
      const where = worktree?.always ? "worktree" : "folder";
      return startAt({ cwd: folder, mode: null, model: null }, draft.item ?? undefined, where, words);
    };
    start()
      .then(
        (id) => {
          if (latest.current.notice === starting) setNotice(null);
          (stays() ? started : sendFirst)(id, messageWith(words, draft.parts));
        },
        (err: unknown) => {
          if (!stays()) return setNotice(`The session for ${draft.name} didn't start: ${errorText(err)}`);
          setNotice(null);
          inHome();
          homeDraft.setError(errorText(err));
        },
      )
      .finally(() => homeDraft.setStarting(false));
  });
  const startItem = useCallback(
    ({ organization, id }: WorkItemKey) =>
      startFrom(`Reading #${id} from Azure DevOps…`, `Couldn't read #${id} to start from it`, ({ draftFrom }) =>
        draftFrom({ organization, id }, bridge().items),
      ),
    [startFrom],
  );
  const startFix = useCallback(
    (build: ExplainedBuild, step: FailedStep, item: WorkItemRow | null) =>
      startFrom("Looking for the build's code…", "Couldn't start from the failed build", ({ draftOfFix }) =>
        draftOfFix(build, step, bridge().items, sessionItemOf(item)),
      ),
    [startFrom],
  );
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (host.current) views.attach(host.current);
  }, [views]);
  useEffect(() => {
    if (reviewing) setReviewOpened(session);
  }, [reviewing, session]);
  const pane = useMaximizedPane(rows, session, covered);
  const stage = useStage(views, rows, session, covered, pane.maximized);
  // A session dropped on a pane, a row or its own row (WS4) is then the one shown, where it landed.
  const moveTo = useCallback(
    (id: string, to: Target) => {
      pane.restore();
      return bridge()
        .workspaces.move(id, to)
        .then(
          () => setPicked(id),
          (err: unknown) => setNotice(`Couldn't move the session: ${errorText(err)}`),
        );
    },
    [setPicked, setNotice, pane.restore],
  );
  const drag = useSessionDrag(moveTo);
  const order = useRowOrder(rows, drag.session !== null);
  useSeenPush(shown?.info, setNotice);
  useLooked(sessions, selected, pages.onPage, setNotice);
  useEndedReviews(sessions, setNotice);
  const toldOfWaiting = useRef(new Set<string>());
  const losesMessages = (info: SessionInfo) =>
    warnsOfWaiting(info, views.toTakeAlong(info.id).queued, toldOfWaiting.current, setNotice);
  // With its drafts gone, an ended review is archived as any other is.
  const discardReview = (id: string) => {
    const info = infoOf(id);
    const pull = info?.pull ?? info?.own;
    if (!info || !pull) return;
    // Before the drafts go, so the button does both or neither. A teammate's review goes by itself once Claude is done.
    if (info.own && losesMessages(info)) return;
    try {
      forget(pull);
    } catch (err) {
      setNotice(`Couldn't discard the drafts: ${errorText(err)}`);
      return;
    }
    // Your own doesn't go by itself.
    if (info.own) archive(info, setNotice);
  };
  const [renaming, setRenaming] = useState<SessionInfo | null>(null);
  // A row's menu acts on the session it was opened on, shown or not; the keys act on the shown one.
  const infoOf = (id: string) => sessions.find((s) => s.info.id === id)?.info;
  const rename = (id: string) => setRenaming(infoOf(id) ?? null);
  const [phaseFor, setPhaseFor] = useState<string | null>(null);
  const joined = (id: string, message: string) => {
    views.goesOn(id);
    setPicked(id);
    views
      .sendWhenRunning(id, message)
      .catch((err: unknown) => setNotice(`The phase's message wasn't sent: ${errorText(err)}`));
  };
  const handOff = useHandOff();
  // ⌘R, ⌘D and ⌘⌫ come only while a session is shown, so `shown` is there.
  const onRename = () => shown && rename(shown.info.id);
  const onArchive = () => shown && rowActions.archive(shown.info.id);
  const onMarkDone = () => shown && markDone(shown.info, setNotice);
  // A session that is starting has nothing to hand off yet; its Hand off buttons are off or under the scrim.
  const onHandOff = () => shown && !shown.starting && !shown.info.coordinator && handOff.start(shown.info.id);
  // A banner's Open reaches the sheet as it is at that moment, not as it was when the window subscribed.
  const viewHandoff = useRef(handOff.view);
  viewHandoff.current = handOff.view;
  useEffect(() => views.onOpenHandoff((file) => viewHandoff.current(file)), [views]);
  // The Phase done card's Write the handoff opens the sheet as Hand off does, for the card's own session.
  const startHandoff = useRef(handOff.start);
  startHandoff.current = handOff.start;
  useEffect(() => views.onWriteHandoff((id) => startHandoff.current(id)), [views]);
  const reopenSurface = useRef<(cwd: string, message: string) => Promise<void>>(async () => undefined);
  reopenSurface.current = async (cwd, message) => started(await bridge().start(cwd), message);
  useEffect(() => views.onReopenSurface((cwd, message) => reopenSurface.current(cwd, message)), [views]);
  // What follows a phase's end (HO4b), with the window as it is when main decides it.
  const phaseNext = useRef<(next: PhaseNext) => void>(() => undefined);
  phaseNext.current = (next) => afterPhase(next, { views, handOff, started, notice: setNotice });
  useEffect(() => bridge().plan.onPhaseNext((next) => phaseNext.current(next)), []);
  const ownStop = useRef<(id: string, edit: boolean) => void>(() => undefined);
  ownStop.current = (id, edit) => stopOwn(id, edit, sessions, handOff, setNotice);
  useEffect(() => views.onStopOwn((id, edit) => ownStop.current(id, edit)), [views]);
  const plan = usePlan(shown?.info.id);
  const handoffAt = useHandoffAt(plan !== null, setNotice);
  const planSide = usePlanSide(plan !== null, session, covered);
  const maximize = (what: Maximize) => {
    if (session !== null) maximizeIn(session, what, pane, planSide, setNotice);
  };
  // The session menu's changes; one the session can't take goes to the status bar, and vc's own refusals to its toast.
  const configure = (id: string, msg: SettingMsg) => {
    try {
      views.configure(id, msg);
    } catch (err) {
      setNotice(`Couldn't change the session: ${errorText(err)}`);
    }
  };
  // Reset to my settings: the mode Claude Code would start this folder in, and its own model and effort, in turn.
  const reset = async (id: string, cwd: string, readOnly: boolean) => {
    try {
      const { msgs, kept } = resetTo(await bridge().claudeDefaultMode(cwd), readOnly);
      await views.configureInTurn(id, msgs);
      setNotice(
        kept ? `Reset, but your default mode, ${kept}, isn't one MoonVane sets; the mode stays as it was.` : null,
      );
    } catch (err) {
      setNotice(`Couldn't reset the session: ${errorText(err)}`);
    }
  };
  const onPanes = (intent: PaneIntent) => runPanes(intent, { select: setPicked, moveTo, maximize, notice: setNotice });
  const sessionActions: RowActions = {
    newIn: (id) => {
      const info = infoOf(id);
      if (info) openHome(info.cwd);
    },
    rename,
    diffSince: (id) => {
      setPicked(id);
      setReviewing(true);
      setAskReview({ id, ask: "looked" });
    },
    reviewFile: (id, path) => {
      setPicked(id);
      setReviewing(true);
      setAskReview({ id, ask: { path, branch: true } });
    },
    markDone: (id) => {
      const info = infoOf(id);
      if (info) markDone(info, setNotice);
    },
    handOff: (id) => handOff.start(id),
    runPlan: setPhaseFor,
    backToCli: (id) => {
      const info = infoOf(id);
      if (info?.state === "running") void backToCli(info, views.toTakeAlong(id), setNotice);
    },
    archive: (id) => {
      const info = infoOf(id);
      if (info && !losesMessages(info)) archive(info, setNotice);
    },
    pin: (id, on) => {
      order.onPin(true);
      void bridge()
        .workspaces.pin(id, on)
        .catch((err: unknown) => {
          order.onPin(false);
          setNotice(`Couldn't ${on ? "pin" : "unpin"} the workspace: ${errorText(err)}`);
        });
    },
  };
  const rowActions = withCloudRows(sessionActions, removeCloud);
  const showChat = (id: string) => {
    setReviewing(false);
    pages.show("Conversation");
    setPicked(id);
  };
  const answerInChat = (id: string) => {
    // Shown before its message box is looked for.
    flushSync(() => showChat(id));
    uncoverChat();
    const main = document.querySelector("main");
    if (main) focusMessageBoxOf(main, id);
  };
  asksFor.current = {
    reply: answerInChat,
    rules: (id, draft) => {
      setPicked(id);
      pages.showDraft(id, draft);
    },
  };
  const lookAtDecided = (id: string) => {
    flushSync(() => showChat(id));
    uncoverChat();
    const main = document.querySelector("main");
    if (main) scrollToDecided(main, id);
  };
  // The review went to the session, so what it does with it is in the chat.
  const reviewSent = (id: string) => {
    answerInChat(id);
    return reviewed(id).catch((err: unknown) => {
      setNotice(`Since my review didn't move: ${errorText(err)}`);
      throw err;
    });
  };
  const steps = useStartStep(views, showChat, setNotice);
  const yours = refused.yours(yoursActions(views, sessions, showChat, setNotice));
  const [pullAsk, setPullAsk] = useState<PullAsk | null>(null);
  const openPullSession = (pull: InboxPull, at: OpenAt) => {
    if (pull.group !== "yours") {
      setPullAsk(at.part ? { key: keyOf(pull), part: at.part } : null);
      return startReview(pull, sessions, setPicked, setNotice);
    }
    const show = (session: string) => {
      setPicked(session);
      openOwnPull(session, at);
    };
    return openOwn(pull, show, setNotice);
  };
  // A row that needs you for a reviewer's comment opens on it, not on its chat. A review you left there comes back as it
  // was, with what you were typing; it lists the comment too.
  const pickRow = (id: string) => {
    if (id === HOME) return openHome();
    const thread = commentedThread(sessions, id, comments);
    setPicked(id);
    if (thread === null) return;
    if (ownPull?.session !== id || !ownPull.asReviewer) return openOwnPull(id, { asReviewer: false, thread });
    back(id);
    const own = infoOf(id)?.own;
    if (own)
      yours.seen(own).catch((err: unknown) => setNotice(`Needs you may still list its comments: ${errorText(err)}`));
  };
  const backToPulls = ({ organization, id }: ReviewPull) => {
    setPullRow(`${organization}/${id}`);
    setPicked(PULLS);
  };
  const dropFolder = (folder: File) => {
    const path = droppedPath(folder, setNotice);
    if (!path) return;
    // Main refuses a file, which would leave home on something no session can start in.
    bridge()
      .folderAt(path)
      .then(
        () => openHome(path),
        (err: unknown) => setNotice(`Couldn't open ${path}: ${errorText(err)}`),
      );
  };
  const content = (
    <Window
      mac={mac}
      rows={order.rows}
      order={order}
      moved={movedSince(rows, now)}
      waiting={counted(queue.waiting).length}
      pulls={pullsCount(inbox)}
      work={workCount(work)}
      workStatus={workSays.status}
      homeStatus={homeDraft.status}
      workCrumb={workSays.crumb}
      pullsStatus={pullWords.status}
      pullsCrumb={pullWords.crumb}
      zen={pullWords.zen}
      selected={selected}
      onSelect={pickRow}
      onNext={() => next()}
      onNew={() => openHome()}
      onDropFolder={dropFolder}
      drag={drag}
      onShortcuts={() => setOverlay("shortcuts")}
      onPalette={() => setOverlay("palette")}
      review={review}
      onReview={setReviewing}
      pullView={pullView}
      onPullView={() => session !== null && back(session)}
      onTheme={() => switchTheme(setNotice)}
      onWindowControl={(action) => controlWindow(action, setNotice)}
      onSettings={() => void openSettings()}
      vim={vim}
      onFeedback={() => bridge().feedback.ask()}
      onRename={onRename}
      onMarkDone={onMarkDone}
      onArchive={onArchive}
      onHandOff={onHandOff}
      onPanes={onPanes}
      rowActions={rowActions}
      notice={notice ?? connection(shown)}
      onNotice={setNotice}
      messages={messages}
      banner={
        <div className="kd-window-banners">
          <ErrorBanner errors={appErrors} />
          <LimitBanner usages={sessions.map((s) => s.usage)} now={now} />
        </div>
      }
      sessionMenu={
        shown?.settings && (
          <SessionMenu
            mac={mac}
            settings={shown.settings}
            review={pullShown}
            current={shown.usage.model}
            context={shown.usage.context}
            live={shown.info.state === "running" && shown.connected}
            change={(msg) => configure(shown.info.id, msg)}
            onReset={() => {
              const { id, cwd } = shown.info;
              void reset(id, cwd, shown.settings?.readOnly ?? false);
            }}
            onCompact={() => {
              try {
                views.send(shown.info.id, "/compact");
              } catch (err) {
                setNotice(`Couldn't compact the session: ${errorText(err)}`);
              }
            }}
            onRename={onRename}
            done={shown.info.done === true}
            onMarkDone={onMarkDone}
            onArchive={onArchive}
            onBackToCli={() => rowActions.backToCli(shown.info.id)}
            onHandOff={onHandOff}
            starting={shown.starting}
            onRunPlan={() => setPhaseFor(shown.info.id)}
          />
        )
      }
      setup={setup}
      meters={
        <UsageMeters
          sessions={sessions.map((s) => ({ id: s.info.id, name: nameOf(s.info), usage: s.usage }))}
          now={now}
          spendByDay={spendByDay}
          warnAt={warnAt}
        />
      }
    >
      {selected === PULLS && (
        <Suspense fallback={null}>
          <ReadAvatar value={{ read: bridge().pulls.avatar, inbox }}>
            <PullsView
              inbox={inbox}
              now={now}
              onSignIn={openSettings}
              onSyncNow={syncPulls}
              {...calls}
              merge={merge}
              onMergeFailed={setNotice}
              startReview={openPullSession}
              {...steps}
              row={pullRow}
              open={openPull}
              onOpened={() => setOpenPull(null)}
              onReviewing={setPullOpen}
              onTogether={together.start}
              wrap={vim.listWrap}
              yours={yours}
            />
          </ReadAvatar>
        </Suspense>
      )}
      <ShownCloud cloud={cloud} selected={selected} now={now} onRemove={removeCloud} onError={setNotice} />
      {selected === DEVOPS && (
        <Suspense fallback={null}>
          <ReadAvatar value={{ read: bridge().pulls.avatar, inbox }}>
            <DevOpsView
              work={work}
              discussions={discussions}
              onSetAside={setAside}
              now={now}
              onStandUp={bridge().work.standUp}
              keeping={bridge().work}
              builds={builds}
              onFix={startFix}
              sprint={bridge().sprint}
              search={bridge().search}
              outbox={bridge().outbox}
              onWords={setTabWords}
              onError={setNotice}
              items={bridge().items}
              claude={{ sessions: allSessions(entries), onStart: startItem, onSession: setPicked }}
              open={workOpen}
              onOpen={setWorkOpen}
              at={workAt}
              onAt={setWorkAt}
              onSignIn={openSettings}
              onReadNow={() =>
                void (workAt.tab === "threads" ? bridge().discussions : bridge().work)
                  .readNow()
                  .catch((err: unknown) => setNotice(`Couldn't read from Azure DevOps: ${errorText(err)}`))
              }
            />
          </ReadAvatar>
        </Suspense>
      )}
      {selected === HISTORY && (
        <Suspense fallback={null}>
          <HistoryView
            key={openDecision.ask}
            decision={openDecision.decision}
            onOpened={decisionOpened}
            history={bridge().history}
            handoff={bridge().handoff}
            mac={mac}
            now={now}
            project={last.project}
            synced={inbox.state === "synced" && !inbox.kept}
            last={last.running}
            start={(cwd) => bridge().start(cwd)}
            onReopened={(id, message) => (message ? started(id, message) : setPicked(id))}
          />
        </Suspense>
      )}
      {selected === NEEDS_YOU && (
        <NeedsYou
          onAnswerInChat={answerInChat}
          onLook={lookAtDecided}
          buildsTrouble={buildsTrouble(buildsRead)}
          onFix={(build, step) => startFix(build, step, null)}
          onNotNow={(d) => setAside(d, true)}
          onOpenItem={(d) => {
            setWorkAt((was) => ({ ...was, tab: "threads", thread: threadKey(d) }));
            setWorkOpen([{ organization: d.organization, id: d.id, title: d.title }]);
            setPicked(DEVOPS);
          }}
          onOpenComment={(c) => {
            setOpenPull({ key: `${c.organization}/${c.pull}`, thread: c.thread });
            setPicked(PULLS);
          }}
          onOpenCloud={openCloudWith(setNotice)}
          earlier={earlier}
          onReopen={reopen}
          queue={queue.waiting}
          sending={queue.sending}
          order={queue.order}
          said={outbox.said}
          open={openCard}
          onOpen={setOpenCard}
          answer={outbox.put}
          undo={(id) => {
            const item = queue.sending.find((w) => w.card.id === id);
            void outbox.undo(id).then((back) => back && item && reveal(item.card));
          }}
          covered={overlay !== null}
          filter={filter}
          onFilter={setFilter}
          sessionName={sessionName}
          onShowSession={setPicked}
          onHandOff={(id) => handOff.start(id)}
          onNewSession={() => openHome()}
          mac={mac}
          now={now}
        />
      )}
      {session !== null && link !== undefined && (reviewing || reviewOpened === session) && (
        <div key={session} className="kd-window-review" hidden={!reviewing}>
          <Suspense fallback={null}>
            <ReadImage value={(blob) => reviewImage(session, blob)}>
              <ReviewView
                sessionId={session}
                link={link}
                diff={reviewDiff}
                reviewed={reviewSent}
                send={(text) => views.send(session, text)}
                lines={reviewLines}
                revert={reviewRevert}
                open={reviewOpen}
                ask={askOf(askReview, session)}
                onAskShown={askShown}
                approvalWaiting={shown?.approval ?? null}
                shown={reviewing}
                workLeft={shown?.info.workLeft}
              />
            </ReadImage>
          </Suspense>
        </div>
      )}
      <OwnPullOver
        {...pullCalls}
        post={refused.post(post)}
        open={ownPull}
        views={views}
        sessions={sessions}
        notice={setNotice}
        inbox={inbox}
        now={now}
        yours={yours}
        onDiscard={discardReview}
        onArchive={rowActions.archive}
        onReviewing={onReviewing}
        onBack={backToPulls}
        wrap={vim.listWrap}
      />
      {selected === null && (
        <HomeView
          draft={homeDraft}
          lastFolder={last.folder}
          covered={overlay !== null}
          newPlan={newPlan}
          onNewPlan={(at, first, goal) => setNewPlan({ at, first, goal, item: homeDraft.from?.item ?? undefined })}
          now={now}
          views={views}
          onStarted={started}
          onCloud={setPicked}
          onReview={(id) => {
            setPicked(id);
            setReviewing(true);
            setAskReview({ id, ask: "uncommitted" });
          }}
          onContinue={continuePast}
          onResume={() => setPicked(HISTORY)}
          onError={setNotice}
        />
      )}
      <NewPlan
        from={newPlan}
        draft={homeDraft}
        notice={setNotice}
        onStarted={started}
        onClose={() => setNewPlan(null)}
      />
      <Renaming session={renaming} onClose={() => setRenaming(null)} />
      <RunningPhase
        id={phaseFor}
        sessions={sessions}
        notice={setNotice}
        onJoined={joined}
        onStarted={started}
        onClose={() => setPhaseFor(null)}
      />
      <HandOffSheet handOff={handOff} notice={setNotice} onStarted={started} />
      <Feedback view={viewName(selected, shown?.info, tab, pages.tab)} onSaved={setNotice} />
      <Overlays
        open={overlay}
        keys={vim.keys}
        scope={scopeOf(selected, session, reviewing, openReview !== null)}
        onClose={() => setOverlay(null)}
        onError={setNotice}
        folder={last.project}
        palette={{
          mac,
          queue: cards,
          sessions: order.rows.flatMap((r) => r.sessions),
          numbered: order.rows.map((r) => r.focus.id),
          visited,
          session: bare ? null : session,
          sessionName,
          openSurfaces: views.openSurfaces(),
          openSurface: (sessionId, surfaceId) => {
            setReviewing(false);
            setPicked(sessionId);
            views.selectSurface(sessionId, surfaceId);
            dispatchSurfaceCommand({ kind: "show-stage" }, sessionId);
          },
          maximize,
          inbox,
          openPull: (key) => {
            setOpenPull({ key, thread: null });
            setPicked(PULLS);
          },
          work,
          openItem,
          startItem,
          openCard: (item) => {
            setOpenCard(item.card.id);
            setPicked(NEEDS_YOU);
          },
          select: setPicked,
          reopen,
          openDecision: (decision) => {
            setOpenDecision((d) => ({ ask: d.ask + 1, decision }));
            setPicked(HISTORY);
          },
          newSession: () => openHome(),
          next,
          review: () => setReviewing(true),
          shortcuts: () => setOverlay("shortcuts"),
          settings: openSettings,
        }}
      />
      {/* The shown session's view mounts in the stage; its Review tab and Needs you hide it. */}
      <div className="kd-window-session" hidden={session === null || pullState.covered}>
        <StageStrip
          shown={shown}
          sessions={sessions}
          bare={bare}
          split={stage !== null}
          mac={mac}
          plan={plan}
          context={shown?.usage.context}
          warnAt={handoffAt}
          onHandOff={onHandOff}
          pane={planSide.open}
          onPane={planSide.toggle}
          starting={Boolean(shown?.starting)}
          tab={pages.tab}
          onTab={pages.show}
        />
        <CoordinatorPage
          coordinator={shown}
          drafts={views.ruleDrafts}
          limits={views.limits}
          {...{ sessions, pages, now }}
          onOpen={setPicked}
        />
        <div className="kd-window-body" hidden={pages.onPage}>
          <StageArea
            host={host}
            stage={stage}
            row={rows.find((r) => r.sessions.some((s) => s.id === session))}
            session={session}
            drag={drag}
            onSelect={setPicked}
            onResize={resizeTo}
            maximized={pane.maximized}
            onMaximize={(id) => {
              setPicked(id);
              pane.toggle(id);
            }}
            hidden={planSide.maximized}
            notice={setNotice}
            menu={{
              mac,
              vimKeys: vim.vimKeys,
              actions: rowActions,
              onPlace: (id, key) => onPanes(placeKey(key, id, rows, session)),
            }}
          >
            <Reviews
              {...calls}
              views={views}
              sessions={sessions}
              session={session}
              asked={pullAsk}
              inbox={inbox}
              now={now}
              onReviewing={onReviewing}
              onBack={backToPulls}
              onDiscard={discardReview}
              onStart={(pull) => void startReview(pull, sessions, setPicked, setNotice)}
              wrap={vim.listWrap}
            />
          </StageArea>
          <PlanSide
            plan={plan}
            open={planSide.open}
            split={stage !== null}
            maximized={planSide.maximized}
            onMaximize={planSide.maximize}
            context={shown?.usage.context}
            onHide={planSide.close}
            onOpenHandoff={(file) => viewHandoff.current(file)}
            starting={Boolean(shown?.starting)}
          />
        </div>
      </div>
    </Window>
  );
  return (
    <FolderDrop disabled={drag.session !== null} onDropFolder={dropFolder}>
      {content}
    </FolderDrop>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("MoonVane's page has no #root");
const views = new SessionViews();
bridge().sessions((list) => views.sync(list));
createRoot(root).render(
  <StrictMode>
    {/* Every pull request's diff reads its pictures from the blobs kept for pull requests; a session's review sets its own. */}
    <ReadImage value={bridge().pulls.image}>
      <App views={views} />
    </ReadImage>
  </StrictMode>,
);
