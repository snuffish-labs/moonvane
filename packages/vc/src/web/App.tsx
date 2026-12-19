import type { CardAnswer } from "@kladler/core/protocol";
import {
  type AppHotkey,
  HotkeysProvider,
  matchesKeyboardEvent,
  useAppHotkeys,
  useHotkey,
} from "@tanstack/react-hotkeys";
import {
  createToaster,
  Toast,
  ToastAction,
  ToastClose,
  type Toaster,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/react/toast";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { LiveAnnotation, ScreenState } from "../shared/frame-protocol";
import type { ClientMsg } from "../shared/protocol";
import { type Attachments, useAttachments } from "./chat/attachments";
import { partText } from "./chat/ChatItem";
import { appendQuote, QuoteButton, type QuoteSelection, quoteBlock, useChatSelection } from "./chat/Quote";
import type { ChatSlot, StartingSlot, SubagentSlot } from "./chat-slot";
import { BackToCliDialog } from "./chrome/BackToCliDialog";
import { ContractChip, contractLine } from "./chrome/ContractChip";
import { HandoverPage } from "./chrome/HandoverPage";
import { AppHotkeysRoot, Kbd, OverlayScope, ShortcutsDialog } from "./chrome/Hotkeys";
import { modelLabel, usageLine } from "./chrome/OverflowMenu";
import { PhoneBar, type PhoneTab } from "./chrome/PhoneBar";
import { FINDER_KEY, FINDER_TIMEOUT, SHEET_KEY } from "./chrome/pane-keys";
import { badgeOf, TopBar, UNREACHABLE } from "./chrome/TopBar";
import { BodyLayout } from "./panes/BodyLayout";
import { ComparePane, previousVersion } from "./panes/ComparePane";
import type { ScreenBrowse } from "./panes/ContactStrip";
import { HistoryPanel } from "./panes/HistoryPanel";
import { askerTag, INBOX_KEY, InboxButton } from "./panes/Inbox";
import { LIVE_KEY, LivePane } from "./panes/LivePane";
import { ACCEPT_KEY, type ScreenNav, ScreenPane, type ScreenPaneHandle } from "./panes/ScreenPane";
import { useRailSplit } from "./panes/Splitter";
import { useAttention } from "./state/attention";
import type { ChatConnection } from "./state/chat-connection";
import { type PaneEvent, paneShown } from "./state/pane-view";
import { clearScreenDraft, screenDraftKey } from "./state/screen-draft";
import { openTarget, pad, topicOf, topicsOf } from "./state/screen-topics";
import type { Session } from "./state/session";
import { connectingState, contextLine, diffKey, inboxOrder, type State } from "./state/state";
import { PHONE_QUERY, useMediaQuery } from "./state/useMediaQuery";

/** What the app keeps of the chat: the last reply, for the latest line. */
export type ChatInfo = { latest: string };

/** Starter chips in an empty chat: each puts a skill command in the composer. */
const STARTERS: [string, string][] = [
  ["Redesign a page", "/vc:redesign "],
  ["Map this folder", "/vc:explain "],
  ["Help me debug", "/vc:debug "],
];

/**
 * The chat rail: AG-UI stream store over the session, handed to Klådler's chat column with the draft, images and subagents.
 */
function Rail(props: {
  chatConn: ChatConnection;
  state: State;
  draft: string;
  setDraft: (v: string) => void;
  live: boolean;
  send: (m: ClientMsg) => void;
  sendScreen: () => Promise<void>;
  attachments: Attachments;
  focusSignal: number;
  /** Reports the last assistant reply, for the latest line. */
  onChatInfo?: (info: ChatInfo) => void;
  /** Klådler's chat column, which renders the conversation, the cards and the message box. */
  chat: ChatSlot;
}) {
  const { state, send, onChatInfo } = props;
  const { attachments } = props.attachments;
  const { messages, queue } = useSyncExternalStore(props.chatConn.subscribe, props.chatConn.getSnapshot);
  useEffect(() => {
    const replies = messages.filter((m) => m.role === "assistant");
    const last = replies[replies.length - 1];
    onChatInfo?.({ latest: last ? partText(last).trim() : "" });
  }, [messages, onChatInfo]);
  const working = state.busy && !state.cards.length && !state.screen;
  const stop = () => send({ type: "interrupt" });

  /** The user's sent messages, oldest first, for Arrow Up in the composer. */
  const sent = useMemo(() => {
    const list: string[] = [];
    for (const m of messages) {
      if (m.role !== "user") continue;
      const text = partText(m);
      if (text.trim() && list[list.length - 1] !== text) list.push(text);
    }
    return list;
  }, [messages]);

  const canRewind = props.live && !state.busy;

  const onComposerSend = (text: string) => {
    if (state.screen) return void props.sendScreen();
    const bash = /^\s*!([\s\S]*)$/.exec(text);
    if (bash && !attachments.length) {
      const command = (bash[1] ?? "").trim();
      if (command) {
        send({ type: "bash", command });
        props.setDraft("");
      }
      return;
    }
    const images = props.attachments.take();
    props.chatConn.send(
      text,
      images.map((a) => ({ mimeType: a.mimeType, data: a.data })),
    );
    props.setDraft("");
  };

  const answer = (id: string, answer: CardAnswer) => send({ type: "answer", id, answer });
  const subagents: SubagentSlot = {
    list: state.subagents,
    stop: props.live && state.connected ? (id) => send({ type: "stop-subagent", id }) : undefined,
    note: (id, text, pins) => send({ type: "subagent-note", id, text, pins }),
    noteSent: state.noteSent,
    overlay: (children) => <OverlayScope scope="subagents">{children}</OverlayScope>,
  };

  return (
    <div className="rail">
      {props.chat({
        messages,
        busy: state.busy,
        working,
        // The stream store holds a message sent mid-turn until the turn ends; show it so it doesn't look lost.
        queued: queue.map((q) => ({ id: q.id, text: q.text })),
        live: props.live,
        draft: props.draft,
        setDraft: props.setDraft,
        send: onComposerSend,
        stop,
        rewind: canRewind
          ? (m) => {
              send({ type: "rewind", messageId: m.id });
              props.setDraft(partText(m));
            }
          : undefined,
        commands: state.commands,
        history: sent,
        attachments,
        attach: (files) => void props.attachments.attach(files),
        removeAttachment: props.attachments.remove,
        replaceAttachment: (id, file) => void props.attachments.replace(id, file),
        focusSignal: props.focusSignal,
        starters: STARTERS,
        cards: state.cards,
        answer,
        subagents,
      })}
    </div>
  );
}

/** How long the starting state stays with every check done, so the last one is seen turning green. */
const READY_HOLD_MS = 700;

/**
 * The start's state, with "ready" for a moment after Claude Code is ready on the subscription. Only a start the view
 * watched holds: a page that opens on a running session (its first hello already ready) shows none.
 */
function useStarting(
  start: "starting" | "failed" | null,
  connected: boolean,
  subscribed: boolean,
): "starting" | "failed" | "ready" | null {
  const [seen, setSeen] = useState({ start, connected });
  const [holding, setHolding] = useState(false);
  // Worked out while rendering, so the render that ends the start already shows "ready": no frame without the card.
  if (seen.start !== start || seen.connected !== connected) {
    setSeen({ start, connected });
    setHolding(seen.start === "starting" && seen.connected && start === null && subscribed);
  }
  useEffect(() => {
    if (!holding) return;
    const t = setTimeout(() => setHolding(false), READY_HOLD_MS);
    return () => clearTimeout(t);
  }, [holding]);
  return start ?? (holding ? "ready" : null);
}

/** Keys a screen passes up that belong to Klådler's window, not to the session view. */
const WINDOW_KEYS = ["?", ":", "f"];

/** True inside Klådler's Electron window (`app://`), where main owns alerts/dock badges and desktop chrome. */
export function isEmbeddedInKladler(
  loc: Pick<Location, "protocol"> | undefined = typeof window !== "undefined" ? window.location : undefined,
): boolean {
  return loc?.protocol === "app:";
}

/** Browser tab-title and Notification alerts; mounted only outside Klådler so main's Alerts isn't duplicated. */
function AttentionEffects({ state, ready }: { state: State; ready: boolean }) {
  useAttention(state, ready);
  return null;
}

/**
 * vc's session view. Klådler's renderer hands it the window's `session`, which it opens and owns. Klådler keeps a
 * view per session in the page and shows one: a hidden view (`shown` false) takes no keys and raises no alerts.
 */
export function App({
  session,
  chat,
  starting,
  visible = true,
  backAsked = 0,
  embedded = isEmbeddedInKladler(),
}: {
  session: Session;
  chat: ChatSlot;
  /** Klådler's starting state, over the chat and the pane until Claude Code is ready. */
  starting: StartingSlot;
  visible?: boolean;
  /** How many times Klådler's session menu asked for Back to CLI; each new ask opens its confirmation. */
  backAsked?: number;
  /** True inside Klådler's Electron window, where main owns notifications/title alerts and desktop chrome (no PhoneBar). */
  embedded?: boolean;
}) {
  return (
    <AppHotkeysRoot>
      <AppBody
        session={session}
        chat={chat}
        starting={starting}
        visible={visible}
        backAsked={backAsked}
        embedded={embedded}
      />
    </AppHotkeysRoot>
  );
}

const RAIL_HOTKEY_STEP = 48;
const ERROR_TOAST = "error";
const ARRIVED_TOAST = "screen-arrived";

const DRAFT_KEY = "vc.draft.";

function loadDraft(threadId: string): string {
  try {
    return sessionStorage.getItem(DRAFT_KEY + threadId) ?? "";
  } catch {
    return "";
  }
}

function saveDraft(threadId: string, text: string): void {
  try {
    if (text) sessionStorage.setItem(DRAFT_KEY + threadId, text);
    else sessionStorage.removeItem(DRAFT_KEY + threadId);
  } catch {
    // storage full or blocked: the draft just doesn't survive a reload
  }
}

const noop = () => undefined;

function stageBannerText(state: State, connecting: ReturnType<typeof useStarting>, badgeText: string): string | null {
  if (connecting) return null;
  if (state.stopped) return badgeText;
  if (!state.connected) return state.unreachable ? `Reconnecting… ${UNREACHABLE}` : "Reconnecting…";
  return state.auth === "failed" ? badgeText : null;
}

function isWindowForwardKey(e: KeyboardEvent): boolean {
  return WINDOW_KEYS.includes(e.key) && !e.metaKey && !e.ctrlKey && !(e.altKey && e.key === "f");
}

function LatestReplyCard({
  busy,
  hasScreen,
  navIndex,
  text,
  onHide,
  onOpenChat,
}: {
  busy: boolean;
  hasScreen: boolean;
  navIndex: number | undefined;
  text: string;
  onHide: () => void;
  onOpenChat: () => void;
}) {
  const who = busy
    ? "Claude · working…"
    : hasScreen && navIndex !== undefined
      ? `Claude · waiting on screen ${pad(navIndex)}`
      : "Claude";
  return (
    <aside className="latest-line" aria-label="Claude's last reply">
      <div className="latest-who">
        <span>{who}</span>
        <button type="button" className="latest-x" aria-label="Hide until the next turn" onClick={onHide}>
          ✕
        </button>
      </div>
      <p className="latest-text">{text.replace(/[*`]/g, "")}</p>
      <button type="button" className="latest-open" onClick={onOpenChat}>
        Open chat ›
      </button>
    </aside>
  );
}

function EmptyStagePane({
  phone,
  state,
  contractChip,
  onLive,
  onResume,
  onNew,
  onStepBack,
}: {
  phone: boolean;
  state: State;
  contractChip: React.ReactNode;
  onLive: () => void;
  onResume: () => void;
  onNew: () => void;
  onStepBack: () => void;
}) {
  return (
    <div className="pane">
      {!phone && (
        <div className="pane-h pane-toolbar">
          <span className="pane-title">No screen yet</span>
          <span className="row pane-actions tools">
            {!state.stopped && (
              <button
                type="button"
                className="mode-off"
                title="Your running app, to use and leave notes on"
                onClick={onLive}
              >
                ● Live
                <Kbd hotkey={LIVE_KEY} />
              </button>
            )}
          </span>
          {contractChip}
        </div>
      )}
      <div className="pane-empty">
        {state.stopped ? "This session has stopped." : "Screens Claude shows appear here."}
        {!state.stopped && state.screens.length === 0 && (
          <span className="first-visit">
            Pick, comment or draw on them, then Send. Claude builds from what you send.
          </span>
        )}
        {state.stopped && state.resumable && (
          <div className="resume-actions">
            <button type="button" className="btn-blue" onClick={onResume}>
              Resume session
            </button>
            <button type="button" className="btn-ghost step-back" onClick={onNew}>
              New session
            </button>
          </div>
        )}
        {state.screens.length > 0 && (
          <button type="button" className="btn-ghost step-back" onClick={onStepBack}>
            ‹ Step back to the last screen
          </button>
        )}
        {!state.stopped && (
          <button
            type="button"
            className="btn-ghost step-back"
            title="Use your running app here and leave notes on it"
            onClick={onLive}
          >
            ● Open your app live
            <Kbd hotkey={LIVE_KEY} />
          </button>
        )}
      </div>
    </div>
  );
}

function optionalPhoneBarFields(opts: {
  previewed: State["screens"][number] | null;
  nav: ScreenNav | undefined;
  state: State;
  exportSession: (() => void) | undefined;
  openHistory: () => void;
  onBack: () => void;
}) {
  const { previewed, nav, state, exportSession, openHistory, onBack } = opts;
  const contract = state.contract ? contractLine(state.contract) : undefined;
  const model = state.settings && state.threadId ? modelLabel(state.settings) : undefined;
  const usage = state.threadId ? usageLine(state.usage) : undefined;
  return {
    ...(!previewed && nav ? { screenAt: { index: nav.index, total: nav.total } } : {}),
    ...(contract !== undefined ? { contract } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(exportSession ? { onExport: exportSession } : {}),
    ...(state.exported?.pending !== undefined ? { exporting: state.exported.pending } : {}),
    ...(state.threadId ? { onHistory: openHistory } : {}),
    ...(!state.handover ? { onBack } : {}),
    ...(state.context?.returnTo !== undefined ? { returnTo: state.context.returnTo } : {}),
  };
}

function AppTopChrome({
  phone,
  tab,
  setTab,
  previewed,
  nav,
  state,
  connecting,
  exportSession,
  exportNote,
  openHistory,
  onBack,
  onShortcuts,
}: {
  phone: boolean;
  tab: PhoneTab;
  setTab: (t: PhoneTab) => void;
  previewed: State["screens"][number] | null;
  nav: ScreenNav | undefined;
  state: State;
  connecting: ReturnType<typeof useStarting>;
  exportSession: (() => void) | undefined;
  exportNote: string | undefined;
  openHistory: () => void;
  onBack: () => void;
  onShortcuts: () => void;
}) {
  if (phone) {
    return (
      <PhoneBar
        tab={tab}
        onTab={setTab}
        contextPercent={state.threadId ? (state.usage.context?.percent ?? null) : null}
        connected={state.connected}
        unreachable={state.unreachable}
        stopped={state.stopped}
        full={!state.handover && !connecting}
        badge={badgeOf(state.stopped, state.auth)}
        backDisabled={state.stopped}
        {...optionalPhoneBarFields({ previewed, nav, state, exportSession, openHistory, onBack })}
      />
    );
  }
  if (!state.handover) return null;
  return (
    <TopBar
      context={contextLine(state.context, state.handover)}
      auth={state.auth}
      stopped={state.stopped}
      starting={Boolean(connecting)}
      connected={state.connected}
      unreachable={state.unreachable}
      onShortcuts={onShortcuts}
      {...(exportSession ? { onExport: exportSession } : {})}
      {...(state.exported?.pending !== undefined ? { exporting: state.exported.pending } : {})}
      {...(exportNote !== undefined ? { exportNote } : {})}
    />
  );
}

function AppOverlays({
  connecting,
  starting,
  state,
  quote,
  insertQuote,
  dismissQuote,
  confirming,
  setConfirming,
  goBack,
  showShortcuts,
  setShowShortcuts,
  historyOpen,
  setHistoryOpen,
  historyRecord,
  dispatch,
  send,
  toaster,
}: {
  connecting: ReturnType<typeof useStarting>;
  starting: StartingSlot;
  state: State;
  quote: QuoteSelection | null;
  insertQuote: () => void;
  dismissQuote: () => void;
  confirming: boolean;
  setConfirming: (v: boolean) => void;
  goBack: () => Promise<void>;
  showShortcuts: boolean;
  setShowShortcuts: (v: boolean) => void;
  historyOpen: boolean;
  setHistoryOpen: (v: boolean) => void;
  historyRecord: string | null;
  dispatch: Session["dispatch"];
  send: Session["send"];
  toaster: Toaster<ReactNode>;
}) {
  return (
    <>
      {connecting && (
        // App makes the page under it inert, so the starting state also takes no clicks, focus or keys.
        <div
          className="connecting"
          role="dialog"
          aria-modal="true"
          aria-label={connecting === "failed" ? "Claude Code didn't start" : "Starting Claude Code"}
        >
          {starting({
            failed: connecting === "failed",
            connected: state.hellos > 0,
            projectSettings: state.projectSettings,
            ready: connecting === "ready",
            context: contextLine(state.context, state.handover),
            error: state.authError,
            sessionKey: state.threadId,
          })}
        </div>
      )}
      {quote && !state.handover && <QuoteButton at={quote} onQuote={insertQuote} onDismiss={dismissQuote} />}
      {confirming && !state.handover && (
        <BackToCliDialog
          cards={state.cards}
          screenFile={state.screen?.file ?? null}
          {...(state.context?.returnTo !== undefined ? { returnTo: state.context.returnTo } : {})}
          onStay={() => setConfirming(false)}
          onGo={() => void goBack()}
        />
      )}
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      {historyOpen && !state.handover && (
        <HistoryPanel
          sessions={state.sessions?.list ?? null}
          current={state.sessions?.current ?? state.context?.sessionId ?? null}
          currentCwd={state.context?.cwd ?? null}
          preview={state.preview}
          previewError={
            state.previewRequest?.error
              ? { sessionId: state.previewRequest.sessionId, message: state.previewRequest.error }
              : null
          }
          matches={state.sessionMatches}
          onPreview={(sessionId) => {
            dispatch({ type: "preview-requested", sessionId });
            send({ type: "preview-session", sessionId });
          }}
          onSearch={(query) => send({ type: "search-sessions", query })}
          onContinue={(sessionId) => send({ type: "switch-session", sessionId })}
          onNew={() => send({ type: "new-session" })}
          onClose={() => setHistoryOpen(false)}
          records={state.records}
          record={state.record}
          onListRecords={() => send({ type: "list-records" })}
          onOpenRecord={(id) => send({ type: "open-record", id })}
          openRecord={historyRecord}
        />
      )}
      <ToastRegion toaster={toaster} side="bottom" align="end" aria-label="Notifications">
        {(item) => (
          <Toast>
            <ToastTitle />
            {item.action && <ToastAction data-variant="solid" />}
            {item.type === "error" && <ToastClose aria-label="Dismiss" />}
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}

function runViewFrameKey(e: KeyboardEvent, views: [AppHotkey, () => void, boolean][]): void {
  for (const [h, run, on] of views) {
    // Sequences (G G) are left out: a chord at a time is all the frame passes.
    if (on && typeof h.hotkey === "string" && matchesKeyboardEvent(e, h.hotkey)) {
      run();
      return;
    }
  }
}

function useAppHotkeysWiring(opts: {
  inApp: boolean;
  visible: boolean;
  live: boolean;
  phone: boolean;
  stage: boolean;
  maximized: boolean;
  sheetOpen: boolean;
  screenView: boolean;
  liveOpen: boolean;
  inCompare: boolean;
  state: State;
  focusChat: () => void;
  send: Session["send"];
  scrollChat: (top: boolean) => void;
  sendActivePane: () => void;
  stepScreen: (d: -1 | 1) => void;
  resizeRail: (delta: number) => void;
  setMaximized: React.Dispatch<React.SetStateAction<boolean>>;
  toPane: (event: PaneEvent) => void;
  setConfirming: (v: boolean) => void;
  setShowShortcuts: React.Dispatch<React.SetStateAction<boolean>>;
  showShortcuts: boolean;
  confirming: boolean;
  setLiveOpen: (open: boolean | "toggle") => void;
  setInboxOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toggleSheet: () => void;
}) {
  const hotkeys = useAppHotkeys();
  const { inApp, visible, live, phone, stage, maximized, sheetOpen, screenView, liveOpen, inCompare, state } = opts;
  useHotkey(hotkeys["chat.focus"], opts.focusChat, { enabled: inApp && live && Boolean(state.threadId) });
  useHotkey(hotkeys["chat.stop"], () => opts.send({ type: "interrupt" }), { enabled: inApp && state.busy });
  useHotkey(hotkeys["chat.top"], () => opts.scrollChat(true), { enabled: inApp });
  useHotkey(hotkeys["chat.end"], () => opts.scrollChat(false), { enabled: inApp });
  useHotkey(hotkeys["screen.send"], opts.sendActivePane, {
    enabled: inApp && live && (liveOpen || inCompare || Boolean(state.screen)),
  });
  useHotkey(hotkeys["screen.back"], () => opts.stepScreen(-1), { enabled: inApp && state.screens.length > 0 });
  useHotkey(hotkeys["screen.forward"], () => opts.stepScreen(1), { enabled: inApp && state.screens.length > 0 });
  useHotkey(hotkeys["screen.back.arrow"], () => opts.stepScreen(-1), { enabled: inApp && state.screens.length > 0 });
  useHotkey(hotkeys["screen.forward.arrow"], () => opts.stepScreen(1), { enabled: inApp && state.screens.length > 0 });
  useHotkey(hotkeys["layout.narrower"], () => opts.resizeRail(-RAIL_HOTKEY_STEP), {
    enabled: inApp && !phone && stage,
  });
  useHotkey(hotkeys["layout.wider"], () => opts.resizeRail(RAIL_HOTKEY_STEP), { enabled: inApp && !phone && stage });
  useHotkey(hotkeys["layout.maximize"], () => opts.setMaximized((m) => !m), { enabled: inApp && !phone && stage });
  // Escape closes what is on top: a popup (the finder, the version fan) closes itself, then the sheet, then maximize.
  useHotkey(
    "Escape",
    (e) => {
      if (e.target instanceof Element && e.target.closest("[popover]")) return;
      if (sheetOpen && screenView) opts.toPane({ type: "close-sheet" });
      else opts.setMaximized(false);
    },
    { enabled: inApp && (maximized || (sheetOpen && screenView)), preventDefault: false },
  );
  useHotkey(hotkeys["app.back"], () => opts.setConfirming(true), {
    enabled: visible && !state.handover && !state.stopped,
  });
  // Session shortcut rebinding dialog (⌘/ or Ctrl+/); `?` remains Klådler's window shortcuts sheet.
  useHotkey("Mod+/", () => opts.setShowShortcuts((open) => !open), { enabled: inApp });
  useHotkey(
    hotkeys["field.leave"],
    () => {
      const el = document.activeElement;
      if (el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
        el.blur();
    },
    { enabled: visible },
  );

  const handlePaneFrameKey = (e: KeyboardEvent): boolean => {
    if (matchesKeyboardEvent(e, LIVE_KEY)) {
      opts.setLiveOpen("toggle");
      return true;
    }
    if (state.inbox.length >= 2 && !liveOpen && matchesKeyboardEvent(e, INBOX_KEY)) {
      opts.setInboxOpen((o) => !o);
      return true;
    }
    if (screenView && matchesKeyboardEvent(e, SHEET_KEY)) {
      opts.toggleSheet();
      return true;
    }
    return false;
  };

  /**
   * A key pressed while the screen frame has focus. Screens are untrusted pages, so only view hotkeys
   * act on it: never Send, Stop, the composer or Back to CLI. The frame never passes Ctrl or Cmd keys.
   */
  return (e: KeyboardEvent) => {
    if (!inApp || opts.showShortcuts || opts.confirming) return;
    if (e.key === "Escape") {
      if (maximized) opts.setMaximized(false);
      return;
    }
    // Klådler's own single keys listen on the page's window (? the shortcuts sheet, : the command line, f hints;
    // decision 0016): hand them the key the frame passed up, so they work with focus in a screen too.
    // Option may print ? or : (Swerty puts them on the Option layer), so only f, a letter, refuses it.
    if (isWindowForwardKey(e)) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, shiftKey: e.shiftKey }));
      return;
    }
    if (handlePaneFrameKey(e)) return;
    runViewFrameKey(e, [
      [hotkeys["layout.maximize"], () => opts.setMaximized((m) => !m), !phone],
      [hotkeys["screen.back"], () => opts.stepScreen(-1), state.screens.length > 0],
      [hotkeys["screen.forward"], () => opts.stepScreen(1), state.screens.length > 0],
      [hotkeys["screen.back.arrow"], () => opts.stepScreen(-1), state.screens.length > 0],
      [hotkeys["screen.forward.arrow"], () => opts.stepScreen(1), state.screens.length > 0],
    ]);
  };
}

function useSessionDrafts(state: State, draft: string, setDraft: React.Dispatch<React.SetStateAction<string>>) {
  // The composer's text survives a reload: kept per session in this tab's sessionStorage.
  const draftThread = useRef("");
  useEffect(() => {
    if (!state.threadId || state.threadId === draftThread.current) return;
    const first = draftThread.current === "";
    draftThread.current = state.threadId;
    const saved = loadDraft(state.threadId);
    setDraft((d) => (first && d ? d : saved));
  }, [state.threadId, setDraft]);
  useEffect(() => {
    if (draftThread.current) saveDraft(draftThread.current, draft);
  }, [draft]);

  // A screen that stops waiting (sent, superseded, cancelled) has no picks left to save. One still in the
  // inbox keeps its draft while another is in view, so the user can come back to it.
  const waitingDrafts = useRef(new Map<string, string>());
  useEffect(() => {
    const now = new Map(
      state.threadId ? state.inbox.map((c) => [c.id, screenDraftKey(state.threadId, c.file)] as const) : [],
    );
    for (const [id, key] of waitingDrafts.current) if (!now.has(id)) clearScreenDraft(key);
    waitingDrafts.current = now;
  }, [state.inbox, state.threadId]);
}

function useSessionToasts(
  state: State,
  pane: React.RefObject<ScreenPaneHandle | null>,
  dispatch: Session["dispatch"],
  toaster: Toaster<ReactNode>,
) {
  /** A screen that arrived while another was open: it opens unless the user is mid-edit; then a toast names it. */
  const arrivedId = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read state through the arrival only; a later inbox change must not re-run this.
  useEffect(() => {
    const a = state.arrived;
    if (!a) return;
    const card = state.inbox.find((c) => c.id === a.id);
    if (!card) return;
    if (!pane.current?.dirty()) {
      dispatch({ type: "view-screen", id: a.id });
      return;
    }
    arrivedId.current = a.id;
    toaster.info(`${card.file} from ${askerTag(card.asker)} waits in the Inbox.`, {
      id: ARRIVED_TOAST,
      duration: 6000,
      action: { label: "Open", onAction: () => dispatch({ type: "view-screen", id: a.id }) },
      onDismiss: () => {
        if (arrivedId.current === a.id) arrivedId.current = null;
      },
    });
  }, [state.arrived]);
  // The toast goes when its screen is gone from the inbox or is already in view.
  useEffect(() => {
    const id = arrivedId.current;
    if (id && (!state.inbox.some((c) => c.id === id) || state.screen?.id === id)) toaster.dismiss(ARRIVED_TOAST);
  }, [state.inbox, state.screen?.id, toaster]);
  // One error toast, replaced by id. It stays until the user closes it (or the error clears).
  useEffect(() => {
    if (!state.error) return void toaster.dismiss(ERROR_TOAST);
    toaster.error(state.error, {
      id: ERROR_TOAST,
      duration: Infinity,
      onDismiss: () => dispatch({ type: "dismiss-error" }),
    });
  }, [state.error, toaster, dispatch]);
}

function useMaximizeGuards(state: State, setMaximized: (v: boolean) => void, setLatestHidden: (v: boolean) => void) {
  // The chat stays beside a new screen (the *Review a screen* board); it opens again when a turn ends with no screen. A click on Chat (or the key) wins.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !state.busy && !state.screen) setMaximized(false);
    wasBusy.current = state.busy;
  }, [state.busy, state.screen, setMaximized]);
  // A question or permission card blocks Claude until it is answered, and it lives in the chat: open the drawer.
  const cardCount = state.cards.length;
  const seenCards = useRef(0);
  useEffect(() => {
    if (cardCount > seenCards.current) setMaximized(false);
    seenCards.current = cardCount;
  }, [cardCount, setMaximized]);
  useEffect(() => {
    if (state.busy) setLatestHidden(false);
  }, [state.busy, setLatestHidden]);
}

function buildScreenNav(
  shownTopic: ReturnType<typeof topicOf>,
  topicsLength: number,
  stepScreen: (d: -1 | 1) => void,
  browse: ScreenBrowse,
): ScreenNav | undefined {
  if (!shownTopic) return undefined;
  return {
    index: shownTopic.topic.number,
    total: topicsLength,
    ...(shownTopic.topic.number > 1 ? { onBack: () => stepScreen(-1) } : {}),
    ...(shownTopic.topic.number < topicsLength ? { onForward: () => stepScreen(1) } : {}),
    browse,
  };
}

function findCompareScreens(screens: State["screens"], pair: State["pane"]["compare"]) {
  if (!pair) return { before: undefined, after: undefined };
  return {
    before: screens.find((s) => s.id === pair.before),
    after: screens.find((s) => s.id === pair.after),
  };
}

function useStageView(state: State, dispatch: Session["dispatch"], phone: boolean, maximizedWish: boolean) {
  // What the pane shows lives in the reducer (`state.pane`, pane-view.ts): a new screen, open_live
  // and a new session move it there, so no effect here resets it.
  const active = state.screen ?? state.sentScreen;
  const paneView = state.pane;
  const toPane = (event: PaneEvent) => dispatch({ type: "pane", event });
  const { viewing, live: liveOpen, strip: stripOpen, sheet: sheetOpen, finder: finderOpen } = paneView;
  const setLiveOpen = (open: boolean | "toggle") => toPane({ type: "live", open });
  const viewingScreen = viewing ? state.screens.find((s) => s.id === viewing) : undefined;
  const previewed = viewingScreen && viewingScreen.id !== active?.id ? viewingScreen : null;
  const shown = previewed ?? active;
  const topics = useMemo(() => topicsOf(state.screens), [state.screens]);
  const shownTopic = topicOf(topics, shown?.id);

  /** Opens a screen from the steps, strip, sheet or finder: one in the inbox to answer, any other read-only. */
  const openScreen = (id: string) => {
    const inInbox = state.inbox.some((c) => c.id === id);
    if (inInbox) dispatch({ type: "view-screen", id });
    toPane({ type: "view", id: id === active?.id || inInbox ? null : id });
  };
  const stepScreen = (d: -1 | 1) => {
    // From the empty pane, back goes to the last topic.
    const to = (shownTopic ? shownTopic.topic.number - 1 : topics.length) + d;
    const targetTopic = topics[to];
    if (!targetTopic) return;
    openScreen(openTarget(targetTopic, state.inbox).id);
  };
  const showSheet = (open: boolean) => toPane({ type: "sheet", open });
  const toggleSheet = () => showSheet(!sheetOpen);
  const compareFrom = shown ? previousVersion(state.screens, shown) : null;
  const setComparing = (pair: { before: string; after: string } | null) => toPane({ type: "compare", pair });
  const openCompare =
    shown && compareFrom ? () => setComparing({ before: compareFrom.id, after: shown.id }) : undefined;
  const { before: compareBefore, after: compareAfter } = findCompareScreens(state.screens, paneView.compare);
  const view = paneShown(paneView, { compare: Boolean(compareBefore && compareAfter), screen: Boolean(shown) });
  const inCompare = view === "compare";
  // The stage shows only with something on it: a screen, Live, Compare, or a stopped session's Resume.
  // Until then the chat has the whole width (issue 271). The phone's tabs keep it a tap away instead.
  const stage = phone || view !== null || state.screens.length > 0 || state.stopped;
  const maximized = maximizedWish && !phone && stage;
  const browse: ScreenBrowse = {
    topics,
    inbox: state.inbox,
    stripOpen,
    sheetOpen,
    finderOpen,
    onStrip: (open) => toPane({ type: "strip", open }),
    onSheet: showSheet,
    onFinder: (open) => toPane({ type: "finder", open }),
    onOpen: (id) => {
      openScreen(id);
      toPane({ type: "opened" });
    },
  };
  const nav = buildScreenNav(shownTopic, topics.length, stepScreen, browse);
  return {
    active,
    toPane,
    liveOpen,
    setLiveOpen,
    previewed,
    stepScreen,
    sheetOpen,
    toggleSheet,
    setComparing,
    openCompare,
    compareBefore,
    compareAfter,
    inCompare,
    stage,
    maximized,
    nav,
    screenView: view === "screen",
  };
}

type StagePanesProps = {
  state: State;
  dispatch: Session["dispatch"];
  send: Session["send"];
  paneRef: React.RefObject<ScreenPaneHandle | null>;
  inApp: boolean;
  live: boolean;
  phone: boolean;
  stage: boolean;
  maximized: boolean;
  toggleMax: (() => void) | undefined;
  active: State["screens"][number] | null;
  previewed: State["screens"][number] | null;
  nav: ScreenNav | undefined;
  screenView: boolean;
  liveOpen: boolean;
  inCompare: boolean;
  compareBefore: State["screens"][number] | undefined;
  compareAfter: State["screens"][number] | undefined;
  openCompare: (() => void) | undefined;
  setComparing: (pair: { before: string; after: string } | null) => void;
  setLiveOpen: (open: boolean | "toggle") => void;
  toPane: (event: PaneEvent) => void;
  toggleSheet: () => void;
  stepScreen: (d: -1 | 1) => void;
  onFrameKey: (e: KeyboardEvent) => void;
  onScreenEvent: (event: unknown) => void;
  onScreenSelection: (q: QuoteSelection | null) => void;
  sendScreen: () => Promise<void>;
  acceptScreen: () => Promise<void>;
  sendLive: (annotations: LiveAnnotation[], note: string) => void;
  sendCompare: (before: string, after: string, result: ScreenState, note: string) => void;
  liveSend: React.RefObject<(() => void) | null>;
  compareSend: React.RefObject<(() => void) | null>;
  contractChip: React.ReactNode;
  exportButton: React.ReactNode;
  inboxItems: State["inbox"];
  inboxOpen: boolean;
  setInboxOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openRecord: (id: string) => void;
};

function ActiveScreenSlot({ props }: { props: StagePanesProps }) {
  const { state, dispatch, active, previewed, nav, live, liveOpen, inCompare, openCompare, toggleMax, contractChip } =
    props;
  if (!active) return null;
  const draftKey =
    state.screen?.id === active.id && state.threadId ? screenDraftKey(state.threadId, active.file) : undefined;
  const inbox =
    state.inbox.length >= 2 ? (
      <InboxButton
        items={props.inboxItems}
        current={state.screen?.id ?? null}
        open={props.inboxOpen}
        onToggle={props.setInboxOpen}
        onPick={(id) => dispatch({ type: "view-screen", id })}
      />
    ) : undefined;
  return (
    // The same element for a waiting and a sent screen, so the frame stays loaded after Send.
    // Hidden, not unmounted, while an earlier screen is previewed: the picks so far survive.
    <ScreenPane
      ref={props.paneRef}
      screen={active}
      sent={state.screen ? null : { busy: state.busy }}
      disabled={!live}
      onSend={() => void props.sendScreen()}
      onEvent={props.onScreenEvent}
      onSelection={props.onScreenSelection}
      {...(!previewed && nav ? { nav } : {})}
      hidden={previewed !== null || inCompare || liveOpen}
      {...(openCompare ? { onCompare: openCompare } : {})}
      onLive={() => props.setLiveOpen(true)}
      {...(toggleMax ? { onMaximize: toggleMax } : {})}
      onFrameKey={props.onFrameKey}
      maximized={props.maximized}
      {...(contractChip !== undefined ? { contract: contractChip } : {})}
      exportButton={props.exportButton}
      offline={!state.connected}
      {...(draftKey !== undefined ? { draftKey } : {})}
      {...(state.screen ? { onAccept: () => void props.acceptScreen() } : {})}
      {...(inbox !== undefined ? { inbox } : {})}
    />
  );
}

function CompareAndLiveSlots({ props, exitLabel }: { props: StagePanesProps; exitLabel: string }) {
  const { state, dispatch, send, live, liveOpen, inCompare, compareBefore, compareAfter, toggleMax } = props;
  const compareDiff =
    compareBefore && compareAfter ? state.diffs[diffKey(compareBefore.id, compareAfter.id)] : undefined;
  return (
    <>
      {inCompare && compareBefore && compareAfter && (
        <ComparePane
          screens={state.screens}
          before={compareBefore}
          after={compareAfter}
          onChange={(before, after) => props.setComparing({ before, after })}
          onExit={() => props.setComparing(null)}
          {...(compareDiff !== undefined ? { diff: compareDiff } : {})}
          onDiff={(width) => {
            dispatch({ type: "diff-requested", before: compareBefore.id, after: compareAfter.id });
            send({ type: "diff-screens", before: compareBefore.id, after: compareAfter.id, width });
          }}
          exitLabel={exitLabel}
          onSend={(result, note) => props.sendCompare(compareBefore.id, compareAfter.id, result, note)}
          sentSignal={state.compareSent}
          disabled={!live || !state.connected}
          sendRef={props.compareSend}
        />
      )}
      {liveOpen && (
        <LivePane
          live={state.live}
          onOpen={(url) => send({ type: "open-live", url })}
          onCloseApp={() => send({ type: "close-live" })}
          onExit={() => props.setLiveOpen(false)}
          exitLabel={exitLabel}
          onSend={props.sendLive}
          sentSignal={state.liveSent}
          disabled={!live || !state.connected}
          sendRef={props.liveSend}
          onFrameKey={props.onFrameKey}
          {...(toggleMax ? { onMaximize: toggleMax } : {})}
          maximized={props.maximized}
          {...(state.connected
            ? { onWhy: (pick, load, source) => send({ type: "live-why", pick, load, ...(source ? { source } : {}) }) }
            : {})}
          why={state.liveWhy}
          onOpenRecord={props.openRecord}
        />
      )}
    </>
  );
}

function PreviewScreenSlot({ props }: { props: StagePanesProps }) {
  const { active, previewed, nav, liveOpen, inCompare, openCompare, toggleMax, contractChip } = props;
  if (!previewed || inCompare || liveOpen) return null;
  return (
    <ScreenPane
      key={previewed.id}
      {...(openCompare ? { onCompare: openCompare } : {})}
      onLive={() => props.setLiveOpen(true)}
      {...(toggleMax ? { onMaximize: toggleMax } : {})}
      onFrameKey={props.onFrameKey}
      maximized={props.maximized}
      screen={previewed}
      {...(contractChip !== undefined ? { contract: contractChip } : {})}
      disabled
      onSend={noop}
      onEvent={noop}
      onSelection={props.onScreenSelection}
      {...(nav ? { nav } : {})}
      preview={{
        onExit: () => props.toPane({ type: "view", id: null }),
        exitLabel: active ? "Back to the current screen" : "Close",
      }}
    />
  );
}

function StagePanes(props: StagePanesProps) {
  const { state, send, active, previewed, nav, live, liveOpen, inCompare, contractChip } = props;
  const exitLabel = previewed ? "Back to the earlier screen" : active ? "Back to the current screen" : "Close";
  const onScreenIdle = !liveOpen && !inCompare && !previewed;

  return (
    <>
      <HotkeysProvider scope="pane">
        <PaneHotkeys
          enabled={props.inApp && !state.stopped}
          onLive={() => props.setLiveOpen("toggle")}
          {...(state.screen && live && onScreenIdle ? { onAccept: () => void props.acceptScreen() } : {})}
          {...(state.inbox.length >= 2 && onScreenIdle ? { onInbox: () => props.setInboxOpen((o) => !o) } : {})}
          {...(props.screenView && nav
            ? { onSheet: props.toggleSheet, onFinder: () => props.toPane({ type: "finder", open: "toggle" }) }
            : {})}
        />
      </HotkeysProvider>
      <ActiveScreenSlot props={props} />
      <CompareAndLiveSlots props={props} exitLabel={exitLabel} />
      <PreviewScreenSlot props={props} />
      {props.stage && !active && !previewed && !liveOpen && (
        <EmptyStagePane
          phone={props.phone}
          state={state}
          contractChip={contractChip}
          onLive={() => props.setLiveOpen(true)}
          onResume={() => send({ type: "resume-session" })}
          onNew={() => send({ type: "new-session" })}
          onStepBack={() => props.stepScreen(-1)}
        />
      )}
    </>
  );
}

function useScreenSubmission(
  state: State,
  pane: React.RefObject<ScreenPaneHandle | null>,
  draft: string,
  setDraft: React.Dispatch<React.SetStateAction<string>>,
  attachments: Attachments,
  send: Session["send"],
  setConfirming: (v: boolean) => void,
) {
  /** What every Send carries besides its picks: the pane's note, then any composer text, and the pasted images. Empties the composer. */
  const takeMessage = (note: string) => {
    const message = [note, draft.trim()].filter(Boolean).join("\n\n");
    const images = attachments.take().map(({ mimeType, data }) => ({ mimeType, data }));
    setDraft("");
    return { message, ...(images.length ? { images } : {}) };
  };

  /** A screen Send is waiting for the frame's picks: a second click, Enter or hotkey before they land sends nothing. */
  const screenSending = useRef(false);
  /** Send to Claude: the frame's picks; the message is the footer's note, then any composer text. */
  const sendScreen = async () => {
    const screen = state.screen;
    if (!screen || !pane.current || screenSending.current) return;
    screenSending.current = true;
    try {
      const note = pane.current.note();
      const verdict = pane.current.verdict();
      const { combined, ...picks } = await pane.current.collect();
      const { message, ...images } = takeMessage(note);
      send({
        type: "screen-submit",
        id: screen.id,
        result: { ...picks, message, ...(verdict !== "decide" ? { verdict } : {}) },
        ...images,
        ...(combined ? { combined } : {}),
      });
    } finally {
      screenSending.current = false;
    }
  };

  /** Accept recommended: the frame picks the recommendation; it goes to Claude with the note, like Send. */
  const acceptScreen = async () => {
    const screen = state.screen;
    if (!screen || !pane.current) return;
    const got = await pane.current.accept();
    if (!got) return;
    const { combined: _combined, ...picks } = got;
    const { message, ...images } = takeMessage(pane.current.note());
    send({ type: "screen-submit", id: screen.id, result: { ...picks, message }, ...images });
  };

  /** Send to Claude from the Live pane: its notes and note, then any composer text and pasted images. */
  const liveSend = useRef<(() => void) | null>(null);
  const sendLive = (annotations: LiveAnnotation[], note: string) =>
    send({ type: "live-submit", annotations, ...takeMessage(note) });

  /** Send to Claude from the compare view: notes on the newer screen, then any composer text and images. */
  const compareSend = useRef<(() => void) | null>(null);
  const sendCompare = (before: string, after: string, result: ScreenState, note: string) =>
    send({ type: "compare-submit", before, after, result, ...takeMessage(note) });

  const goBack = async () => {
    setConfirming(false);
    if (state.screen && pane.current) {
      const { combined: _combined, ...picks } = await pane.current.collect();
      send({ type: "screen-event", id: state.screen.id, event: { type: "left-for-cli", ...picks } });
    }
    send({ type: "back-to-cli" });
  };

  return { sendScreen, acceptScreen, liveSend, sendLive, compareSend, sendCompare, goBack };
}

function exportNoteOf(exported: State["exported"]): string | undefined {
  if (exported?.error) return `Export failed: ${exported.error}`;
  if (exported?.path) return `Downloaded; also saved at ${exported.path}`;
  return undefined;
}

function StageStrip({ contractChip, onLive }: { contractChip: React.ReactNode; onLive: () => void }) {
  return (
    <div className="stage-strip pane-h">
      <span className="pane-title">No screen yet</span>
      <span className="row pane-actions">
        {contractChip}
        <button
          type="button"
          className="mode-off"
          title="Use your running app here and leave notes on it"
          onClick={onLive}
        >
          ● Open your app live
          <Kbd hotkey={LIVE_KEY} />
        </button>
      </span>
    </div>
  );
}

function ExportButton({
  exported,
  exportNote,
  onExport,
}: {
  exported: State["exported"];
  exportNote: string | undefined;
  onExport: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      className="mode-off"
      onClick={onExport}
      disabled={exported?.pending}
      title={exportNote ?? "Save every screen, your picks, comments, scores and contracts as one HTML file to share"}
    >
      {exported?.pending ? "⇩ Exporting…" : "⇩ Export"}
    </button>
  );
}

function useQuoteState(
  root: React.RefObject<HTMLDivElement | null>,
  setDraft: React.Dispatch<React.SetStateAction<string>>,
  focusChat: () => void,
) {
  const [quote, setQuote] = useState<QuoteSelection | null>(null);
  const chatRoot = useCallback(() => root.current?.querySelector(".rail .chat, .rail .kd-chat") ?? null, [root]);
  const onChatSelection = useCallback(
    (q: QuoteSelection | null) => setQuote((prev) => q ?? (prev?.source === "chat" ? null : prev)),
    [],
  );
  const onScreenSelection = useCallback(
    (q: QuoteSelection | null) => setQuote((prev) => q ?? (prev?.source === "screen" ? null : prev)),
    [],
  );
  const dismissQuote = useCallback(() => setQuote(null), []);
  useChatSelection(chatRoot, onChatSelection);
  const insertQuote = () => {
    if (!quote) return;
    setDraft((d) => appendQuote(d, quoteBlock(quote.text, quote.file)));
    setQuote(null);
    document.getSelection()?.removeAllRanges();
    focusChat();
  };
  return { quote, chatRoot, onScreenSelection, dismissQuote, insertQuote };
}

function AppBody({
  session,
  chat,
  starting,
  visible,
  backAsked,
  embedded,
}: {
  session: Session;
  chat: ChatSlot;
  starting: StartingSlot;
  visible: boolean;
  backAsked: number;
  embedded: boolean;
}) {
  const { state, chat: chatConn } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { dispatch, send } = session;
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const split = useRailSplit();
  const [toaster] = useState(() => createToaster());
  useEffect(() => () => toaster.dismiss(), [toaster]);
  const pane = useRef<ScreenPaneHandle>(null);

  useSessionDrafts(state, draft, setDraft);
  useSessionToasts(state, pane, dispatch, toaster);
  const [inboxOpen, setInboxOpen] = useState(false);
  const inboxItems = useMemo(() => inboxOrder(state.inbox), [state.inbox]);

  const [historyOpen, setHistoryOpen] = useState(false);
  /** The record the History panel opens on (Decisions tab), from the Live pane's "why" card. */
  const [historyRecord, setHistoryRecord] = useState<string | null>(null);
  const openHistory = () => {
    setHistoryRecord(null);
    setHistoryOpen(true);
    send({ type: "list-sessions" });
  };
  const openRecord = (id: string) => {
    setHistoryRecord(id);
    setHistoryOpen(true);
    send({ type: "list-records" });
    send({ type: "open-record", id });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a switch (or a new session) arrives as a hello with a new thread id; that ends the panel's job.
  useEffect(() => setHistoryOpen(false), [state.threadId]);

  /** Below 768px standalone vc uses phone tabs; suppressed inside Klådler's desktop window where chrome is owned by Klådler. */
  const narrowPhone = useMediaQuery(PHONE_QUERY);
  const phone = !embedded && narrowPhone;
  const [tab, setTab] = useState<PhoneTab>("chat");
  /** The screen fills the window: the chat rail is hidden until restored. Never on the phone, where tabs do it. */
  const [maximizedWish, setMaximized] = useState(false);
  const toggleMax = phone ? undefined : () => setMaximized((m) => !m);
  // While the chat is hidden, the latest line shows Claude's last reply.
  const [chatInfo, setChatInfo] = useState<ChatInfo>({ latest: "" });
  const [latestHidden, setLatestHidden] = useState(false);
  useMaximizeGuards(state, setMaximized, setLatestHidden);
  const [focusSignal, setFocusSignal] = useState(0);
  // Focusing the composer needs the chat in view.
  const focusChat = () => {
    setMaximized(false);
    setTab("chat");
    setFocusSignal((n) => n + 1);
  };
  // Klådler's chat column (`chat`) draws the conversation as .kd-chat.
  // This view's chat, not the page's first: Klådler keeps every session's view in the page.
  const root = useRef<HTMLDivElement>(null);
  const { quote, chatRoot, onScreenSelection, dismissQuote, insertQuote } = useQuoteState(root, setDraft, focusChat);

  const onError = useCallback((message: string) => dispatch({ type: "error", message }), [dispatch]);
  const attachments = useAttachments(onError);
  // Pasted images belong to the session they were pasted in.
  const { take: dropAttachments } = attachments;
  // biome-ignore lint/correctness/useExhaustiveDependencies: state.threadId is the trigger; pasted images belong to the session they were pasted in.
  useEffect(() => void dropAttachments(), [state.threadId, dropAttachments]);
  const onScreenEvent = useCallback(
    (event: unknown) => {
      if (state.screen) send({ type: "screen-event", id: state.screen.id, event });
    },
    [send, state.screen],
  );

  const actions = useScreenSubmission(state, pane, draft, setDraft, attachments, send, setConfirming);
  const live = !state.stopped && state.auth !== "failed";
  const exportSession =
    state.threadId && state.connected
      ? () => {
          dispatch({ type: "export-requested" });
          send({ type: "export-session" });
        }
      : undefined;

  const sv = useStageView(state, dispatch, phone, maximizedWish);
  const [showShortcuts, setShowShortcuts] = useState(false);
  // While Claude Code starts (or did not), the overlay covers the body: it is inert, and its keys wait too.
  const connecting = useStarting(connectingState(state), state.hellos > 0, state.auth === "subscription");
  const inApp = visible && !state.handover && !connecting;
  useEffect(() => {
    if (backAsked > 0) setConfirming(true);
  }, [backAsked]);

  const onFrameKey = useAppHotkeysWiring({
    inApp,
    visible,
    live,
    phone,
    stage: sv.stage,
    maximized: sv.maximized,
    sheetOpen: sv.sheetOpen,
    screenView: sv.screenView,
    liveOpen: sv.liveOpen,
    inCompare: sv.inCompare,
    state,
    focusChat,
    send,
    scrollChat: (top) => {
      const chatEl = chatRoot();
      chatEl?.scrollTo?.({ top: top ? 0 : chatEl.scrollHeight });
    },
    sendActivePane: () => {
      if (sv.liveOpen) actions.liveSend.current?.();
      else if (sv.inCompare) actions.compareSend.current?.();
      else void actions.sendScreen();
    },
    stepScreen: sv.stepScreen,
    resizeRail: (delta) => split.nudge(delta),
    setMaximized,
    toPane: sv.toPane,
    setConfirming,
    setShowShortcuts,
    showShortcuts,
    confirming,
    setLiveOpen: sv.setLiveOpen,
    setInboxOpen,
    toggleSheet: sv.toggleSheet,
  });

  const badge = badgeOf(state.stopped, state.auth);
  const exportNote = exportNoteOf(state.exported);
  const exportButton = <ExportButton exported={state.exported} exportNote={exportNote} onExport={exportSession} />;
  const contractChip = state.contract ? (
    <ContractChip contract={state.contract} onSave={(screen) => send({ type: "save-decision", screen })} />
  ) : undefined;
  const bannerText = stageBannerText(state, connecting, badge.text);
  const bodyExtras = {
    ...(bannerText
      ? {
          banner: (
            <div className="stage-banner" role="status">
              ✗ {bannerText}
            </div>
          ),
        }
      : {}),
    ...(sv.maximized && !latestHidden && chatInfo.latest
      ? {
          latest: (
            <LatestReplyCard
              busy={state.busy}
              hasScreen={Boolean(state.screen)}
              navIndex={sv.nav?.index}
              text={chatInfo.latest}
              onHide={() => setLatestHidden(true)}
              onOpenChat={() => setMaximized(false)}
            />
          ),
        }
      : {}),
    ...(!sv.stage ? { strip: <StageStrip contractChip={contractChip} onLive={() => sv.setLiveOpen(true)} /> } : {}),
  };
  const railEl = state.threadId ? (
    <Rail
      key={state.threadId}
      chatConn={chatConn}
      state={state}
      draft={draft}
      setDraft={setDraft}
      live={live}
      send={send}
      sendScreen={actions.sendScreen}
      attachments={attachments}
      focusSignal={focusSignal}
      onChatInfo={setChatInfo}
      chat={chat}
    />
  ) : (
    <div className="rail">
      <div className="chat" />
    </div>
  );

  return (
    <div className="app" ref={root}>
      {!embedded && <AttentionEffects state={state} ready={visible && state.hellos > 0} />}
      <AppTopChrome
        phone={phone}
        tab={tab}
        setTab={setTab}
        previewed={sv.previewed}
        nav={sv.nav}
        state={state}
        connecting={connecting}
        exportSession={exportSession}
        exportNote={exportNote}
        openHistory={openHistory}
        onBack={() => setConfirming(true)}
        onShortcuts={() => setShowShortcuts(true)}
      />
      {state.handover ? (
        <HandoverPage handover={state.handover} />
      ) : (
        // inert: no clicks, focus or keys reach the chat, the composer or the pane until Claude Code is ready.
        <BodyLayout
          phone={phone}
          tab={tab}
          split={split}
          maximized={sv.maximized}
          inert={Boolean(connecting)}
          rail={railEl}
          {...bodyExtras}
        >
          <StagePanes
            state={state}
            dispatch={dispatch}
            send={send}
            paneRef={pane}
            inApp={inApp}
            live={live}
            phone={phone}
            stage={sv.stage}
            maximized={sv.maximized}
            toggleMax={toggleMax}
            active={sv.active}
            previewed={sv.previewed}
            nav={sv.nav}
            screenView={sv.screenView}
            liveOpen={sv.liveOpen}
            inCompare={sv.inCompare}
            compareBefore={sv.compareBefore}
            compareAfter={sv.compareAfter}
            openCompare={sv.openCompare}
            setComparing={sv.setComparing}
            setLiveOpen={sv.setLiveOpen}
            toPane={sv.toPane}
            toggleSheet={sv.toggleSheet}
            stepScreen={sv.stepScreen}
            onFrameKey={onFrameKey}
            onScreenEvent={onScreenEvent}
            onScreenSelection={onScreenSelection}
            sendScreen={actions.sendScreen}
            acceptScreen={actions.acceptScreen}
            sendLive={actions.sendLive}
            sendCompare={actions.sendCompare}
            liveSend={actions.liveSend}
            compareSend={actions.compareSend}
            contractChip={contractChip}
            exportButton={exportButton}
            inboxItems={inboxItems}
            inboxOpen={inboxOpen}
            setInboxOpen={setInboxOpen}
            openRecord={openRecord}
          />
        </BodyLayout>
      )}
      <AppOverlays
        connecting={connecting}
        starting={starting}
        state={state}
        quote={quote}
        insertQuote={insertQuote}
        dismissQuote={dismissQuote}
        confirming={confirming}
        setConfirming={setConfirming}
        goBack={actions.goBack}
        showShortcuts={showShortcuts}
        setShowShortcuts={setShowShortcuts}
        historyOpen={historyOpen}
        setHistoryOpen={setHistoryOpen}
        historyRecord={historyRecord}
        dispatch={dispatch}
        send={send}
        toaster={toaster}
      />
    </div>
  );
}

/**
 * The pane's own keys, in its hotkey scope (not app hotkeys): L shows or hides the Live pane, I the inbox
 * list; in the screen view S grows the strip into the sheet and back, and G S opens the Go to finder.
 */
function PaneHotkeys(props: {
  enabled: boolean;
  onLive: () => void;
  onInbox?: () => void;
  onAccept?: () => void;
  onSheet?: () => void;
  onFinder?: () => void;
}) {
  const { enabled, onLive, onInbox, onAccept, onSheet, onFinder } = props;
  useHotkey(LIVE_KEY, onLive, { enabled });
  // Accept recommended asks the frame first: a screen that offers none ignores it.
  useHotkey(ACCEPT_KEY, () => onAccept?.(), { enabled: enabled && Boolean(onAccept) });
  useHotkey(INBOX_KEY, () => onInbox?.(), { enabled: enabled && Boolean(onInbox) });
  useHotkey(SHEET_KEY, () => onSheet?.(), { enabled: enabled && Boolean(onSheet) });
  useHotkey(FINDER_KEY, () => onFinder?.(), { enabled: enabled && Boolean(onFinder), timeout: FINDER_TIMEOUT });
  return null;
}
