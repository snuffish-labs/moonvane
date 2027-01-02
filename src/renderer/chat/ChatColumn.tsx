import type { Card, ProviderId } from "@moonvane/core/protocol";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { HandoffLink } from "../../main/plans/handoffs.js";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { PlanView } from "../../main/plans/plans.js";
import type { FolderFiles } from "../../main/sessions/folder-files.js";
import type { Sending } from "../../shared/cards.js";
import { bridge } from "../bridge.js";
import { FollowCard, type FollowSource, followKey, useFollow } from "../devops/FollowCard.js";
import { AskPhase } from "../handoff/AskPhase.js";
import { HandoffBanner, StoppedFilesBanner } from "../handoff/HandoffBanner.js";
import { PhaseDoneCard, usePhaseDone } from "../handoff/PhaseDoneCard.js";
import { PlanPausedCard } from "../handoff/PlanPausedCard.js";
import { providerName } from "../parts/provider-badge.js";
import type { AskedAt } from "../review/find-asked.js";
import { btwOf } from "../session/aside.js";
import { bashCommand } from "../session/session-client.js";
import type { ChatSlotProps } from "../session/types.js";
import { uncoverChat } from "../window/maximize.js";
import { AskedBand, type AskedQuestion } from "./AskedBand.js";
import { OpenAskedContext } from "./AskedPlace.js";
import { useArrival } from "./arrival.js";
import { ChatLog, type ChatLogProps } from "./ChatLog.js";
import { Composer } from "./Composer.js";
import { type EmptyActions, EmptyMore, EmptySky, useSessionFolder } from "./EmptySession.js";
import { withFiles } from "./files.js";
import { ImagesContext } from "./image-reading.js";
import { FileLinkContext, type OpenFileHandler } from "./Markdown.js";
import { NoteLayer } from "./NoteLayer.js";
import { gistOf } from "./notes.js";
import { OutputsContext } from "./outputs.js";
import { Subagents } from "./Subagents.js";
import { changedPaths, subagentCalls } from "./turn-steps.js";
import { SurfaceTitles, surfaceTitles } from "./UserMessage.js";
import { answerOf } from "./use-file-names.js";
import { useFiles } from "./use-files.js";
import { useNotes } from "./use-notes.js";
import { WaitingBand } from "./WaitingBand.js";
import { closesWithWords, isCommand, waitsFor } from "./waiting.js";

export type Waits = { since: ReadonlyMap<string, number>; held: ReadonlyMap<string, Sending> };

/** Tells since when each of the session's cards waits, and those answered in Needs you and still held there, by id. */
export type WatchWaits = (fn: (since: Waits["since"], held: Waits["held"]) => void) => () => void;

const NO_WAITS: Waits = { since: new Map(), held: new Map() };

/** Where a file attached to a message is: only the preload can ask Electron. */
const pathOnDisk = (file: File) => bridge().filePath(file);
const noPathOn = (server: string, provider?: ProviderId) => (file: File) => {
  throw new Error(
    `${providerName(provider)} works on ${server} and can't read ${file.name}, which is here. Paste its text instead.`,
  );
};

/** What your side of a turn that waits on you says; null while nothing waits. */
function waitOf(props: ChatSlotProps, since: number | undefined, held: boolean) {
  if (!props.busy || props.working) return null;
  const [card] = props.cards;
  const proposal = card?.kind === "proposal" ? { card, held, keys: props.visible } : null;
  return { since, what: waitsFor(card), proposal };
}

/**
 * Whether the message box is one line, for the room of what stands over it. Not under a proposal: with no Deny on it,
 * that box is where you say what you want instead. Nor under a coordinator's own question, for the same reason.
 */
function isOneLine(card: Card | undefined, after: string, missed: boolean): boolean {
  const isIts = card?.kind === "proposal" || (card?.kind === "question" && card.coordinator);
  return card ? !isIts : after !== "" || missed;
}

/** Its second word is only read out where the text has no room beside it (composer.css). */
const SEND_INSTEAD = (
  // One element, as a button sets a gap between its parts.
  <span>
    Send <span className="kd-composer-instead">instead</span>
  </span>
);

/** Whether what waits is answered in Needs you, which `answers` holds, and else what the message box says of closing it. */
function writtenInstead(props: ChatSlotProps, answers: Waits["held"]) {
  const [card] = props.cards;
  const surfaces = props.waitingSurfaces ?? [];
  const waiting = card ? [card.id] : surfaces;
  const held = waiting.length > 0 && waiting.every((id) => answers.has(id));
  if (held || !closesWithWords(card, surfaces) || isCommand(props.draft, props.commands)) return { held };
  // A card says over the box what it closes.
  return { held, send: SEND_INSTEAD, hint: card ? undefined : "Send closes the surface without an answer." };
}

/** What the band shows once no card waits, for its `childId`; empty for nothing. */
function afterCards(
  phase: PhaseDone | null,
  plan: PlanView | null | undefined,
  busy: boolean,
  working: boolean,
  following: ReturnType<typeof useFollow>,
): string {
  if (phase) return `phase ${phase.phase}`;
  if (plan?.paused && !busy && !working) return `paused ${plan.paused.phase} ${plan.paused.nextPhase}`;
  return following ? followKey(following.offer) : "";
}

/**
 * What stands there: what the session asked, else a finished phase, a paused plan, work items, or what the cloud pushed
 * since.
 */
function lastInBand(
  props: ChatColumnProps,
  after: string,
  { phase, putAway }: ReturnType<typeof usePhaseDone>,
  following: ReturnType<typeof useFollow>,
  send: { send: (text: string) => void; sendBeside: (text: string) => void },
): { key: string; card: ReactNode } {
  const { askedYou, busy, working, fromCloud, plan, onContinuePaused, onLeavePaused } = props;
  if (askedYou) {
    return {
      key: `asked ${askedYou.at} ${askedYou.question}`,
      card: (
        <AskedBand
          asked={askedYou}
          disabled={!props.live}
          failed={props.errors.length > 0}
          onAnswer={send.sendBeside}
        />
      ),
    };
  }
  if (phase) {
    return {
      key: after,
      card: (
        <PhaseDoneCard
          done={phase}
          now={Date.now()}
          onWrite={() => props.onWriteHandoff()}
          onReview={props.onReviewPlan}
          onKeep={() => {
            putAway();
            if (phase.plan !== null) props.onClosePlanDone?.();
            else void props.onLeavePaused?.();
          }}
          onCompact={() => {
            putAway();
            send.send("/compact");
          }}
        />
      ),
    };
  }
  if (plan?.paused && !busy && !working && onContinuePaused && onLeavePaused) {
    return {
      key: after,
      card: (
        <PlanPausedCard
          title={plan.title}
          file={plan.file}
          paused={plan.paused}
          onContinue={onContinuePaused}
          onLeavePaused={onLeavePaused}
        />
      ),
    };
  }
  if (following) return { key: after, card: <FollowCard following={following} /> };
  // Under a turn that runs the worktree stays as it is.
  return busy || working || after || !fromCloud ? { key: after, card: null } : fromCloud;
}

function TopBanner(props: {
  handoff: HandoffLink | undefined;
  onItsOwn: boolean;
  visible: boolean;
  stoppedFiles: ChatColumnProps["stoppedFiles"];
  onOpenHandoff: () => void;
  onAsk: () => void;
  onStop: (edit: boolean) => void;
  onKeepFiles: (() => void) | undefined;
  onRevertFiles: (() => void) | undefined;
}) {
  if (props.stoppedFiles && props.onKeepFiles && props.onRevertFiles) {
    return (
      <StoppedFilesBanner
        phase={props.stoppedFiles.phase}
        fromPhase={props.stoppedFiles.fromPhase}
        files={props.stoppedFiles.files}
        edit={props.stoppedFiles.edit}
        busy={props.stoppedFiles.busy}
        visible={props.visible}
        onKeep={props.onKeepFiles}
        onRevert={props.onRevertFiles}
      />
    );
  }
  if (!props.handoff) return null;
  return (
    <HandoffBanner
      link={props.handoff}
      now={Date.now()}
      onOpen={props.onOpenHandoff}
      onAsk={props.onAsk}
      {...(props.onItsOwn ? { onStop: () => props.onStop(false), onEdit: () => props.onStop(true) } : {})}
    />
  );
}

export type ChatColumnProps = ChatSlotProps &
  Pick<
    ChatLogProps,
    | "rest"
    | "stillRuns"
    | "wentOn"
    | "did"
    | "lookAt"
    | "land"
    | "onLanded"
    | "under"
    | "archiving"
    | "onKeep"
    | "asks"
    | "ended"
  > & {
    /** Left out where there is no Review to go to, as `onAsked` is. */
    onReview?: (() => void) | undefined;
    /** The files `@` finds in the message box. */
    readFiles?: () => Promise<FolderFiles[]>;
    /** The name of your own server when it works there: its files and its record aren't on this computer. */
    there?: string | undefined;
    /** What stands over the message box. */
    above?: ReactNode;
    /** What the chat shows and offers while it has no messages. */
    empty: EmptyActions;
    /** The empty message box's words, where they aren't Claude's. */
    placeholder?: string | undefined;
    /** With nothing said yet it stays bare, without the folder and the starters: its box says what to begin with. */
    bare?: boolean;
    /** The plan this session runs a phase of, when it runs one. */
    plan?: PlanView | null;
    handoff: HandoffLink | undefined;
    onOpenHandoff: () => void;
    /** Asks a fork of the session that wrote the handoff one question (HO3c). */
    askPhase: (question: string) => Promise<string>;
    /** Main's checks of the session's phases, for its Phase done card (HO2c); returns an unsubscribe. */
    watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
    /** When each of the session's cards started to wait, by card id, now and on each change; returns an unsubscribe. */
    watchWaits: WatchWaits;
    /** What to do to the session's work item when its pull request opens or is merged (plan DO16). */
    follow: FollowSource;
    /** What the session asked as its last turn ended, over the message box until you answer; null for nothing. */
    askedYou?: AskedQuestion | null;
    /** What a cloud session pushed after it was brought home to this one, and a name for it; null for nothing. */
    fromCloud?: { key: string; card: ReactNode } | null;
    /** The Phase done card's Write the handoff: the handoff sheet, as Hand off (⇧⌘H) opens it. */
    onWriteHandoff: (fromCompact?: boolean) => boolean | void;
    /** Continues a relaunch-paused plan by writing the handoff and starting the next phase (PL4). */
    onContinuePaused?: () => Promise<void>;
    /** Dismisses the relaunch-paused prompt for this launch (PL4). */
    onLeavePaused?: () => Promise<void>;
    /** The Phase done card's Review the changes, once the plan is done: the branch in the Review tab. */
    onReviewPlan: () => void;
    /** Called when dismissing a finished plan's Phase done card, so a failed-tests Needs you entry clears (PL8). */
    onClosePlanDone?: () => void;
    /** The place over a question asked in Review: Review, at the lines it is about. */
    onAsked?: ((at: AskedAt) => void) | undefined;
    /** Started on its own at a phase's end (HO4b): the strip offers Stop and Edit. */
    onItsOwn: boolean;
    /** Stop, or with `edit` Edit, on that strip. */
    onStop: (edit: boolean) => void;
    /** Pending keep-or-revert choice after Stop/Edit stopped a phase with modified files (PL15). */
    stoppedFiles?: {
      phase: number;
      fromPhase: number | null;
      files: readonly string[];
      edit: boolean;
      busy: boolean;
    } | null;
    onKeepFiles?: () => void;
    onRevertFiles?: () => void;
    /** Optional session id for opening `path:line` links in Antigravity (otherwise read from `[data-session]`). */
    sessionId?: string;
    /** Optional override for opening a `path:line` link in Antigravity (for tests). */
    onOpenFile?: (path: string, line: number | null) => Promise<void> | void;
  };

/** How often you came to the chat to write in it, as with Needs you's Answer: the message box then takes the focus. */
function useArrivals({ land, onLanded, live, covered }: ChatColumnProps): number {
  const [arrivals, setArrivals] = useState(0);
  const landed = () => onLanded?.();
  const arrive = () => {
    let off = false;
    // What covers the chat goes at once, which React only does between two draws.
    queueMicrotask(() => {
      if (off) return;
      uncoverChat();
      setArrivals((n) => n + 1);
      landed();
    });
    return () => {
      off = true;
    };
  };
  useArrival(land === "message", live && !covered, arrive, landed);
  return arrivals;
}

/** The questions on the side as the chat has them. What goes with a message, as its images do, stays in the box. */
function asksOnTheSide({ aside, setDraft }: ChatColumnProps) {
  if (!aside) return { card: null, box: undefined, took: () => false, close: () => false };
  const ask = (question: string) => {
    if (aside.ask(question.trim())) setDraft("");
  };
  return {
    card: aside.card && <div className="kd-aside-place">{aside.card}</div>,
    box: { ask, waits: aside.waits },
    /** Whether what was sent was `/btw`, which is asked here. */
    took: (words: string) => {
      const question = btwOf(words);
      if (question !== null) ask(question);
      return question !== null;
    },
    close: aside.close,
  };
}

/** What the subagents pane puts in the message box, for the user to go on from. */
const USE_SUBAGENTS = "Use subagents for this: ";

function withSubagents(draft: string): string {
  if (draft.includes(USE_SUBAGENTS)) return draft;
  // After a "!" it would be part of the shell command.
  const parts = bashCommand(draft) === null ? [draft, USE_SUBAGENTS] : [USE_SUBAGENTS, draft];
  return parts.filter(Boolean).join("\n\n");
}

/** What a message you sent waits for, before Claude Code takes any. */
function queueWaitsFor({ cards, sendQueuedNow, busy }: ChatColumnProps): "answer" | "start" | undefined {
  if (cards.some((c) => c.kind === "trust")) return "answer";
  return sendQueuedNow === null && !busy ? "start" : undefined;
}

/**
 * MoonVane's chat column inside the session view (plan 0d4c2c2): the conversation with its
 * cards, the subagents and the message box. The view still owns the session's state and hands it in.
 */
export function ChatColumn(props: ChatColumnProps) {
  const { busy, messages, stop, handoff, sessionId, onOpenFile, watchWaits } = props;
  const titles = useMemo(() => surfaceTitles(messages), [messages]);
  const agentCalls = useMemo(() => subagentCalls(messages), [messages]);
  const { readFiles, there } = props;
  // Read as an `@` is typed, not for each word Claude writes.
  const latest = useRef(messages);
  latest.current = messages;
  const { cwd } = props.empty;
  const listFiles = useMemo(
    () => readFiles && (async () => answerOf(await readFiles(), cwd, changedPaths(latest.current))),
    [readFiles, cwd],
  );
  const [waits, setWaits] = useState(NO_WAITS);
  useEffect(() => watchWaits((since, held) => setWaits({ since, held })), [watchWaits]);
  const phases = usePhaseDone(props.watchPhases);
  const following = useFollow(props.follow);
  const after = afterCards(phases.phase, props.plan, busy, props.working, following);
  const [oldest] = props.cards;
  const since = oldest && waits.since.get(oldest.id);
  // Remounting the turn for each Ask phase N starts it on an empty question.
  const [asking, setAsking] = useState<number | null>(null);
  const [stageSession, setStageSession] = useState<string | null>(null);
  // How many messages went straight in: one that waits in the queue goes in by itself, whatever you are reading then.
  const [sent, setSent] = useState(0);
  const { held, send: sendName, hint } = writtenInstead(props, waits.held);
  const counted = (go: ChatSlotProps["send"]) => (text: string) => {
    if (!busy && props.sendQueuedNow) setSent((n) => n + 1);
    if (held) go(text, true);
    else go(text);
  };
  const send = counted(props.send);
  const sendBeside = counted(props.sendBeside);
  const last = lastInBand(props, after, phases, following, { send, sendBeside });
  const noted = useNotes(props, { send, sendBeside });
  const pathOf = useMemo(
    () => (there === undefined ? pathOnDisk : noPathOn(there, props.provider)),
    [there, props.provider],
  );
  const files = useFiles(props, pathOf);
  const [missed, setMissed] = useState(false);
  const isEmpty = messages.length === 0 && !props.working && !props.bare;
  const folder = useSessionFolder(props.empty.read, isEmpty && (props.live || props.stopped), props.visible);
  // A starter goes on in the message box, so each one moves the focus there.
  const [startersUsed, setStartersUsed] = useState(0);
  const arrivals = useArrivals(props);
  const columnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    columnRef.current?.setAttribute("data-opened", "");
    const id = columnRef.current?.closest<HTMLElement>("[data-session]")?.dataset.session ?? null;
    setStageSession(id);
  }, []);

  // Main keeps no files and no outputs of one that works elsewhere.
  const resolvedSession = there ? null : (sessionId ?? stageSession);
  const handleOpenFile = useMemo<OpenFileHandler | undefined>(() => {
    if (onOpenFile) return onOpenFile;
    if (resolvedSession && typeof window !== "undefined" && typeof bridge()?.review?.open === "function") {
      return (path, line) => bridge().review.open(resolvedSession, path, line);
    }
    return undefined;
  }, [onOpenFile, resolvedSession]);

  const readOutput = useMemo(
    () => (resolvedSession ? (call: string) => bridge().outputOf(resolvedSession, call) : null),
    [resolvedSession],
  );

  const readImage = useMemo(
    () => (resolvedSession ? (path: string) => bridge().imageOf(resolvedSession, path) : null),
    [resolvedSession],
  );

  const aside = asksOnTheSide(props);

  const holdingPhase = props.plan?.holdingHandoff === "queued" ? props.plan.current : null;

  return (
    <div ref={columnRef} className="kd-column" data-empty={isEmpty || undefined} data-waiting={oldest ? "" : undefined}>
      <TopBanner
        handoff={handoff}
        onItsOwn={props.onItsOwn}
        visible={props.visible}
        stoppedFiles={props.stoppedFiles}
        onOpenHandoff={props.onOpenHandoff}
        onAsk={() => setAsking((n) => (n ?? 0) + 1)}
        onStop={props.onStop}
        onKeepFiles={props.onKeepFiles}
        onRevertFiles={props.onRevertFiles}
      />
      {isEmpty && (
        <EmptySky
          cwd={props.empty.cwd}
          named={props.empty.named}
          folder={folder.state}
          draft={props.draft}
          loaded={props.loaded}
        />
      )}
      <ImagesContext.Provider value={readImage}>
        <OutputsContext.Provider value={readOutput}>
          <FileLinkContext.Provider value={handleOpenFile}>
            <SurfaceTitles.Provider value={titles}>
              <OpenAskedContext.Provider value={props.onAsked}>
                <Subagents
                  slot={props.subagents}
                  cards={props.cards}
                  calls={agentCalls}
                  onAsk={() => {
                    props.setDraft(withSubagents(props.draft));
                    setStartersUsed((n) => n + 1);
                  }}
                >
                  <ChatLog
                    provider={props.provider}
                    messages={messages}
                    busy={busy}
                    working={props.working}
                    sent={sent}
                    onStop={stop}
                    onMissed={setMissed}
                    onRewind={props.rewind}
                    rewindFiles={props.rewindFiles}
                    onRemove={props.remove}
                    onPutBack={props.putBack}
                    visible={props.visible}
                    waiting={waitOf(props, since, held)}
                    checklist={props.checklist}
                    rest={props.rest}
                    stillRuns={props.stillRuns}
                    wentOn={props.wentOn}
                    did={props.did}
                    lookAt={props.lookAt}
                    land={props.land}
                    onLanded={props.onLanded}
                    under={props.under}
                    archiving={props.archiving}
                    onKeep={props.onKeep}
                    asks={props.asks === true}
                    asksBelow={Boolean(props.askedYou)}
                    ended={props.ended}
                    cards={props.inlineSurfaces}
                    holds={noted.writing !== null}
                    over={<NoteLayer noted={noted} />}
                    asked={
                      handoff &&
                      asking !== null && (
                        <AskPhase
                          key={asking}
                          phase={handoff.phase}
                          ask={props.askPhase}
                          add={send}
                          onClose={() => setAsking(null)}
                        />
                      )
                    }
                  />
                </Subagents>
              </OpenAskedContext.Provider>
            </SurfaceTitles.Provider>
          </FileLinkContext.Provider>
        </OutputsContext.Provider>
      </ImagesContext.Provider>
      {aside.card}
      <WaitingBand
        cards={props.cards}
        since={since}
        answer={props.answer}
        onReview={props.onReview}
        keys={props.visible}
        held={(oldest && waits.held.get(oldest.id)) ?? null}
        command={isCommand(props.draft, props.commands)}
        childId={last.key}
        inPlan={Boolean(props.plan)}
        onHandOff={(id) => {
          if (props.onWriteHandoff(true) === false) return;
          props.answer(id, { compact: false });
        }}
      >
        {last.card}
      </WaitingBand>
      {props.above}
      <HoldNotice phase={holdingPhase} />
      <Composer
        provider={props.provider}
        oneLine={isOneLine(oldest, props.askedYou ? "" : after, missed)}
        value={props.draft}
        onChange={props.setDraft}
        onSend={(words) => {
          if (!aside.took(words)) noted.sendWith(withFiles(words, files.take()));
        }}
        aside={aside.box}
        onEscape={() => {
          // It says Esc on its Close, and Claude goes on with its work.
          if (aside.close()) return true;
          if (props.onKeep) props.onKeep();
          else if (busy) stop();
          return busy || props.onKeep !== undefined;
        }}
        disabled={!props.live}
        placeholder={props.placeholder}
        send={sendName}
        hint={hint}
        errors={[...props.errors, ...files.problems]}
        starting={props.starting}
        queueWaits={queueWaitsFor(props)}
        queued={props.queued.map((q) => ({ id: q.id, text: gistOf(q.text), held: q.held }))}
        holdingPhase={holdingPhase}
        onSendNow={props.sendQueuedNow}
        onDelete={props.deleteQueued}
        commands={props.commands}
        history={props.history}
        attachments={props.attachments}
        onAttach={props.attach}
        onRemoveAttachment={props.removeAttachment}
        onReplaceAttachment={props.replaceAttachment}
        notes={noted}
        files={files}
        readFiles={listFiles}
        focusSignal={props.focusSignal + startersUsed + noted.done + arrivals}
      />
      {isEmpty && (
        <EmptyMore
          folder={folder.state}
          error={folder.error}
          onStarter={(text) => {
            props.setDraft(text);
            setStartersUsed((n) => n + 1);
          }}
          onReview={props.empty.onReview}
          onContinue={props.empty.onContinue}
        />
      )}
    </div>
  );
}

function HoldNotice({ phase }: { phase: number | null }) {
  if (phase === null) return null;
  return (
    <div className="kd-plan-hold-notice" role="status">
      <strong>Holding Phase {phase} handoff</strong> until your queued message is answered, so its decision goes into
      the handoff.
    </div>
  );
}
