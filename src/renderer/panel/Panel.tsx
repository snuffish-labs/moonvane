import type { NewComment } from "@kladler/azure-devops/protocol";
import type { CardAnswer } from "@kladler/core/protocol";
import { useRef, useState } from "react";
import { quickSurfaceReply, type Waiting } from "../../cards.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CardView } from "../chat/Cards.js";
import type { QueueAnswer } from "../needs-you/outbox.js";

export type PanelSession = { name: string; cwd: string };

function footSummary(hasCard: boolean, waitingCount: number, commentCount: number): string {
  if (hasCard) {
    const more = waitingCount - 1 + commentCount;
    return more > 0 ? `${more} more waiting` : "";
  }
  if (commentCount > 0) return `${commentCount} ${commentCount === 1 ? "comment" : "comments"} waiting`;
  return "";
}

function PanelComments({ comments, onOpen }: { comments: readonly NewComment[]; onOpen: () => void }) {
  if (comments.length === 0) return null;
  return (
    <section className="kd-panel-comments" aria-label="Your pull requests">
      <h2 className="kd-panel-caps">Your pull requests</h2>
      {comments.map((c) => (
        <button
          key={`${c.organization}/${c.repositoryId}/${c.pull}/${c.thread}/${c.comment}`}
          type="button"
          className="kd-panel-comment"
          onClick={onOpen}
        >
          <span className="kd-panel-comment-meta">
            !{c.pull} · {c.author}
            {c.path ? ` · ${c.path}${c.line !== null ? `:${c.line}` : ""}` : ""}
          </span>
          <span className="kd-panel-comment-text">{c.text}</span>
        </button>
      ))}
    </section>
  );
}

function PanelBody({
  current,
  hasComments,
  once,
  onOpen,
}: {
  current: Waiting | undefined;
  hasComments: boolean;
  once: (item: Waiting, a: QueueAnswer) => void;
  onOpen: (cardId: string | null) => void;
}) {
  if (!current) return hasComments ? null : <p className="kd-panel-note">Nothing needs you.</p>;
  if (current.card.kind === "screen") {
    return <p className="kd-panel-note">A screen waits for your pick: {current.card.file}</p>;
  }
  if (current.card.kind === "surface") {
    const surf = current.card;
    return (
      <div className="kd-panel-surface">
        <p className="kd-panel-note">
          {surf.title}
          {surf.confidence ? ` · ${surf.confidence} confidence` : ""}
        </p>
        {surf.choices.length > 0 && (
          <div className="kd-card-actions">
            {surf.choices.map((choice) => (
              <Button
                key={choice.id}
                variant={surf.recommended === choice.id ? "primary" : "secondary"}
                onClick={() => once(current, { surfaceReply: quickSurfaceReply(surf.id, choice.id) })}
              >
                {choice.title}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <CardView
      key={current.card.id}
      card={current.card}
      answer={(_, a: CardAnswer) => once(current, a)}
      onHandOff={() => onOpen(current.card.id)}
    />
  );
}

/**
 * The menu-bar answer panel (plan M2, N3b2): the current waiting card with its session name and folder, a Skip control
 * when multiple cards wait (or a screen sits first), any waiting PR comments, and a way into the window.
 */
export function Panel(props: {
  waiting: readonly Waiting[];
  /** New reviewer comments on your own pull requests, matching the menu-bar count. */
  comments?: readonly NewComment[];
  /** Session name and folder for a card so approvals and questions never ask blindly. */
  sessionOf?: (sessionId: string) => PanelSession | undefined;
  /** Sends the answer or surface reply; resolves false when it didn't land, so it can be answered again. */
  answer: (item: Waiting, answer: QueueAnswer) => Promise<boolean>;
  /** Brings the window forward, on this card when one is given. */
  onOpen: (cardId: string | null) => void;
  /** Why the last answer didn't land, if it didn't. */
  problem: string;
}) {
  const { waiting, comments = [], sessionOf, answer, onOpen, problem } = props;
  // A card answered here waits for main's queue to drop it; a second click would only come back refused.
  const sent = useRef(new Set<string>());
  const [shownId, setShownId] = useState<string | null>(null);
  const once = (item: Waiting, a: QueueAnswer) => {
    if (sent.current.has(item.card.id)) return;
    sent.current.add(item.card.id);
    void answer(item, a).then((took) => {
      if (!took) sent.current.delete(item.card.id);
    });
  };
  const found = shownId ? waiting.findIndex((w) => w.card.id === shownId) : -1;
  const index = Math.max(found, 0);
  const current = waiting[index];
  const session = current ? sessionOf?.(current.sessionId) : undefined;
  const skip = () => {
    const next = waiting[(index + 1) % waiting.length];
    if (next) setShownId(next.card.id);
  };
  return (
    <main className="kd-panel">
      {current && session && (
        <header className="kd-panel-session">
          <StatusRing state="waiting" size={12} />
          <span className="kd-panel-session-name">{session.name}</span>
          <span className="kd-panel-session-cwd" title={session.cwd}>
            {session.cwd}
          </span>
        </header>
      )}
      <PanelBody current={current} hasComments={comments.length > 0} once={once} onOpen={onOpen} />
      <PanelComments comments={comments} onOpen={() => onOpen(null)} />
      {problem && (
        <p className="kd-panel-note" role="alert">
          {problem}
        </p>
      )}
      <footer className="kd-panel-foot">
        <span className="kd-panel-note">{footSummary(current !== undefined, waiting.length, comments.length)}</span>
        <span className="kd-panel-foot-actions">
          {waiting.length > 1 && (
            <Button variant="secondary" onClick={skip}>
              Skip
            </Button>
          )}
          <Button variant="secondary" onClick={() => onOpen(current?.card.id ?? null)}>
            Open Klådler
          </Button>
        </span>
      </footer>
    </main>
  );
}
