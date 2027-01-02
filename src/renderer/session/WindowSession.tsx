// A session's view as the window fills it: its chat, or a coordinator's with its overview on the stage, what they read
// from main, and what they ask of the window. Loaded with the first session that is shown (SessionBoxes.tsx).

import { memo, type RefObject, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { PlanView } from "../../main/plans/plans.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { AppPage } from "../../shared/app-pane.js";
import { cardsOf, pushedSince, type Waiting } from "../../shared/cards.js";
import type { OpenPull } from "../../shared/landing.js";
import type { OtherAppShown } from "../../shared/other-app.js";
import type { TemplateRef } from "../../shared/templates.js";
import { bridge } from "../bridge.js";
import { agentsAtWork } from "../chat/agents.js";
import type { ChatColumnProps } from "../chat/ChatColumn.js";
import type { EmptyActions } from "../chat/EmptySession.js";
import { CoordinatorChat, type Decisions } from "../coordinator/CoordinatorChat.js";
import { CoordinatorOverview } from "../coordinator/Overview.js";
import { Queued } from "../coordinator/Queued.js";
import type { FollowSource } from "../devops/FollowCard.js";
import { isMac } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { draftIn, editIn, makeIn, THE_SHELVES } from "../library/place.js";
import type { ReviewAsk } from "../review/ReviewView.js";
import type { StoppedPhaseFiles } from "../window/actions.js";
import { chatOf, type Go, type Land, reviewOf } from "../window/route.js";
import { Starting, StartingLine } from "../window/Starting.js";
import { nameOf } from "../window/sessions.js";
import { ArchiveAsk } from "./ArchiveAsk.js";
import { OwnReviews } from "./OwnReviews.js";
import { infoOf, SessionChat } from "./SessionChat.js";
import { SessionView } from "./SessionView.js";
import type { Archiving, SessionViews } from "./session-views.js";
import { waitsOf } from "./waits-of.js";

// Loaded with the first session that makes a template: the source's editor comes with it.
const MakeStage = lazyView(async () => (await import("../library/make/MakeStage.js")).MakeStage);
const FromCloud = lazyView(async () => (await import("../cloud/FromCloud.js")).FromCloud);

/** What a session's view asks of the window. */
export interface SessionActs {
  /** Goes on with a past session, by its Claude Code id, from an empty one; rejects with why it couldn't. */
  goOnWith: (past: string) => Promise<void>;
  /** Opens a handoff's file to read (HO1d). */
  openHandoff: (file: string) => void;
  /** Writes session `id`'s handoff, at a phase's end (HO2c) or from a paused compact card (PL12). */
  writeHandoff: (id: string, fromCompact?: boolean) => boolean | void;
  /** Continues a relaunch-paused plan from session `id` in one press (PL4). */
  continuePaused: (id: string) => Promise<void>;
  /** Acknowledges a finished plan's Needs you entry when the user closes or reviews it in place (PL8). */
  acknowledgePlan: (id: string) => void;
  /** Stops the phase session `id` started on its own; returns modified files if keep-or-revert is needed (PL15). */
  stopOwn: (id: string, edit: boolean) => Promise<StoppedPhaseFiles | null>;
  /** Finishes a paused Stop/Edit after the user picks keep or revert (PL15). */
  finishStopOwn: (id: string, action: "keep" | "revert", pending: StoppedPhaseFiles) => Promise<boolean>;
  /** Starts a session in `cwd` with `message`, which has it show a surface again. */
  reopenSurface: (cwd: string, message: string) => Promise<void>;
  /** Archives session `id`, as ⌘⌫ does. */
  archive: (id: string) => void;
  /** Archives it without a question: you answered that in its chat. */
  archiveNow: (id: string) => void;
  /** Copies the command that goes on with it in a terminal and archives it, without a question. */
  terminalNow: (id: string) => void;
  homeNow: (id: string) => void;
  go: Go;
  /** Names session `id`, as its Rename does. */
  rename: (id: string, title: string) => Promise<void>;
  /** Says something in the status bar. */
  notice: (text: string) => void;
  /** Shows a pull request a coordinator's session has open. */
  showPull: (pull: OpenPull) => void;
  /** The view did what it was to do once it had drawn. */
  landed: () => void;
}

const watchQueue = (fn: (waiting: readonly Waiting[]) => void) =>
  bridge().needsYou.onQueue((waiting) => fn(cardsOf(waiting)));
const decided: Decisions = {
  watch: (fn, onError) => bridge().decided(fn, onError),
  takeBack: (decision, turn) => bridge().takeBack(decision, turn),
};

/** What the answer to `archiving` does. */
function goneBy({ when, to }: Archiving, links: ReturnType<typeof linksOf>): () => void {
  if (to === "home") return links.onHomeNow;
  if (to === "terminal") return links.onTerminalNow;
  // Later it goes as on ⌘⌫, which says so first when messages wait.
  return when === "asks" ? links.onArchiveNow : links.onArchive;
}

/** What session `id`'s view is handed (`there`: your own server, when its folder is there), made once for its life: the chat subscribes to some of it, and links to others. */
function linksOf(
  id: string,
  cwd: string,
  named: string | undefined,
  there: string | undefined,
  acts: RefObject<SessionActs>,
) {
  const review = (ask: ReviewAsk) => acts.current.go(reviewOf(id, ask));
  const follow: FollowSource = {
    watch: (fn) => bridge().follows.onChange((offers) => fn(offers.find((o) => o.sessions.includes(id)) ?? null)),
    link: (item, pull) => bridge().items.link(item, pull),
    move: (item, move) => bridge().items.move(item, move),
    answer: (answer) => bridge().follows.answer(answer),
  };
  const empty: EmptyActions = {
    cwd,
    named,
    ...(!there && { read: () => bridge().folderOf(id) }),
    onReview: () => review("uncommitted"),
    onContinue: (past) => acts.current.goOnWith(past),
  };
  const chat = {
    there,
    onReview: () => review("turn"),
    onAsked: review,
    ...(!there && { readFiles: () => bridge().filesOf(id) }),
    onReviewPlan: () => {
      acts.current.acknowledgePlan(id);
      review("branch");
    },
    onClosePlanDone: () => acts.current.acknowledgePlan(id),
    empty,
    watchPhases: (fn) => bridge().plan.onPhaseDone(id, fn),
    watchWaits: waitsOf(id),
    follow,
    onLanded: () => acts.current.landed(),
    onWriteHandoff: (fromCompact?: boolean) => acts.current.writeHandoff(id, fromCompact),
    onContinuePaused: () => acts.current.continuePaused(id),
    onLeavePaused: () => bridge().plan.leavePaused(id),
  } satisfies Partial<ChatColumnProps>;
  const coordinator = {
    watchQueue,
    decided,
    onOpen: (session: string) => acts.current.go({ view: "session", id: session }),
    onNeedsYou: () => acts.current.go({ view: "needs-you" }),
    onReply: (session: string) => acts.current.go(chatOf(session, "message")),
    onRaise: () => bridge().raiseForToday(),
    onDraft: (draft: string) => acts.current.go({ view: "session", id, page: { tab: "Rules", draft } }),
    onLanding: () => acts.current.go({ view: "session", id, page: { tab: "Landing" } }),
    onPulls: () => acts.current.go({ view: "pulls" }),
    onPull: (pull: OpenPull) => acts.current.showPull(pull),
  };
  return {
    chat,
    coordinator,
    onLine: review,
    /** To what review skills found in its changes. */
    onFindings: () => review("findings"),
    onEachFinding: () => review("one-at-a-time"),
    /** A mockup's Review changes gives the file. */
    onReview: (path?: string) => review(path === undefined ? "turn" : { path }),
    // A new session would look for its folder here.
    ...(there === undefined && { onReopenSurface: (message: string) => acts.current.reopenSurface(cwd, message) }),
    // Whole Library: every shelf, with no search left in the way.
    onLibrary: () => acts.current.go(THE_SHELVES),
    onEdit: async (at: TemplateRef) => acts.current.go(editIn(await bridge().templateDrafts.edit(at), at)),
    making: (draft: string) => ({
      onRename: (title: string) => acts.current.rename(id, title),
      onSession: (session: string) => acts.current.go({ view: "session", id: session }),
      onView: () => acts.current.go(makeIn(draft)),
      onDrafts: (shown: string) => acts.current.go(draftIn(shown)),
      notice: (text: string) => acts.current.notice(text),
    }),
    onAppPage: (fn: (page: AppPage | null) => void) => bridge().app.page(id, fn),
    onOtherApp: (fn: (shown: OtherAppShown | null) => void) => bridge().otherApp.shown(id, fn),
    retry: async () => {
      await bridge().restart(id);
    },
    onArchive: () => acts.current.archive(id),
    onArchiveNow: () => acts.current.archiveNow(id),
    onTerminalNow: () => acts.current.terminalNow(id),
    onHomeNow: () => acts.current.homeNow(id),
  };
}

/** The cloud session that was brought home to `cwd` and has pushed since; null while there is none. */
function usePushedSince(cwd: string): CloudRow | null {
  const [row, setRow] = useState<CloudRow | null>(null);
  useEffect(
    () =>
      bridge().cloud.on((rows) => setRow(rows.find((r) => r.home?.cwd === cwd && pushedSince(r).length > 0) ?? null)),
    [cwd],
  );
  return row;
}

/** What an empty message box says for a coordinator, a template maker, or an Antigravity session; undefined for Claude. */
function placeholderOf({ coordinator, makes, provider }: SessionInfo, began: boolean): string | undefined {
  if (coordinator) return "Write to the coordinator";
  if (makes !== undefined) return began ? "Say what to change" : "Say what the template should show";
  return provider === "antigravity" ? "Message Antigravity" : undefined;
}

/** Its props stay the same while only the window changes, which then doesn't draw every chat that was opened. */
export const WindowSession = memo(function WindowSession(props: {
  views: SessionViews;
  info: SessionInfo;
  plan: PlanView | null;
  /** The window's keys act on this session. */
  visible: boolean;
  acts: RefObject<SessionActs>;
  /** What to do once it has drawn; null in a view that isn't the shown one. */
  land: Land | null;
}) {
  const { views, info, plan, visible, acts, land } = props;
  const { id, cwd, handoff } = info;
  const named = info.own?.repository ?? info.server?.repository;
  const there = info.server?.name;
  const links = useMemo(() => linksOf(id, cwd, named, there, acts), [id, cwd, named, there, acts]);
  const [stoppedFiles, setStoppedFiles] = useState<(StoppedPhaseFiles & { busy: boolean }) | null>(null);
  const stoppingRef = useRef(false);
  const wasStoppedRef = useRef(false);
  useEffect(() => {
    const stopped = info.state === "stopped" || info.stoppedAt !== undefined;
    if (stopped) {
      wasStoppedRef.current = true;
    } else if (wasStoppedRef.current) {
      wasStoppedRef.current = false;
      setStoppedFiles(null);
    }
  }, [info.state, info.stoppedAt]);
  const since = usePushedSince(cwd);
  const archiving = useSyncExternalStore(views.subscribe, () => views.archivingOf(id));
  const handleStop = (edit: boolean) => {
    if (stoppingRef.current || stoppedFiles) return;
    stoppingRef.current = true;
    void acts.current
      .stopOwn(id, edit)
      .then((pending) => {
        if (pending) setStoppedFiles({ ...pending, busy: false });
      })
      .finally(() => {
        stoppingRef.current = false;
      });
  };
  const finishStop = (action: "keep" | "revert") => {
    if (!stoppedFiles || stoppedFiles.busy || stoppingRef.current) return;
    stoppingRef.current = true;
    setStoppedFiles({ ...stoppedFiles, busy: true });
    void acts.current
      .finishStopOwn(id, action, stoppedFiles)
      .then((done) => {
        if (done) setStoppedFiles(null);
        else setStoppedFiles((prev) => (prev ? { ...prev, busy: false } : null));
      })
      .finally(() => {
        stoppingRef.current = false;
      });
  };
  return (
    <SessionView
      sessionId={id}
      client={views.client(id)}
      visible={visible}
      cwd={cwd}
      onReview={links.onReview}
      there={there}
      {...(links.onReopenSurface && { onReopenSurface: links.onReopenSurface })}
      {...(links.onReopenSurface && info.makes === undefined && { templates: bridge().templates })}
      onEdit={links.onEdit}
      onLibrary={links.onLibrary}
      onAppPage={links.onAppPage}
      onOtherApp={links.onOtherApp}
      process={info.state}
      starting={(slot) =>
        slot.covers ? (
          <Queued views={views} id={id} retry={links.retry}>
            <Starting {...slot} name={nameOf(info)} provider={info.provider} retry={links.retry} />
          </Queued>
        ) : (
          <StartingLine sessionKey={slot.sessionKey} provider={info.provider} />
        )
      }
      chat={(slot) => {
        const chat: ChatColumnProps = {
          ...slot,
          ...links.chat,
          provider: slot.provider ?? info.provider,
          inlineSurfaces: (
            <>
              {slot.inlineSurfaces}
              {!there && (
                <OwnReviews
                  info={info}
                  messages={slot.messages}
                  busy={slot.busy}
                  live={slot.live}
                  send={slot.sendBeside}
                  onLine={links.onLine}
                  onReview={links.onFindings}
                  onOne={links.onEachFinding}
                />
              )}
            </>
          ),
          onStop: handleStop,
          stoppedFiles,
          onKeepFiles: () => finishStop("keep"),
          onRevertFiles: () => finishStop("revert"),
          plan,
          land,
          placeholder: placeholderOf(info, slot.messages.length > 0),
          bare: info.makes !== undefined,
          handoff,
          onOpenHandoff: () => handoff && acts.current.openHandoff(handoff.file),
          askPhase: (question) =>
            handoff
              ? bridge().handoff.ask(handoff.from, question)
              : Promise.reject(new Error("This session has no handoff")),
          onItsOwn: views.isOnItsOwn(id),
          stillRuns: info.background,
          wentOn: info.wentOn,
          archiving: archiving && (
            <ArchiveAsk
              {...archiving}
              onTo={(when) => views.setArchiving(id, when && { ...archiving, when })}
              info={info}
              busy={slot.busy}
              queued={slot.queued.length}
              agents={info.state === "running" ? agentsAtWork(slot.subagents.list) : 0}
              failed={infoOf(slot.messages.findLast((m) => infoOf(m) !== undefined))?.end === "error"}
              keys={visible}
              onGo={goneBy(archiving, links)}
            />
          ),
          fromCloud: since && {
            key: `cloud ${since.id} ${since.pushed?.sha}`,
            card: (
              <Suspense fallback={null}>
                <FromCloud session={since} here={id} onShow={() => acts.current.go({ view: "cloud", id: since.id })} />
              </Suspense>
            ),
          },
          onKeep: archiving?.when === "asks" ? () => views.setArchiving(id) : undefined,
        };
        return info.coordinator ? (
          <CoordinatorChat {...chat} {...links.coordinator} views={views} id={id} drafts={views.ruleDrafts} />
        ) : (
          <SessionChat {...chat} views={views} id={id} onArchive={links.onArchive} />
        );
      }}
      making={
        info.makes === undefined
          ? undefined
          : (its) => (
              <Suspense fallback={null}>
                <MakeStage
                  key={info.makes}
                  id={info.makes ?? ""}
                  drafts={bridge().templateDrafts}
                  its={its}
                  acts={{ ...links.making(info.makes ?? ""), cwd, provider: info.provider, title: info.title }}
                  mac={isMac()}
                />
              </Suspense>
            )
      }
      stage={
        info.coordinator &&
        ((tools) => <CoordinatorOverview views={views} id={id} tools={tools} onOpen={links.coordinator.onOpen} />)
      }
    />
  );
});
