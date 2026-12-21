import { useEffect, useMemo, useRef, useState } from "react";
import type { HandoffLink } from "../../handoffs.js";
import type { PhaseDone } from "../../phase-checks.js";
import { bridge } from "../bridge.js";
import { AskPhase } from "../handoff/AskPhase.js";
import { HandoffBanner } from "../handoff/HandoffBanner.js";
import { PhaseDoneFor } from "../handoff/PhaseDoneCard.js";
import type { ChatSlotProps } from "../session/types.js";
import { CardView } from "./Cards.js";
import { ChatLog } from "./ChatLog.js";
import { Composer } from "./Composer.js";
import { FileLinkContext, type OpenFileHandler } from "./Markdown.js";
import { Subagents } from "./Subagents.js";
import { SurfaceTitles, surfaceTitles } from "./UserMessage.js";

/**
 * MoonVane's chat column inside vc's session view (plan 0d4c2c2): the conversation with its
 * cards, the subagents and the message box. vc still owns the session's state and hands it in.
 */
export function ChatColumn(
  props: ChatSlotProps & {
    onReview: () => void;
    handoff: HandoffLink | undefined;
    onOpenHandoff: () => void;
    /** Asks a fork of the session that wrote the handoff one question (HO3c). */
    askPhase: (question: string) => Promise<string>;
    /** Main's checks of the session's phases, for its Phase done card (HO2c); returns an unsubscribe. */
    watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
    /** The Phase done card's Write the handoff: the handoff sheet, as Hand off (⇧⌘H) opens it. */
    onWriteHandoff: () => void;
    /** Started on its own at a phase's end (HO4b): the banner offers Stop and Edit. */
    onItsOwn: boolean;
    /** Stop, or with `edit` Edit, on that banner. */
    onStop: (edit: boolean) => void;
    /** Optional session id for opening `path:line` links in Antigravity (otherwise read from `[data-session]`). */
    sessionId?: string;
    /** Optional override for opening a `path:line` link in Antigravity (for tests). */
    onOpenFile?: (path: string, line: number | null) => Promise<void> | void;
  },
) {
  const { busy, messages, stop, handoff, sessionId, onOpenFile } = props;
  const titles = useMemo(() => surfaceTitles(messages), [messages]);
  // Remounting the block for each Ask phase N starts it on an empty question.
  const [asking, setAsking] = useState<number | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [stageSession, setStageSession] = useState<string | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = columnRef.current?.closest<HTMLElement>("[data-session]")?.dataset.session ?? null;
    setStageSession(id);
  }, []);

  const resolvedSession = sessionId ?? stageSession;
  const handleOpenFile = useMemo<OpenFileHandler | undefined>(() => {
    const run = (path: string, work: Promise<void> | void) => {
      setOpenError(null);
      if (work && typeof work.catch === "function") {
        work.catch((err: unknown) =>
          setOpenError(`Couldn't open ${path} in Antigravity: ${err instanceof Error ? err.message : String(err)}`),
        );
      }
    };
    if (onOpenFile) return (path, line) => run(path, onOpenFile(path, line));
    if (resolvedSession && typeof window !== "undefined" && typeof bridge()?.review?.open === "function") {
      return (path, line) => run(path, bridge().review.open(resolvedSession, path, line));
    }
    return undefined;
  }, [onOpenFile, resolvedSession]);

  return (
    <div ref={columnRef} className="kd-column">
      {handoff && (
        <HandoffBanner
          link={handoff}
          now={Date.now()}
          onOpen={props.onOpenHandoff}
          onAsk={() => setAsking((n) => (n ?? 0) + 1)}
          {...(props.onItsOwn ? { onStop: () => props.onStop(false), onEdit: () => props.onStop(true) } : {})}
        />
      )}
      <FileLinkContext.Provider value={handleOpenFile}>
        <SurfaceTitles.Provider value={titles}>
          <ChatLog
            messages={messages}
            busy={busy}
            working={props.working}
            onStop={stop}
            onRewind={props.rewind}
            starters={props.starters}
            onStarter={props.setDraft}
            cards={
              <>
                {props.inlineSurfaces}
                {props.cards.map((card) => (
                  <CardView
                    key={card.id}
                    card={card}
                    answer={props.answer}
                    onReview={props.onReview}
                    onHandOff={() => {
                      props.answer(card.id, { compact: false });
                      props.onWriteHandoff();
                    }}
                  />
                ))}
                <PhaseDoneFor
                  watch={props.watchPhases}
                  onWrite={props.onWriteHandoff}
                  onCompact={() => props.send("/compact")}
                />
              </>
            }
          />
        </SurfaceTitles.Provider>
      </FileLinkContext.Provider>
      {handoff && asking !== null && (
        <AskPhase
          key={asking}
          phase={handoff.phase}
          ask={props.askPhase}
          add={props.send}
          onClose={() => setAsking(null)}
        />
      )}
      <Subagents slot={props.subagents} cards={props.cards} />
      {openError && (
        <p className="kd-open-error" role="alert">
          {openError}
        </p>
      )}
      <Composer
        value={props.draft}
        onChange={props.setDraft}
        onSend={props.send}
        onEscape={() => {
          if (busy) stop();
          return busy;
        }}
        disabled={!props.live}
        stopped={props.stopped}
        queued={props.queued}
        onSendNow={props.sendQueuedNow}
        commands={props.commands}
        history={props.history}
        attachments={props.attachments}
        onAttach={props.attach}
        onRemoveAttachment={props.removeAttachment}
        onReplaceAttachment={props.replaceAttachment}
        focusSignal={props.focusSignal}
      />
    </div>
  );
}
