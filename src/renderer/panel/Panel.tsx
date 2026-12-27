import type { CardAnswer } from "@moonvane/core/protocol";
import { useRef, useState } from "react";
import { type Counted, cardsOf, itemOf, quickSurfaceReply, type Waiting, wordsOf } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { Choices } from "../../ui/components/Choices.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CardView } from "../chat/Cards.js";
import type { QueueAnswer } from "../needs-you/outbox.js";

export type PanelSession = { name: string; cwd: string; inPlan?: boolean };

function PanelBody({
  current,
  inPlan,
  once,
  onOpen,
}: {
  current: Waiting;
  inPlan: boolean;
  once: (item: Waiting, a: QueueAnswer) => void;
  onOpen: (id: string | null) => void;
}) {
  if (current.card.kind === "surface") {
    const surf = current.card;
    const rec = surf.recommended;
    return (
      <div className="kd-panel-surface">
        <p className="kd-panel-note">
          {surf.title}
          {surf.confidence ? ` · ${surf.confidence} confidence` : ""}
        </p>
        {surf.multi ? (
          <p className="kd-panel-note">You can pick more than one, in its session.</p>
        ) : surf.choices.length > 0 ? (
          <Choices
            choices={surf.choices}
            recommended={rec}
            keys={false}
            onPick={(choiceId) => once(current, { surfaceReply: quickSurfaceReply(surf.id, choiceId) })}
          />
        ) : (
          <p className="kd-panel-note">Open the surface in its session to review or reply.</p>
        )}
        {(surf.multi || surf.choices.length === 0) && rec && (
          <div className="kd-panel-surface-actions">
            <Button variant="primary" onClick={() => once(current, { surfaceReply: quickSurfaceReply(surf.id, rec) })}>
              Accept recommended
            </Button>
          </div>
        )}
      </div>
    );
  }
  return (
    <CardView
      key={current.card.id}
      card={current.card}
      inPlan={inPlan}
      answer={(_, a: CardAnswer) => once(current, a)}
      onHandOff={() => onOpen(current.card.id)}
    />
  );
}

/**
 * The menu-bar answer panel (plan M2, N3b2): the current waiting card with its session name and folder, a Skip control
 * when multiple cards wait, a row for whatever else waits, and a way into the window.
 */
export function Panel(props: {
  /** What waits on you and counts, in Needs you's order. */
  waiting: readonly Counted[];
  /** Session name and folder for a card so approvals and questions never ask blindly. */
  sessionOf?: (sessionId: string) => PanelSession | undefined;
  /** Sends the answer or surface reply; resolves false when it didn't land, so it can be answered again. */
  answer: (item: Waiting, answer: QueueAnswer) => Promise<boolean>;
  /** Brings the window forward, on this card when one is given. */
  onOpen: (id: string | null) => void;
  /** Why the last answer didn't land, if it didn't. */
  problem: string;
}) {
  const { waiting, sessionOf, answer, onOpen, problem } = props;
  const cards = cardsOf(waiting);
  // A card answered here waits for main's queue to drop it; a second click would only come back refused.
  const sent = useRef(new Set<string>());
  const [shownId, setShownId] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const once = (item: Waiting, a: QueueAnswer) => {
    if (sent.current.has(item.card.id)) return;
    sent.current.add(item.card.id);
    void answer(item, a).then((took) => {
      // A proposal comes back under its own id when nothing could start.
      if (!took || item.card.kind === "proposal") sent.current.delete(item.card.id);
      setSaid(took ? `${wordsOf(item).kind} answered.` : "");
    });
  };
  const found = shownId ? cards.findIndex((w) => w.card.id === shownId) : -1;
  const index = Math.max(found, 0);
  const current = cards[index];
  const more = current ? waiting.length - 1 : waiting.length;
  const session = current ? sessionOf?.(current.sessionId) : undefined;
  const skip = () => {
    const next = cards[(index + 1) % cards.length];
    if (next) setShownId(next.card.id);
  };
  return (
    <main className="kd-panel">
      <p className="kd-sr-only" aria-live="polite">
        {problem ? "" : said}
      </p>
      {current && session && (
        <header className="kd-panel-session">
          <StatusRing state="waiting" size={12} />
          <span className="kd-panel-session-name">{current.planTitle ?? session.name}</span>
          <span className="kd-panel-session-cwd" title={session.cwd}>
            {session.cwd}
          </span>
        </header>
      )}
      {waiting.length === 0 && <p className="kd-panel-note">Nothing needs you.</p>}
      {current && (
        <PanelBody
          current={current}
          inPlan={current.planTitle !== undefined || Boolean(session?.inPlan)}
          once={once}
          onOpen={onOpen}
        />
      )}
      {waiting.map(
        (e) =>
          !("sessionId" in e) && (
            <button key={e.card.id} type="button" className="kd-panel-entry" onClick={() => onOpen(e.card.id)}>
              <span className="kd-panel-entry-about">
                {wordsOf(e).kind} · {itemOf(e)}
              </span>
              <span className="kd-panel-entry-text">{wordsOf(e).row}</span>
            </button>
          ),
      )}
      {problem && (
        <p className="kd-panel-note" role="alert">
          {problem}
        </p>
      )}
      <footer className="kd-panel-foot">
        <span className="kd-panel-note">{more > 0 && `${more} ${current ? "more " : ""}waiting`}</span>
        <span className="kd-panel-foot-actions">
          {cards.length > 1 && (
            <Button variant="secondary" onClick={skip}>
              Skip
            </Button>
          )}
          <Button variant="secondary" onClick={() => onOpen(current?.card.id ?? null)}>
            Open MoonVane
          </Button>
        </span>
      </footer>
    </main>
  );
}
