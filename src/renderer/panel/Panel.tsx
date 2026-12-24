import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import type { CardAnswer } from "@moonvane/core/protocol";
import { useRef, useState } from "react";
import {
  buildId,
  mentionId,
  pushWords,
  quickSurfaceReply,
  type Waiting,
  type WaitingPush,
} from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { Choices } from "../../ui/components/Choices.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CardView } from "../chat/Cards.js";
import { buildWords } from "../needs-you/Build.js";
import type { QueueAnswer } from "../needs-you/outbox.js";

export type PanelSession = { name: string; cwd: string };

const counted = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);

/** How many of each wait beside the cards. */
type Beside = { pushes: number; mentions: number; builds: number; comments: number };

function footSummary(hasCard: boolean, waiting: number, { pushes, mentions, builds, comments }: Beside): string {
  if (hasCard) {
    const more = waiting - 1 + pushes + mentions + builds + comments;
    return more > 0 ? `${more} more waiting` : "";
  }
  const words = [
    ...counted(pushes, "push", "pushes"),
    ...counted(mentions, "mention", "mentions"),
    ...counted(builds, "failed build", "failed builds"),
    ...counted(comments, "comment", "comments"),
  ];
  return words.length > 0 ? `${new Intl.ListFormat("en-GB").format(words)} waiting` : "";
}

function PanelPushes({ pushes, onOpen }: { pushes: readonly WaitingPush[]; onOpen: (sessionId: string) => void }) {
  if (pushes.length === 0) return null;
  return (
    <section className="kd-panel-comments" aria-label="Your reviews">
      <h2 className="kd-panel-caps">Your reviews</h2>
      {pushes.map((p) => (
        <button key={p.sessionId} type="button" className="kd-panel-comment" onClick={() => onOpen(p.sessionId)}>
          <span className="kd-panel-comment-meta">{p.name}</span>
          <span className="kd-panel-comment-text">{pushWords(p.push)}</span>
        </button>
      ))}
    </section>
  );
}

function PanelMentions({ mentions, onOpen }: { mentions: readonly Discussion[]; onOpen: (id: string) => void }) {
  if (mentions.length === 0) return null;
  return (
    <section className="kd-panel-comments" aria-label="Mentions">
      <h2 className="kd-panel-caps">Mentions</h2>
      {mentions.map((d) => (
        <button key={mentionId(d)} type="button" className="kd-panel-comment" onClick={() => onOpen(mentionId(d))}>
          <span className="kd-panel-comment-meta">
            #{d.id} · {d.comment.author.name}
          </span>
          <span className="kd-panel-comment-text">{d.comment.text}</span>
        </button>
      ))}
    </section>
  );
}

function PanelBuilds({ builds, onOpen }: { builds: readonly ExplainedBuild[]; onOpen: (id: string) => void }) {
  if (builds.length === 0) return null;
  return (
    <section className="kd-panel-comments" aria-label="Failed builds">
      <h2 className="kd-panel-caps">Failed builds</h2>
      {builds.map((b) => (
        <button key={buildId(b)} type="button" className="kd-panel-comment" onClick={() => onOpen(buildId(b))}>
          <span className="kd-panel-comment-meta">{b.branch}</span>
          <span className="kd-panel-comment-text">{buildWords(b)}</span>
        </button>
      ))}
    </section>
  );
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
  hasMore,
  once,
  onOpen,
}: {
  current: Waiting | undefined;
  /** Pushes or comments stand under it. */
  hasMore: boolean;
  once: (item: Waiting, a: QueueAnswer) => void;
  onOpen: (id: string | null) => void;
}) {
  if (!current) return hasMore ? null : <p className="kd-panel-note">Nothing needs you.</p>;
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
        {surf.multi ? (
          <p className="kd-panel-note">You can pick more than one, in its session.</p>
        ) : (
          surf.choices.length > 0 && (
            <Choices
              choices={surf.choices}
              recommended={surf.recommended}
              keys={false}
              onPick={(choiceId) => once(current, { surfaceReply: quickSurfaceReply(surf.id, choiceId) })}
            />
          )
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
 * when multiple cards wait (or a screen sits first), any waiting pushes, mentions, failed builds and PR comments, and a way into the window.
 */
export function Panel(props: {
  waiting: readonly Waiting[];
  /** Pushes to the pull requests you review. */
  pushes?: readonly WaitingPush[];
  /** New mentions of you on work items. */
  mentions?: readonly Discussion[];
  /** The failed builds on your branches. */
  builds?: readonly ExplainedBuild[];
  /** New reviewer comments on your own pull requests, matching the menu-bar count. */
  comments?: readonly NewComment[];
  /** Session name and folder for a card so approvals and questions never ask blindly. */
  sessionOf?: (sessionId: string) => PanelSession | undefined;
  /** Sends the answer or surface reply; resolves false when it didn't land, so it can be answered again. */
  answer: (item: Waiting, answer: QueueAnswer) => Promise<boolean>;
  /** Brings the window forward, on this card when one is given. */
  onOpen: (id: string | null) => void;
  /** Why the last answer didn't land, if it didn't. */
  problem: string;
}) {
  const { waiting, pushes = [], mentions = [], builds = [], comments = [], sessionOf, answer, onOpen, problem } = props;
  // A card answered here waits for main's queue to drop it; a second click would only come back refused.
  const sent = useRef(new Set<string>());
  const [shownId, setShownId] = useState<string | null>(null);
  const once = (item: Waiting, a: QueueAnswer) => {
    if (sent.current.has(item.card.id)) return;
    sent.current.add(item.card.id);
    void answer(item, a).then((took) => {
      // A proposal comes back under its own id when nothing could start.
      if (!took || item.card.kind === "proposal") sent.current.delete(item.card.id);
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
      <PanelBody
        current={current}
        hasMore={pushes.length + mentions.length + builds.length + comments.length > 0}
        once={once}
        onOpen={onOpen}
      />
      <PanelPushes pushes={pushes} onOpen={onOpen} />
      <PanelMentions mentions={mentions} onOpen={onOpen} />
      <PanelBuilds builds={builds} onOpen={onOpen} />
      <PanelComments comments={comments} onOpen={() => onOpen(null)} />
      {problem && (
        <p className="kd-panel-note" role="alert">
          {problem}
        </p>
      )}
      <footer className="kd-panel-foot">
        <span className="kd-panel-note">
          {footSummary(current !== undefined, waiting.length, {
            pushes: pushes.length,
            mentions: mentions.length,
            builds: builds.length,
            comments: comments.length,
          })}
        </span>
        <span className="kd-panel-foot-actions">
          {waiting.length > 1 && (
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
