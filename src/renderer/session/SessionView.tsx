// One session's view: its chat, the stage beside it and its starting state over both, all of one SessionClient.

import type { ImageInput, StartAnswer } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { Bookmark } from "lucide-react";
import {
  type ComponentProps,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { AppPage } from "../../shared/app-pane.js";
import type { OtherAppShown } from "../../shared/other-app.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { splitFiles } from "../chat/files.js";
import { useAttachments } from "../chat/images.js";
import { splitNotes } from "../chat/notes.js";
import { saidBy } from "../chat/said.js";
import { type SurfaceLinks, SurfaceLinksContext } from "../chat/surface-links.js";
import { parseSurfaceChatMessage } from "../chat/UserMessage.js";
import { closesWithWords, isCommand } from "../chat/waiting.js";
import { errorText } from "../error-text.js";
import { FindInPage } from "../find/FindInPage.js";
import { Finding } from "../find/unfold.js";
import { lazyView } from "../lazy-view.js";
import { type PanelRange, shareOfParent, useHeight, usePanelSize, useWidth } from "../panel-size.js";
import { questionOf } from "../review/question.js";
import { type SurfaceWorkers, SurfaceWorkersContext } from "../surface/SectionWorker.js";
import { SourceReviewContext } from "../surface/source-review-context.js";
import {
  dispatchSurfaceCommand,
  onSessionCommand,
  onSurfaceCommand,
  type SurfaceCommand,
} from "../surface/surface-commands.js";
import { uncoverChat, useCoversChat } from "../window/maximize.js";
import { useAgentsPane } from "./agents-pane.js";
import { useAppTab, useGivesWay } from "./app-tab.js";
import { BTW, useAside } from "./aside.js";
import { holdsCode, useLeavesFocus } from "./held-surfaces.js";
import { useOtherApp, useOtherAppTab } from "./other-app-tab.js";
import {
  heldByStage,
  InlineSurfaceList,
  type StageDraft,
  StageTools,
  type StageView,
  SurfaceStage,
} from "./SurfaceStage.js";
import { bashCommand, isStarting, type SessionClient, type SessionClientState, startCovers } from "./session-client.js";
import { useSourceReview } from "./source-review.js";
import type { SurfaceStoreSnapshot } from "./surface-store.js";
import { useTerminalPane, withBlock } from "./terminal-pane.js";
import type { AsideSlot, ChatSlot, ChatSlotProps, StageSlot, StartingSlot } from "./types.js";
import { useUnsent } from "./unsent.js";
import "./surface-stage.css";

const AppPane = lazyView(async () => (await import("../app-pane/AppPane.js")).AppPane);
const OtherAppPane = lazyView(async () => (await import("../app-pane/OtherAppPane.js")).OtherAppPane);
const StageTemplates = lazyView(async () => (await import("../templates/StageTemplates.js")).StageTemplates);

function extractText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("")
    .trim();
}

const imagesOf = (m: UIMessage): ImageInput[] =>
  m.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [{ mimeType: p.source.mimeType, data: p.source.value }] : [],
  );

function formatContextLine(client: SessionClient): string {
  const ctx = client.getSnapshot().state.context;
  if (!ctx) return "";
  if (ctx.forkOf) return `${ctx.cwd} · fork of ${ctx.forkOf.slice(0, 8)}`;
  if (ctx.sessionId) return `${ctx.cwd} · session ${ctx.sessionId.slice(0, 8)}`;
  return `${ctx.cwd} · new session`;
}

function handleSessionSurfaceCommand(
  cmd: SurfaceCommand,
  client: SessionClient,
  setStageHidden: (update: boolean | ((prev: boolean) => boolean)) => void,
  toggleMaximized: () => void,
): void {
  if (cmd.kind === "toggle-stage") {
    setStageHidden((prev) => !prev);
  } else if (cmd.kind === "maximize-stage") {
    toggleMaximized();
  } else if (cmd.kind === "show-stage") {
    setStageHidden(false);
  } else if (cmd.kind === "show-surface") {
    client.surfaces.select(cmd.id);
    setStageHidden(false);
  } else if (cmd.kind === "next-surface") {
    const snap = client.surfaces.getSnapshot();
    if (snap.stage.length === 0) return;
    const idx = snap.stage.findIndex((s) => s.id === snap.activeId);
    const next = snap.stage[(idx + 1) % snap.stage.length];
    if (next) client.surfaces.select(next.id);
    setStageHidden(false);
  } else if (cmd.kind === "pin") {
    const { activeId } = client.surfaces.getSnapshot();
    if (!activeId) return;
    client.surfaces.pin(activeId);
    setStageHidden(false);
  } else if (cmd.kind === "unpin") {
    const { activePinnedId } = client.surfaces.getSnapshot();
    if (!activePinnedId) return;
    client.surfaces.unpin(activePinnedId);
    setStageHidden(false);
  }
}

/**
 * The stage's share of a session `width` pixels wide, in percent (DESIGN.md › Divider): it keeps 300px, and the chat
 * beside it 280px and the 8px between them. Without a width, while it isn't shown, only the shares count.
 */
function stageRange(width: number): PanelRange {
  const share = (px: number) => (width === 0 ? 0 : (px / width) * 100);
  return { usual: 46, min: Math.max(28, share(300)), max: Math.min(75, 100 - share(280 + 8)) };
}

/**
 * A click or reply on a surface is DSL the user never wrote, and a question from Review would go out again without the
 * lines it is about.
 */
const writtenElsewhere = (said: string) => parseSurfaceChatMessage(said) !== null || questionOf(said).about !== null;

/** Puts a `!` command the session refused back in the message box. */
function useRefused(client: SessionClient, refused: string | null, draft: string, setDraft: (text: string) => void) {
  useEffect(() => {
    if (refused === null) return;
    const command = client.takeRefused(draft === "");
    if (command !== null) setDraft(`! ${command}`);
  }, [client, refused, draft, setDraft]);
}

function toggleStageMaximize(
  hasStage: boolean,
  hidden: boolean,
  setHidden: (v: boolean) => void,
  setMax: (update: (prev: boolean) => boolean) => void,
): void {
  if (!hasStage) return;
  setHidden(false);
  setMax((prev) => hidden || !prev);
}

/** The app's tab as the stage draws it; null while it isn't there. */
function appOnStage(
  tab: ReturnType<typeof useAppTab>,
  /** Something else stands before the app. */
  covered: boolean,
  its: { session: string; busy: boolean; live: boolean; send: (text: string, images: [], answered: boolean) => void },
): StageView | null {
  if (!tab.open) return null;
  const { front, show, behind } = tab;
  const { session, busy } = its;
  const ask = its.live ? (text: string) => its.send(text, [], false) : undefined;
  const draw = (head: HTMLElement | null) => (
    <Suspense>
      <AppPane session={session} busy={busy} onAsk={ask} head={head} />
    </Suspense>
  );
  return {
    id: "the app",
    name: "App",
    help: "chat.app",
    front: front && !covered,
    onShow: show,
    onOther: behind,
    draw,
  };
}

/** The tab of another app that Claude uses, as the stage draws it; null while it uses none. */
function otherOnStage(
  tab: ReturnType<typeof useOtherAppTab>,
  covered: boolean,
  session: string,
  shown: OtherAppShown | null,
): StageView | null {
  if (!shown) return null;
  const draw = (head: HTMLElement | null) => (
    <Suspense>
      <OtherAppPane key={shown.app.id} {...{ session, shown, head }} />
    </Suspense>
  );
  const { front, show, behind } = tab;
  return {
    id: "the other app",
    name: shown.app.name,
    help: "chat.other-app",
    front: front && !covered,
    onShow: show,
    onOther: behind,
    draw,
  };
}

/** What the stage of a session that makes a template's draft takes of the session. */
export type MakingSlot = {
  /** The ids of the surfaces that are on the stage itself, and not in the dock under it. */
  surfaces: ReadonlySet<string>;
  /** Whether a view of the draft stands before the surfaces, and what shows it there or puts it behind them. */
  tab: Pick<StageView, "front" | "onShow" | "onOther">;
  visible: boolean;
  /** Puts the start of a message in its box. */
  write: (start: string) => void;
  /** Sends a message, while it is live. */
  send: (message: string) => void;
  live: boolean;
  /** The stage, with the draft's surface as its maker draws it, or a view of the draft while that is no surface there. */
  stage: (its: { draft?: StageDraft; view?: StageView }) => React.ReactNode;
};

type Making = (its: MakingSlot) => React.ReactNode;

const TO_A_SURFACE: readonly SurfaceCommand["kind"][] = ["next-surface", "show-surface", "pin", "unpin"];

/** Where the session's surfaces are, for a view that stands before them. */
type Surfaces = {
  session: string;
  /** Those that wait for the user, and where the stage is: one that starts to wait comes before the view. */
  waiting: readonly string[];
  stage: RefObject<HTMLElement | null>;
};

/** Whether a view that you pick the tab of stands before the surfaces. `covered`: another view does, and goes first. */
function useTabBefore(
  covered: boolean,
  { session, waiting, stage }: Surfaces,
  owned?: readonly [boolean, (shown: boolean) => void],
) {
  const local = useState(false);
  const [shown, setShown] = owned ?? local;
  const front = shown && !covered;
  const behind = useCallback(() => setShown(false), [setShown]);
  useGivesWay(front, waiting, stage, behind);
  // Another view that came forward stays there when it steps back: the surfaces come next, and not this one.
  useEffect(() => {
    if (covered) setShown(false);
  }, [covered, setShown]);
  // A key or a link that goes to a surface shows that surface.
  useEffect(
    () => onSurfaceCommand(session, ({ kind }) => TO_A_SURFACE.includes(kind) && setShown(false)),
    [session, setShown],
  );
  return { front, onShow: () => setShown(true), onOther: behind };
}

/** Local slash command that opens the stage's Templates tab even before any surface exists (plan LB14). */
export const TEMPLATES_COMMAND = {
  name: "templates",
  description: "Open this session's Templates tab on the stage. Add a word to filter.",
  argumentHint: "[filter]",
};

/** Filter text after `/templates`, empty when none was given; null for any other message. */
export function templatesOf(text: string): string | null {
  const said = /^\s*\/templates(?:\s+([\s\S]*))?$/.exec(text);
  return said && (said[1] ?? "").trim();
}

/** Tracks whether the Templates tab was opened on the stage, and handles `/templates` and stage commands. */
function useTemplatesOpen(
  which: { templates: unknown; cwd: string | undefined; own: unknown },
  host: {
    agents: () => void;
    apps: ReturnType<typeof useApps>;
    aside: ReturnType<typeof useAside>;
    setStageHidden: (hidden: boolean) => void;
  },
) {
  const offered = which.templates !== undefined && which.cwd !== undefined && which.own === undefined;
  const [shown, setShown] = useState(false);
  const [filterRequest, setFilterRequest] = useState<{ text: string; seq: number } | undefined>(undefined);
  const open = useCallback(
    (filter?: string) => {
      if (!offered) return;
      host.agents();
      host.apps.own.behind();
      host.apps.otherTab.behind();
      host.aside.view?.onOther();
      setShown(true);
      host.setStageHidden(false);
      if (filter !== undefined) {
        setFilterRequest((prev) => ({ text: filter, seq: (prev?.seq ?? 0) + 1 }));
      }
    },
    [offered, host.agents, host.apps.own.behind, host.apps.otherTab.behind, host.aside.view, host.setStageHidden],
  );
  const onCommand = (cmd: SurfaceCommand, showStage: boolean): boolean => {
    if (cmd.kind !== "toggle-templates" && cmd.kind !== "show-templates") return false;
    if (!offered) return true;
    const inFront = shown && !host.apps.own.front && !host.apps.otherTab.front && !host.aside.front;
    if (cmd.kind === "toggle-templates" && inFront && showStage) setShown(false);
    else open(cmd.filter);
    return true;
  };
  const takeCommand = useCallback(
    (text: string): boolean => {
      const filter = offered ? templatesOf(text) : null;
      if (filter === null) return false;
      open(filter);
      return true;
    },
    [offered, open],
  );
  const close = useCallback(
    (hasOtherStage: boolean) => (hasOtherStage ? host.setStageHidden(true) : setShown(false)),
    [host.setStageHidden],
  );
  return { offered, open: offered && shown, shown, setShown, filterRequest, onCommand, takeCommand, close };
}

/**
 * The stage's views with the Templates tab after them (plan LB6), which is left out where no template can be used. One
 * view stands before the surfaces at a time, and another that came forward by itself goes first.
 */
function useTemplatesTab(
  beside: StageView[],
  its: Surfaces & {
    templates: ComponentProps<typeof StageTemplates>["templates"] | undefined;
    cwd: string | undefined;
    live: boolean;
    send: (text: string, images: [], answered: boolean) => void;
    startNew: ((message: string) => Promise<void>) | undefined;
    onEdit: ComponentProps<typeof StageTemplates>["onEdit"];
    onLibrary: (() => void) | undefined;
    shown: readonly [boolean, (shown: boolean) => void];
    filterRequest: { text: string; seq: number } | undefined;
  },
): StageView[] {
  const at = useTabBefore(
    beside.some((view) => view.front),
    its,
    its.shown,
  );
  const { templates, cwd, startNew, onEdit, onLibrary, filterRequest } = its;
  if (!templates || cwd === undefined) return beside;
  const send = its.live ? (message: string) => its.send(message, [], false) : undefined;
  const draw = () => (
    <Suspense>
      <StageTemplates {...{ templates, cwd, send, startNew, onEdit, onLibrary, filterRequest }} onUsed={at.onOther} />
    </Suspense>
  );
  const tab: StageView = {
    ...{ id: "the templates", name: "Templates", help: "chat.templates", draw, ...at },
    ...{ last: true, icon: <Bookmark className="kd-surf-icon" aria-hidden="true" /> },
  };
  return [...beside, tab];
}

/** The session's commands, with the local ones the window answers itself where they apply. */
function withLocalCommands(
  commands: SessionClientState["commands"],
  offered: { aside: AsideSlot | undefined; templates: boolean },
) {
  let out = commands;
  if (offered.aside) out = [...out.filter((c) => c.name !== BTW.name), BTW];
  if (offered.templates) out = [...out.filter((c) => c.name !== TEMPLATES_COMMAND.name), TEMPLATES_COMMAND];
  return out;
}

/** What fills the stage's pane: a view of the session's own, a template's draft, or the surfaces alone. */
function inStage(
  own: { stage: StageSlot | undefined; making: Making | undefined },
  tools: React.ReactNode,
  its: MakingSlot,
): React.ReactNode {
  if (own.stage) return own.stage(tools);
  return own.making ? own.making(its) : its.stage({});
}

const hasSurfaces = (snap: SurfaceStoreSnapshot) =>
  snap.stage.length > 0 || snap.pinned.length > 0 || snap.streaming !== null;

/** The apps on the stage: the project's own, and another on the computer that Claude uses. */
function useApps(
  place: RefObject<HTMLElement | null>,
  offered: boolean,
  snap: SurfaceStoreSnapshot,
  hears: {
    onAppPage: ((fn: (page: AppPage | null) => void) => () => void) | undefined;
    onOtherApp: ((fn: (shown: OtherAppShown | null) => void) => () => void) | undefined;
  },
  setHidden: (hidden: boolean) => void,
) {
  const other = useOtherApp(hears.onOtherApp);
  const surfaces = hasSurfaces(snap);
  const { waiting } = snap;
  const own = useAppTab(place, offered, surfaces || other !== null, waiting, hears.onAppPage, setHidden);
  const otherTab = useOtherAppTab(place, other, own, surfaces, waiting, setHidden);
  const [onOwn, onOther] = [own.onCommand, otherTab.onCommand];
  /** False when the command is for the rest of the stage, also or only. */
  const onCommand = useCallback(
    (cmd: SurfaceCommand, stageShown: boolean): boolean => {
      const wasOther = onOther(cmd, stageShown);
      return onOwn(cmd, stageShown, setHidden) || wasOther;
    },
    [onOwn, onOther, setHidden],
  );
  return { own, other, otherTab, onCommand, open: own.open || other !== null };
}

/** A surface that waits for you, or that Claude draws, brings back a stage you have hidden. */
function useShowsNew({ waitingCount, streaming }: SurfaceStoreSnapshot, setHidden: (hidden: boolean) => void): void {
  useEffect(() => {
    if (waitingCount > 0 || streaming !== null) setHidden(false);
  }, [waitingCount, streaming, setHidden]);
}

/** The tab of a template's draft that has no surface on the stage. With none to stand before, it is in front as it is. */
function useDraftTab(beside: readonly StageView[], snap: SurfaceStoreSnapshot, its: Surfaces): MakingSlot["tab"] {
  const covered = beside.some((view) => view.front);
  const tab = useTabBefore(covered, its);
  return { ...tab, front: tab.front || (!covered && !hasSurfaces(snap)) };
}

/** What of the stage shows, given what the user did with it. The subagents, while `agents`, stand in its place. */
function stageOf(
  /** What draws the stage for itself, and so has something to show without a surface. */
  own: unknown,
  snap: SurfaceStoreSnapshot,
  is: { hidden: boolean; maximized: boolean; agents: boolean; app: boolean; aside: boolean; templates: boolean },
) {
  const hasOtherStage = own !== undefined || hasSurfaces(snap) || is.app || is.aside;
  const hasStageContent = hasOtherStage || is.templates;
  const showStage = hasStageContent && !is.hidden && !is.agents;
  // Under the subagents it stays, unseen, with what is half written on it. A drawing with code would start over if its
  // frame left the page, so a hidden stage that has one stays too.
  const stageInPage = (hasStageContent && !is.hidden) || [...snap.stage, ...snap.pinned].some(holdsCode);
  // Over the chat, which stays mounted: a half-written message is still there on Restore.
  const maximized = showStage && is.maximized;
  return {
    hasOtherStage,
    hasStageContent,
    showStage,
    stageInPage,
    maximized,
    beside: is.agents || (showStage && !maximized),
  };
}

/** The surfaces Claude itself waits for: one left open after its turn has nothing that waits. */
const surfacesWaitedFor = (client: SessionClient): readonly string[] =>
  client.getSnapshot().state.busy ? client.surfaces.getSnapshot().waitingOwn : [];

/** Removes a turn, and puts it back; nothing while the session can't. */
const takingOut = (client: SessionClient, live: boolean, busy: boolean): Pick<ChatSlotProps, "remove" | "putBack"> =>
  live && !busy
    ? {
        remove: (m) => client.send({ type: "remove-turn", messageId: m.id }),
        putBack: () => client.send({ type: "put-back" }),
      }
    : {};

/** What the start leaves you to do, and how it is drawn: over the message box, or over the whole view. */
function startOf(client: SessionClient, state: SessionClientState, process: SessionInfo["state"], draw: StartingSlot) {
  const showStarting = isStarting(state);
  const covered = startCovers(state, process);
  /** What you write goes to Claude, at once or when Claude Code is ready. */
  const writable = showStarting || (state.connected && !state.stopped);
  const start = showStarting
    ? draw({
        covers: covered,
        failed: state.auth === "failed",
        connected: state.connected,
        projectSettings: state.projectSettings,
        ready: state.auth === "subscription",
        context: formatContextLine(client),
        error: state.authError,
        sessionKey: state.threadId,
      })
    : null;
  return {
    ...{ showStarting, covered, writable, live: writable && !showStarting },
    ...{ overBox: covered ? null : start, overView: covered ? start : null },
  };
}

/** Opens a file that a surface names, which isn't on this computer for a session on your server, `there`. */
const openerOf =
  (sessionId: string, there: string | undefined) =>
  async (path: string, line: number | null): Promise<void> => {
    if (there !== undefined) throw new Error(`${path} is on ${there}, so it can't be opened here.`);
    await bridge().review.open(sessionId, path, line);
  };

/** Puts the session's files back with a rewind, which only works on this computer's. */
const rewindsOf = (
  sessionId: string,
  there: string | undefined,
  supported: boolean,
): Pick<ChatSlotProps, "rewindFiles"> =>
  supported && there === undefined
    ? {
        rewindFiles: {
          since: (m) => bridge().review.sinceMessage(sessionId, m.id),
          putBack: (m, paths, seen) => bridge().review.putBack(sessionId, m.id, paths, seen),
        },
      }
    : {};

/** Builds capability-gated rewind, turn-removal, and steer callbacks for the chat slot. */
function turnControls({
  sessionId,
  there,
  client,
  live,
  state,
  setDraft,
  restore,
}: {
  sessionId: string;
  there: string | undefined;
  client: SessionClient;
  live: boolean;
  state: SessionClientState;
  setDraft: (text: string) => void;
  restore: (images: ImageInput[]) => void;
}): Pick<ChatSlotProps, "rewind" | "rewindFiles" | "remove" | "putBack" | "sendQueuedNow"> {
  const { capabilities, busy, started } = state;
  const rewind: ChatSlotProps["rewind"] =
    live && !busy && capabilities.rewind
      ? (m, files) => {
          client.send({ type: "rewind", messageId: m.id, ...(files && { files }) });
          // The coordinator's words would go out as the user's, and a click or reply on a surface is
          // DSL the user never wrote, so there is nothing to edit.
          if (saidBy(m) || parseSurfaceChatMessage(extractText(m))) return;
          // A stored message has only a placeholder for each image.
          const words = m.parts.filter((p) => p.type !== "text" || p.content !== "[image]");
          setDraft(extractText({ ...m, parts: words }));
          restore(imagesOf(m));
        }
      : undefined;
  return {
    rewind,
    ...rewindsOf(sessionId, there, capabilities.rewind),
    ...takingOut(client, live && capabilities.removeTurn, busy),
    sendQueuedNow: started && capabilities.steer ? (id) => client.sendQueuedNow(id) : null,
  };
}

function userHistory(messages: readonly UIMessage[]): string[] {
  const out: string[] = [];
  for (const m of messages) {
    if (m.role !== "user" || saidBy(m)) continue;
    const said = extractText(m);
    if (writtenElsewhere(said)) continue;
    const text = splitFiles(splitNotes(said).words).words;
    if (!text) continue;
    if (out[out.length - 1] !== text) out.push(text);
  }
  return out;
}

export function SessionView({
  sessionId,
  client,
  chat,
  starting,
  process = "running",
  visible,
  onReview,
  cwd,
  onReopenSurface,
  templates,
  onEdit,
  onLibrary,
  onAppPage,
  onOtherApp,
  stage,
  making,
  there,
}: {
  sessionId: string;
  client: SessionClient;
  chat: ChatSlot;
  starting: StartingSlot;
  /** How main lists its process. */
  process?: SessionInfo["state"];
  /** The window's keys act on this session: it isn't behind another view, nor in a quiet pane. */
  visible: boolean;
  onReview: (path?: string) => void;
  /** The session's folder as main lists it: the session's own word for it has symlinks resolved, and main refuses that. */
  cwd?: string;
  onReopenSurface?: (message: string) => Promise<void>;
  /** Your shelves of templates, for the stage's Templates tab; left out where no template can be used. */
  templates?: ComponentProps<typeof StageTemplates>["templates"];
  /** Opens a template to change it, from the Templates tab. */
  onEdit?: ComponentProps<typeof StageTemplates>["onEdit"];
  /** Shows the Library, from the Templates tab. */
  onLibrary?: () => void;
  /** Tells of the page of the session's app, now and after each change. */
  onAppPage?: (fn: (page: AppPage | null) => void) => () => void;
  /** Tells what shows of another app that Claude uses, now and after each change. */
  onOtherApp?: (fn: (shown: OtherAppShown | null) => void) => () => void;
  /** What the stage shows instead of surfaces, for a session that has none. */
  stage?: StageSlot | undefined;
  /** Draws the stage of a session that makes a template's draft (plan LB11), which has no tab with templates to use. */
  making?: Making | undefined;
  /** The name of your own server when it works there: its files and its folder aren't on this computer. */
  there?: string | undefined;
}) {
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const surfaceSnap = useSyncExternalStore(client.surfaces.subscribe, client.surfaces.getSnapshot);
  const [draft, setDraft] = useState("");
  useRefused(client, snap.state.refused, draft, setDraft);
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachments = useAttachments(setAttachError);
  useUnsent(client, snap, [draft, setDraft], attachments);
  const [stageHidden, setStageHidden] = useState(false);
  const [stageMaximized, setStageMaximized] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const width = useWidth(containerRef);
  const stageSize = usePanelSize("stage", stageRange(width));
  // The subagents stand where the stage does, which comes back once they close.
  const agents = useAgentsPane(visible, width, surfaceSnap.waiting);
  const stagePaneRef = useRef<HTMLDivElement>(null);
  const apps = useApps(stagePaneRef, stage === undefined, surfaceSnap, { onAppPage, onOtherApp }, setStageHidden);
  const onAppsCommand = apps.onCommand;
  const viewRef = useRef<HTMLDivElement>(null);
  const { showStarting, covered, writable, live, overBox, overView } = startOf(client, snap.state, process, starting);
  const toMessage = useCallback(() => {
    uncoverChat();
    setFocusSignal((n) => n + 1);
  }, []);
  const giveClaude = useCallback(
    (block: string) => {
      setDraft((now) => withBlock(now, block));
      toMessage();
    },
    [toMessage],
  );
  const terminals = useTerminalPane({
    ...{ session: sessionId, offered: stage === undefined, height: useHeight(viewRef) },
    ...{ inert: covered, onGive: giveClaude, onMessage: toMessage },
  });
  const { capabilities } = snap.state;
  const aside = useAside({
    ...{ client, turns: snap.asides, live: writable, offered: stage === undefined && capabilities.aside },
    ...{ surfaces: hasSurfaces(surfaceSnap), app: apps.open },
    ...{ waiting: surfaceSnap.waiting, stage: stagePaneRef, onPut: giveClaude, onMessage: toMessage },
    onStage: () => {
      agents.close();
      setStageHidden(false);
    },
  });
  const onTerminalCommand = useEffectEvent(terminals.onCommand);
  const [finding, setFinding] = useState(false);

  const own = stage ?? making;
  const templatesState = useTemplatesOpen(
    { templates, cwd, own },
    { agents: agents.close, apps, aside, setStageHidden },
  );

  const { hasOtherStage, hasStageContent, showStage, stageInPage, maximized, beside } = stageOf(own, surfaceSnap, {
    ...{ hidden: stageHidden, maximized: stageMaximized, agents: agents.open },
    ...{ app: apps.open, aside: aside.beside, templates: templatesState.open },
  });
  const restoreMaximized = useCallback(() => setStageMaximized(false), []);
  const toggleMaximized = useCallback(
    () => toggleStageMaximize(hasStageContent, stageHidden, setStageHidden, setStageMaximized),
    [hasStageContent, stageHidden],
  );
  useCoversChat(maximized && visible, stagePaneRef, restoreMaximized);
  useLeavesFocus(stagePaneRef, !showStage);

  // A stage that closes or hides gives the chat back, and comes back beside it.
  useEffect(() => {
    if (!showStage) setStageMaximized(false);
  }, [showStage]);
  useShowsNew(surfaceSnap, setStageHidden);

  const onAsideCommand = useEffectEvent(aside.onCommand);
  const onTemplatesCommand = useEffectEvent((cmd: SurfaceCommand) => templatesState.onCommand(cmd, showStage));
  useEffect(
    () =>
      onSessionCommand(sessionId, (cmd) => {
        if (onTerminalCommand(cmd)) return;
        const said = agents.giveBack(cmd);
        if (onTemplatesCommand(said) || onAsideCommand(said)) return;
        if (onAppsCommand(said, showStage && !aside.front)) return;
        handleSessionSurfaceCommand(said, client, setStageHidden, toggleMaximized);
      }),
    [sessionId, client, toggleMaximized, agents.giveBack, showStage, aside.front, onAppsCommand],
  );

  // The keys that go to the message box and stop Claude, while this session view is visible.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || sheetOpen()) return;
      if (isKey(e, "session.message")) {
        e.preventDefault();
        uncoverChat();
        setFocusSignal((n) => n + 1);
      } else if (isKey(e, "session.stop") && snap.state.busy) {
        e.preventDefault();
        client.send({ type: "interrupt" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, snap.state.busy, client]);

  const history = useMemo(() => userHistory(snap.messages), [snap.messages]);

  const working = snap.state.busy && snap.state.cards.length === 0 && surfaceSnap.waitingCount === 0;

  const sendChat = useCallback(
    (text: string, images: ImageInput[], answered: boolean) => {
      setAttachError(null);
      // A proposal has no Deny: what you write instead turns it down, and goes in once its turn has stopped. The same for
      // a coordinator's own question, which holds its turn open, unless your answer to it is on its way.
      const { cards, commands } = client.getSnapshot().state;
      const [card] = cards;
      if (closesWithWords(card, surfacesWaitedFor(client)) && !answered && !isCommand(text, commands)) {
        client.sendInstead(text, images);
        return;
      }
      const instead =
        card?.kind === "proposal"
          ? !card.starting
          : card?.kind === "question" && card.coordinator === true && !answered;
      client.sendChat(text, images, instead);
      if (instead) client.send({ type: "interrupt" });
    },
    [client],
  );

  const sendMessage = useCallback(
    (text: string, answered = false) => {
      setAttachError(null);
      if (templatesState.takeCommand(text)) {
        setDraft("");
        return;
      }
      const command = bashCommand(text);
      if (command !== null && attachments.attachments.length === 0) {
        if (command) {
          client.send({ type: "bash", command });
          setDraft("");
        }
        return;
      }
      sendChat(
        text,
        attachments.take().map((a) => ({ mimeType: a.mimeType, data: a.data })),
        answered,
      );
      setDraft("");
    },
    [attachments, client, sendChat, templatesState.takeCommand],
  );

  const hostActions = useMemo(
    () => ({
      onReview: () => onReview(),
      onOpenFile: openerOf(sessionId, there),
      onRefresh: (id: string) => client.sendSurfaceRefresh(id),
    }),
    [onReview, sessionId, client, there],
  );

  const surfaceLinks = useMemo(
    (): SurfaceLinks => ({
      open: new Set([...surfaceSnap.stage, ...surfaceSnap.pinned].map((s) => s.id)),
      show: (id) => dispatchSurfaceCommand({ kind: "show-surface", id }, sessionId),
    }),
    [sessionId, surfaceSnap.stage, surfaceSnap.pinned],
  );

  // To main and not to the session, which can't start others.
  const startProposal = (id: string, answer: StartAnswer) => {
    setAttachError(null);
    bridge()
      .needsYou.answer(sessionId, { type: "answer", id, answer })
      .then(
        (took) => !took && setAttachError("Nothing started from here: the proposal was already started or closed."),
        (err: unknown) => setAttachError(`Nothing started: ${errorText(err)}`),
      );
  };

  const list = snap.state.subagents;
  const subagents = useMemo(
    (): SurfaceWorkers => ({
      list,
      stop: live && capabilities.perTaskStop ? (id) => client.send({ type: "stop-subagent", id }) : undefined,
      note: (id, text, pins) => client.send({ type: "subagent-note", id, text, pins }),
    }),
    [client, list, live, capabilities.perTaskStop],
  );
  const sourceReview = useSourceReview(
    sessionId,
    [...surfaceSnap.open, ...surfaceSnap.inlineHistory],
    { cwd: snap.state.context?.cwd, busy: snap.state.busy },
    onReview,
  );
  const besideSurfaces = [
    appOnStage(apps.own, aside.front, {
      ...{ session: sessionId, busy: snap.state.busy },
      ...{ live, send: sendChat },
    }),
    otherOnStage(apps.otherTab, aside.front, sessionId, apps.other),
    aside.view,
  ].filter((view) => view !== null);
  const itsSurfaces: Surfaces = { session: sessionId, waiting: surfaceSnap.waiting, stage: stagePaneRef };
  const stageViews = useTemplatesTab(besideSurfaces, {
    ...{ templates, cwd, live, send: sendChat, startNew: onReopenSurface, onEdit, onLibrary, ...itsSurfaces },
    shown: [templatesState.shown, templatesState.setShown],
    filterRequest: templatesState.filterRequest,
  });
  const draftTab = useDraftTab(besideSurfaces, surfaceSnap, itsSurfaces);

  const surfaceStage: MakingSlot["stage"] = ({ draft: made, view }) => (
    <SurfaceStage
      store={client.surfaces}
      sessionId={sessionId}
      cwd={cwd}
      provider={snap.state.provider}
      onReopen={onReopenSurface}
      onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
      onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
      hostActions={hostActions}
      maximized={maximized}
      onMaximize={toggleMaximized}
      onClose={() => templatesState.close(hasOtherStage)}
      away={!showStage}
      inert={showStarting}
      views={view ? [view, ...stageViews] : stageViews}
      draft={made}
    />
  );

  return (
    <SourceReviewContext.Provider value={sourceReview}>
      <SurfaceWorkersContext.Provider value={subagents}>
        <div
          ref={viewRef}
          className="kd-session-view"
          data-has-stage={hasStageContent || undefined}
          style={{ "--kd-stage-width": `${stageSize.value}%` } as React.CSSProperties}
        >
          <div ref={containerRef} className="kd-session-split" data-beside={beside} inert={covered}>
            <Finding.Provider value={finding}>
              <div className="kd-session-chat" hidden={maximized} data-under-agents={agents.open || undefined}>
                {hasStageContent && stageHidden && (
                  <div className="kd-stage-hidden">
                    <Button
                      variant="quiet"
                      onClick={() => {
                        setStageHidden(false);
                        agents.close();
                      }}
                    >
                      Show stage
                    </Button>
                  </div>
                )}
                <SurfaceLinksContext.Provider value={surfaceLinks}>
                  {chat({
                    provider: snap.state.provider,
                    inlineSurfaces: (
                      <InlineSurfaceList
                        store={client.surfaces}
                        inert={showStarting}
                        onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                        onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                        hostActions={hostActions}
                      />
                    ),
                    messages: snap.messages,
                    busy: snap.state.busy,
                    working,
                    waitingSurfaces: surfacesWaitedFor(client),
                    live: writable,
                    loaded: snap.state.threadId !== "",
                    visible,
                    stopped: snap.state.stopped,
                    starting: overBox,
                    covered,
                    draft,
                    setDraft,
                    send: sendMessage,
                    sendBeside: (text, answered = false) => sendChat(text, [], answered),
                    stop: () => client.send({ type: "interrupt" }),
                    ...turnControls({
                      sessionId,
                      there,
                      client,
                      live,
                      state: snap.state,
                      setDraft,
                      restore: attachments.restore,
                    }),
                    errors: [attachError, snap.state.error].filter((e) => e !== null),
                    commands: withLocalCommands(snap.state.commands, {
                      aside: aside.slot,
                      templates: templatesState.offered,
                    }),
                    aside: aside.slot,
                    history,
                    queued: snap.queue.map((q) => ({ id: q.id, text: q.text, held: q.held })),
                    deleteQueued: (id) => {
                      const text = snap.queue.find((q) => q.id === id)?.text;
                      client.deleteQueued(id);
                      if (text !== undefined) void bridge().plan.unqueued(sessionId, text);
                    },
                    attachments: attachments.attachments,
                    attach: (files) => {
                      setAttachError(null);
                      void attachments.attach(files);
                    },
                    removeAttachment: (id) => {
                      setAttachError(null);
                      attachments.remove(id);
                    },
                    replaceAttachment: (id, file) => {
                      setAttachError(null);
                      void attachments.replace(id, file);
                    },
                    focusSignal,
                    cards: snap.state.cards,
                    answer: (id, answer) => {
                      if ("start" in answer) startProposal(id, answer);
                      else client.send({ type: "answer", id, answer });
                    },
                    subagents: { ...subagents, ...agents.slot, noteSent: snap.state.noteSent },
                    checklist: snap.state.checklist,
                  })}
                </SurfaceLinksContext.Provider>
              </div>

              {beside && (
                <Divider
                  {...stageSize}
                  className="kd-session-splitter"
                  what={agents.what}
                  dir="row"
                  side="after"
                  step={5}
                  unit={shareOfParent}
                />
              )}
              {stageInPage && (
                <div
                  ref={stagePaneRef}
                  {...(showStage ? { className: "kd-session-stage-pane" } : { hidden: true })}
                  tabIndex={-1}
                  data-maximized={maximized || undefined}
                  inert={stage !== undefined && showStarting}
                >
                  {inStage(
                    { stage, making },
                    <StageTools
                      maximized={maximized}
                      onMaximize={toggleMaximized}
                      onClose={() => setStageHidden(true)}
                    />,
                    {
                      ...{ surfaces: heldByStage(surfaceSnap), visible, write: giveClaude },
                      tab: draftTab,
                      ...{ live, send: (message) => sendChat(message, [], false) },
                      stage: surfaceStage,
                    },
                  )}
                </div>
              )}
              {agents.place}
            </Finding.Provider>
            <FindInPage pane={containerRef} open={finding} onOpen={setFinding} />
          </div>
          {terminals.place}

          {overView && <div className="kd-session-starting">{overView}</div>}
        </div>
      </SurfaceWorkersContext.Provider>
    </SourceReviewContext.Provider>
  );
}
