import type { NewComment } from "@kladler/azure-devops/protocol";
import type { CardAnswer } from "@kladler/core/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useEffect, useMemo, useRef } from "react";
import { type Ask, type PastAsk, type ScreenAsk, summaryOf, type Waiting } from "../../cards.js";
import type { QueueOrder } from "../../settings.js";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CardView } from "../chat/Cards.js";
import { useActiveInView } from "../in-view.js";
import { modKey, typing } from "../keys.js";
import { ageOf } from "../window/sessions.js";
import { Earlier } from "./Earlier.js";

/** The order note beside "Needs you", matching Settings › Needs you & alerts › Order. */
const ORDER_LABEL: Record<QueueOrder, string> = {
  "least-sure": "least sure first, then oldest",
  oldest: "oldest first",
};

/** Where a comment is: its file and line, its file, or the whole pull request. */
const placeOf = (c: NewComment) =>
  c.path === null ? "" : c.line ? `${c.path.slice(c.path.lastIndexOf("/") + 1)}:${c.line}` : c.path;

/** What a card asks for, as its row and the open card's head name it (board C-queue). */
const KIND: Record<Ask["kind"], string> = {
  question: "Question",
  approval: "Approve",
  trust: "Trust",
  compact: "Compact",
  screen: "Screen",
};

/**
 * A screen that waits in vc (board G-Needs): who asked and how sure Claude is. Its pick, comments and drawings
 * happen on the screen itself, so the card opens its session.
 */
function ScreenView({ screen, onOpen }: { screen: ScreenAsk; onOpen: () => void }) {
  return (
    <Card label={screen.file}>
      <p className="kd-card-note">
        {screen.asker}
        {screen.confidence && ` · ${screen.confidence} confidence`}
      </p>
      <p className="kd-card-note">Pick on the screen in its session: comment, draw or compare there.</p>
      <footer className="kd-card-actions">
        <Button variant="primary" kbd="↵" onClick={onOpen}>
          Open in session
        </Button>
      </footer>
    </Card>
  );
}

/** Needs you's keys, as the row under the cards lists them. */
const legendOf = (mac: boolean): [string[], string][] => [
  [["J", "K"], "move"],
  [["1–9"], "pick"],
  [[modKey(mac, "↵")], "answer"],
  [["S"], "skip"],
  [["↵"], "open session"],
  [["U"], "undo"],
  [["⇧R"], "accept recommended"],
];

/** Needs you's filter chips. Trust prompts count as approvals: both ask leave to go on. */
const FILTERS = [
  { value: "all", label: "All" },
  { value: "questions", label: "Questions" },
  { value: "approvals", label: "Approvals" },
  { value: "screens", label: "Screens" },
] as const;
export type Filter = (typeof FILTERS)[number]["value"];

/** Which chip a card falls under. */
const CHIP: Record<Ask["kind"], Filter> = {
  question: "questions",
  approval: "approvals",
  trust: "approvals",
  compact: "approvals",
  screen: "screens",
};

/** Whether the filter shows the card, or an earlier ask of its kind. */
export const fits = (card: Pick<Ask, "kind">, filter: Filter) => filter === "all" || CHIP[card.kind] === filter;

/** The cards the filter shows, in the queue's order. */
function filtered(queue: readonly Waiting[], filter: Filter): readonly Waiting[] {
  return filter === "all" ? queue : queue.filter((w) => fits(w.card, filter));
}

/** The card Needs you opens on: the open one among those the filter shows, else the oldest waiting card. */
export function landingCard(waiting: readonly Waiting[], filter: Filter, open: string | null): Waiting | undefined {
  const fitting = filtered(waiting, filter);
  // A filter that shows nothing shows no card either.
  return fitting.length === 0 ? waiting[0] : shownCard(fitting, open);
}

/**
 * ⌘J's card: the one after the card Needs you shows (none when it isn't shown, so the oldest), among the cards the
 * filter shows, or the oldest waiting card when it shows none.
 */
export function nextCard(
  waiting: readonly Waiting[],
  filter: Filter,
  open: string | null,
  inView: boolean,
): Waiting | undefined {
  const fitting = filtered(waiting, filter);
  if (fitting.length === 0) return waiting[0];
  const showing = inView ? shownCard(fitting, open) : undefined;
  return fitting[(showing ? fitting.indexOf(showing) + 1 : 0) % fitting.length];
}

/** The card Needs you shows open: the picked one while it waits, else the oldest. */
export function shownCard(queue: readonly Waiting[], open: string | null): Waiting | undefined {
  return queue.find((w) => w.card.id === open) ?? queue[0];
}

interface NeedsYouProps {
  /** The cards still waiting: main's queue less the answers in the outbox. */
  queue: readonly Waiting[];
  /** Answered cards still in the outbox, oldest first. */
  sending: readonly Waiting[];
  /** Settings › Needs you & alerts › Order: how main ordered `queue`. */
  order?: QueueOrder;
  /** The announcement for the last answer, from the outbox. */
  said: string;
  /** The open card's id; the oldest is open when it is null or gone. */
  open: string | null;
  onOpen: (cardId: string) => void;
  /** Puts an answer in the outbox. */
  answer: (item: Waiting, answer: CardAnswer) => void;
  /** Takes an answer back out of main's outbox. */
  undo: (cardId: string) => void;
  sessionName: (sessionId: string) => string;
  /** Shows a session: where a screen in the queue is picked. */
  onShowSession: (sessionId: string) => void;
  /** A held compact's Hand off: the handoff sheet for that session (HO4d). */
  onHandOff: (sessionId: string) => void;
  /** With nothing waiting, New session (⌘N): the sheet that starts one. */
  onNewSession: () => void;
  mac: boolean;
  /** The window's clock, for how long each card has waited. */
  now: number;
  /** A sheet is open over the view: its keys are the sheet's. */
  covered?: boolean;
  /** The chip picked; the window holds it so that ⌘J walks the cards the view shows. */
  filter: Filter;
  onFilter: (filter: Filter) => void;
  /** New reviewer comments on your own pull requests (plan M6, YP8), listed below the cards until you open the PR. */
  comments: readonly NewComment[];
  /** Opens a comment's pull request in the author view, on its thread. */
  onOpenComment: (comment: NewComment) => void;
  /** The asks that left the queue, newest first: the Earlier list below everything waiting. */
  earlier: readonly PastAsk[];
  /** Opens an earlier ask's Claude Code session. */
  onReopen: (claudeSession: string) => void;
}

/** The card `by` places after (1) or before (-1) the shown one, wrapping when `wrap` is set. */
function step(list: readonly Waiting[], from: Waiting | undefined, by: 1 | -1, wrap: boolean): Waiting | undefined {
  if (from === undefined) return undefined;
  const at = list.indexOf(from) + by;
  if (wrap) return list[(at + list.length) % list.length];
  return list[at];
}

/**
 * Needs you (plan steps 4b, N1, N2): every session's open cards, oldest first, one open at a time and the rest folded
 * to a row, narrowed by the filter chips. J and K open the next and previous card, S skips to the next one, wrapping,
 * and / focuses the chips; an open question takes 1–9, ⇧R and ⌘↵. An answer waits in main's outbox, folded with Undo
 * (U), before it is sent; each step is announced.
 */
export function NeedsYou(props: NeedsYouProps) {
  const {
    queue,
    sending,
    order = "least-sure",
    said,
    open,
    onOpen,
    answer,
    undo,
    sessionName,
    onShowSession,
    onHandOff,
    onNewSession,
    mac,
    now,
    covered = false,
    filter,
    onFilter,
    comments,
    onOpenComment,
    earlier,
    onReopen,
  } = props;
  const waited = (item: Waiting) => ageOf(Math.max(0, now - item.since));
  const shown = useMemo(() => filtered(queue, filter), [queue, filter]);
  const section = useRef<HTMLElement>(null);
  const current = shownCard(shown, open);
  // J, K and S open a card in place without moving focus, so nothing else would bring it into sight.
  useActiveInView(current && `kd-needs-${current.card.id}`);
  const newest = sending.at(-1)?.card.id;
  // Skip's card: the next one, wrapping to the first.
  const after = step(shown, current, 1, true);
  const skip = () => {
    if (after && after !== current) onOpen(after.card.id);
  };
  useEffect(() => {
    if (covered) return;
    const inList = (t: EventTarget | null) => t instanceof Element && t.closest("[data-nav-list]") !== null;
    const go = (to: Waiting | undefined) => {
      if (to && to !== current) onOpen(to.card.id);
    };
    const keys: Record<string, () => void> = {
      j: () => go(step(shown, current, 1, false)),
      k: () => go(step(shown, current, -1, false)),
      s: () => go(after),
      "/": () => section.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(),
      // U undoes the newest answer still in the outbox.
      u: () => {
        if (newest !== undefined) undo(newest);
      },
    };
    // ↵ opens the open card's session; on a button, a field or an option, Enter stays theirs.
    if (current) keys.Enter = () => onShowSession(current.sessionId);
    const onKey = (e: KeyboardEvent) => {
      const act = keys[e.key];
      if (
        e.key === "Enter" &&
        e.target instanceof Element &&
        e.target.closest("button, input, textarea, select, a, label")
      )
        return;
      // A held key would undo one answer after another, or run through the cards. In the sidebar, j/k walk its rows.
      if (
        !act ||
        e.defaultPrevented ||
        e.repeat ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        typing(e.target) ||
        inList(e.target)
      )
        return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, current, after, newest, onOpen, undo, covered, onShowSession]);
  return (
    <section ref={section} className="kd-needs" aria-labelledby="kd-needs-title">
      <header className="kd-needs-head">
        <h1 id="kd-needs-title" className="kd-needs-title">
          Needs you
        </h1>
        <span className="kd-needs-order">{ORDER_LABEL[order]}</span>
      </header>
      <p className="kd-needs-said" aria-live="polite">
        {said}
      </p>
      <RadioGroup
        className="kd-needs-chips"
        aria-label="Show"
        value={filter}
        onValueChange={(v) => onFilter(FILTERS.find((f) => f.value === v)?.value ?? "all")}
      >
        {FILTERS.map((f) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={f.value} className="kd-needs-chip">
            <Radio value={f.value} className="kd-sr-only" />
            {f.label} <span className="kd-needs-count">{filtered(queue, f.value).length}</span>
          </label>
        ))}
      </RadioGroup>
      {sending.map((item) => (
        <ContextMenu
          key={item.card.id}
          className="kd-needs-menu"
          top={{ kind: "none", label: `Sending · ${sessionName(item.sessionId)}` }}
          groups={[
            [
              {
                label: "Undo",
                ...(item.card.id === newest ? { keys: "U" } : {}),
                onSelect: () => undo(item.card.id),
              },
              { label: "Show session", onSelect: () => onShowSession(item.sessionId) },
            ],
          ]}
        >
          <div className="kd-needs-row kd-needs-sent">
            <StatusRing state="done" size={14} />
            <span className="kd-needs-row-text">{summaryOf(item.card)}</span>
            <span className="kd-needs-row-session">Sending · {sessionName(item.sessionId)}</span>
            <Button
              variant="quiet"
              {...(item.card.id === newest ? { kbd: "U" } : {})}
              onClick={() => undo(item.card.id)}
            >
              Undo
            </Button>
          </div>
        </ContextMenu>
      ))}
      {queue.length === 0 && sending.length === 0 && comments.length === 0 && (
        <EmptyState
          scene="calm"
          line="Nothing needs you. Questions, approvals and screens from your sessions land here."
        >
          <Button variant="secondary" kbd={modKey(mac, "N")} onClick={onNewSession}>
            New session
          </Button>
        </EmptyState>
      )}
      {queue.length > 0 && shown.length === 0 && (
        <p className="kd-needs-empty">Nothing here. {queue.length} waiting under All.</p>
      )}
      {shown.map((item) =>
        item === current ? (
          <ContextMenu
            key={item.card.id}
            className="kd-needs-menu"
            top={{ kind: "none", label: `${KIND[item.card.kind]} · ${sessionName(item.sessionId)}` }}
            groups={[
              [
                { label: "Open", keys: "↵", onSelect: () => onShowSession(item.sessionId) },
                ...(shown.length > 1 ? [{ label: "Skip", keys: "S", onSelect: skip }] : []),
              ],
            ]}
          >
            <div id={`kd-needs-${item.card.id}`} className="kd-needs-open" tabIndex={-1} data-view-focus>
              <p className="kd-needs-card-head">
                <StatusRing state="waiting" size={12} />
                <span className="kd-needs-kind">
                  {KIND[item.card.kind]} · {sessionName(item.sessionId)}
                </span>
                <span className="kd-needs-age">{waited(item)}</span>
              </p>
              {item.card.kind === "screen" ? (
                <ScreenView screen={item.card} onOpen={() => onShowSession(item.sessionId)} />
              ) : (
                <CardView
                  card={item.card}
                  keys={!covered}
                  mac={mac}
                  answer={(_, a) => answer(item, a)}
                  onSkip={shown.length > 1 ? skip : undefined}
                  onOpen={() => onShowSession(item.sessionId)}
                  onHandOff={() => {
                    answer(item, { compact: false });
                    onHandOff(item.sessionId);
                  }}
                />
              )}
              {/* A question holds Open and Skip in its answer row; an approval or a trust card gets them below. */}
              {item.card.kind !== "screen" && item.card.kind !== "question" && (
                <div className="kd-needs-actions">
                  <Button variant="quiet" kbd="↵" onClick={() => onShowSession(item.sessionId)}>
                    Open
                  </Button>
                  {shown.length > 1 && (
                    <Button variant="secondary" kbd="S" onClick={skip}>
                      Skip
                    </Button>
                  )}
                </div>
              )}
              {item.card.kind === "screen" && shown.length > 1 && (
                <div className="kd-needs-actions">
                  <Button variant="secondary" kbd="S" onClick={skip}>
                    Skip
                  </Button>
                </div>
              )}
            </div>
          </ContextMenu>
        ) : (
          <ContextMenu
            key={item.card.id}
            className="kd-needs-menu"
            top={{ kind: "none", label: `${KIND[item.card.kind]} · ${sessionName(item.sessionId)}` }}
            groups={[
              [
                { label: "Open", onSelect: () => onOpen(item.card.id) },
                { label: "Show session", onSelect: () => onShowSession(item.sessionId) },
              ],
            ]}
          >
            <button type="button" className="kd-needs-row" onClick={() => onOpen(item.card.id)}>
              <StatusRing state="waiting" size={12} />
              <span className="kd-needs-kind">{KIND[item.card.kind]}</span>
              <span className="kd-needs-row-text">{summaryOf(item.card)}</span>
              <span className="kd-needs-row-session">
                {sessionName(item.sessionId)} · {waited(item)}
              </span>
            </button>
          </ContextMenu>
        ),
      )}
      {comments.length > 0 && (
        <section className="kd-needs-pulls" aria-label="Your pull requests">
          <h2 className="kd-needs-pulls-title">Your pull requests</h2>
          {comments.map((c) => (
            <button
              key={`${c.organization}/${c.repositoryId}/${c.pull}/${c.thread}/${c.published}`}
              type="button"
              className="kd-needs-row"
              onClick={() => onOpenComment(c)}
            >
              <span className="kd-needs-kind">Comment</span>
              <span className="kd-needs-row-text">
                {c.author}: {c.text}
              </span>
              <span className="kd-needs-row-session">
                !{c.pull} {placeOf(c)} · {c.published ? ageOf(Math.max(0, now - Date.parse(c.published))) : "—"}
              </span>
            </button>
          ))}
        </section>
      )}
      {shown.length > 0 && (
        <p className="kd-needs-legend">
          {legendOf(mac).map(([keys, what]) => (
            <span key={what}>
              {keys.map((k) => (
                <Kbd key={k} keys={k} />
              ))}{" "}
              {what}
            </span>
          ))}
        </p>
      )}
      <Earlier asks={earlier.filter((a) => fits(a, filter))} onReopen={onReopen} now={now} />
    </section>
  );
}
