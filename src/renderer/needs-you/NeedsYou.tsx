import type { Discussion, ExplainedBuild, FailedStep, NewComment } from "@moonvane/azure-devops/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import {
  type AskedEntry,
  aboutOf,
  type Counted,
  type DecidedEntry,
  type Entry,
  type MentionEntry,
  type PastAsk,
  pushSentence,
  quickSurfaceReply,
  type SurfaceAsk,
  summaryOf,
  type Waiting,
  wordsOf,
} from "../../shared/cards.js";
import type { QueueOrder } from "../../shared/settings.js";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { Choices } from "../../ui/components/Choices.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { CardView } from "../chat/Cards.js";
import { useActiveInView } from "../in-view.js";
import { modKey, typing } from "../keys.js";
import { ageOf } from "../window/sessions.js";
import { Asked } from "./Asked.js";
import { BuildView, fixable, logUrl } from "./Build.js";
import { Earlier } from "./Earlier.js";
import type { QueueAnswer } from "./outbox.js";
import { Quiet } from "./Quiet.js";
import { CommentList, SaidView } from "./Said.js";

// Few have a cloud session that asks, so its card stays out of the window's first paint.
const CloudAskView = lazy(async () => ({ default: (await import("./Cloud.js")).CloudAskView }));

/** The order note beside "Needs you", matching Settings › Needs you & alerts › Order. */
const ORDER_LABEL: Record<QueueOrder, string> = {
  "least-sure": "least sure first, then oldest",
  oldest: "oldest first",
};

const isDecided = (item: Entry): item is DecidedEntry => "decided" in item;
const isAsked = (item: Entry): item is AskedEntry => "asked" in item;

/** What Needs you opens one at a time and ⌘J walks; what a coordinator decided has only its row. */
export type Listed = Exclude<Entry, DecidedEntry>;
type Kind = Listed["card"]["kind"];

/** The entries that open, in the list's order. */
export const listed = (queue: readonly Entry[]): readonly Listed[] => queue.filter((e): e is Listed => !isDecided(e));

function matchSurfacePickKey(e: KeyboardEvent, surface: SurfaceAsk): string | null {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || sheetOpen())
    return null;
  if (e.shiftKey && (e.key === "R" || e.key === "r")) return surface.recommended;
  if (!surface.multi && !e.shiftKey && e.key >= "1" && e.key <= "9")
    return surface.choices[Number(e.key) - 1]?.id ?? null;
  return null;
}

/**
 * A blocking DSL surface waiting on the user: supports 1-9 quick-pick choices, Shift+R accept recommended, or
 * opening the full interactive surface inside its session. A surface that takes several picks lists none here, since one
 * press would send the answer.
 */
function SurfaceAskView({
  surface,
  keys,
  onPick,
  onOpen,
}: {
  surface: SurfaceAsk;
  keys: boolean;
  onPick: (choiceId: string) => void;
  onOpen: () => void;
}) {
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      const choiceId = matchSurfacePickKey(e, surface);
      if (!choiceId) return;
      e.preventDefault();
      onPick(choiceId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, surface, onPick]);

  return (
    <Card label={surface.title}>
      <p className="kd-card-note">
        {surface.asker}
        {surface.confidence && ` · ${surface.confidence} confidence`}
      </p>
      {surface.multi ? (
        <p className="kd-card-note">You can pick more than one, in its session.</p>
      ) : surface.choices.length > 0 ? (
        <Choices choices={surface.choices} recommended={surface.recommended} keys onPick={onPick} />
      ) : (
        <p className="kd-card-note">Open the surface in its session to review or reply.</p>
      )}
      <footer className="kd-card-actions">
        {surface.recommended && (
          <Button variant="primary" kbd="⇧R" onClick={() => onPick(surface.recommended as string)}>
            Accept recommended
          </Button>
        )}
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          Open in session
        </Button>
      </footer>
    </Card>
  );
}

function OpenAskBody({
  item,
  covered,
  mac,
  answer,
  skip,
  onShowSession,
  onHandOff,
}: {
  item: Waiting;
  covered: boolean;
  mac: boolean;
  answer: (item: Waiting, answer: QueueAnswer) => void;
  skip: (() => void) | null;
  onShowSession: (sessionId: string) => void;
  onHandOff: (sessionId: string) => void;
}) {
  const { card } = item;
  if (card.kind === "surface") {
    return (
      <>
        <SurfaceAskView
          surface={card}
          keys={!covered}
          onPick={(choiceId) => answer(item, { surfaceReply: quickSurfaceReply(card.id, choiceId) })}
          onOpen={() => onShowSession(item.sessionId)}
        />
        {skip && (
          <div className="kd-needs-actions">
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <CardView
        card={card}
        keys={!covered}
        mac={mac}
        answer={(_, a) => answer(item, a)}
        onSkip={skip ?? undefined}
        onOpen={() => onShowSession(item.sessionId)}
        onHandOff={() => {
          answer(item, { compact: false });
          onHandOff(item.sessionId);
        }}
      />
      {card.kind !== "question" && card.kind !== "proposal" && (
        <div className="kd-needs-actions">
          <Button variant="quiet" kbd="↵" onClick={() => onShowSession(item.sessionId)}>
            Open
          </Button>
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** What an entry's way out of Needs you is called, and its key. */
function wayOf(item: Counted): { label: string; keys: string } {
  if ("build" in item) return { label: "Open the log", keys: "O" };
  if ("cloud" in item) return { label: "Open on claude.ai", keys: "↵" };
  if ("mention" in item) return { label: "Open the item", keys: "↵" };
  if ("push" in item) return { label: "Open the review", keys: "↵" };
  return { label: "comments" in item ? "Open the pull request" : "Show session", keys: "↵" };
}

/** The open entry, by what it is; `skip` is null with nothing to skip to. */
function OpenBody(props: {
  item: Counted;
  covered: boolean;
  mac: boolean;
  skip: (() => void) | null;
  answer: (item: Waiting, answer: QueueAnswer) => void;
  /** Goes where the entry is answered. */
  goTo: (item: Counted) => void;
  onNotNow: (item: MentionEntry) => void;
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  onShowSession: (sessionId: string) => void;
  onHandOff: (sessionId: string) => void;
}) {
  const { item, skip, goTo, onNotNow, onFix, ...rest } = props;
  if ("build" in item)
    return (
      <BuildView key={item.card.id} build={item.build} keys={!rest.covered} mac={rest.mac} onFix={onFix} skip={skip} />
    );
  if ("sessionId" in item) return <OpenAskBody item={item} skip={skip} {...rest} />;
  if ("cloud" in item)
    return (
      <Suspense fallback={null}>
        <CloudAskView ask={item.cloud} onOpen={() => goTo(item)} skip={skip} />
      </Suspense>
    );
  const said = { way: wayOf(item).label, onOpen: () => goTo(item), skip };
  if ("mention" in item) {
    const { title, comment } = item.mention;
    return <SaidView note={title} said={comment.text} {...said} onNotNow={() => onNotNow(item)} />;
  }
  if ("comments" in item) {
    const [{ author, title, text }, ...more] = item.comments;
    if (more.length === 0) return <SaidView note={`${author} on ${title}`} said={text} {...said} />;
    return (
      <SaidView note={null} said={wordsOf(item).title} {...said}>
        <CommentList comments={item.comments} />
      </SaidView>
    );
  }
  const { push } = item.push;
  return <SaidView note={push.by && `Pushed by ${push.by}`} said={pushSentence(push)} {...said} />;
}

/** Needs you's keys while an entry that is answered elsewhere is open; a mention can be set aside. */
const saidLegend = (item: Counted): [string[], string][] => [
  [["J", "K"], "move"],
  [["S"], "skip"],
  ...("mention" in item ? [[["X"], "not now"] satisfies [string[], string]] : []),
  [["↵"], wayOf(item).label.toLowerCase()],
];

/** Needs you's keys while a cloud session's question is open (board CL-asks): it is answered on claude.ai. */
const CLOUD_LEGEND: [string[], string][] = [
  [["J", "K"], "move"],
  [["↵"], "open on claude.ai"],
  [["S"], "skip"],
  [["U"], "undo"],
];

/** Needs you's keys while a failed build is open. */
const buildLegend = (build: ExplainedBuild, mac: boolean): [string[], string][] => [
  [["J", "K"], "move"],
  ...(fixable(build) ? [[[modKey(mac, "↵")], "fix in a session"] satisfies [string[], string]] : []),
  [["S"], "skip"],
  [["O"], "open the log"],
];

/** Needs you's keys while a question from a chat is open: it is answered there. */
const ASKED_LEGEND: [string[], string][] = [
  [["J", "K"], "move"],
  [["S"], "skip"],
  [["↵"], "answer in the chat"],
];

/** Needs you's keys while a coordinator's proposal is open. */
const proposalLegend = (mac: boolean): [string[], string][] => [
  [["J", "K"], "move"],
  [["E"], "edit a brief"],
  [[modKey(mac, "↵")], "start"],
  [["S"], "skip"],
  [["↵"], "open the coordinator"],
  [["U"], "undo"],
];

/** Needs you's keys, as the row under the cards lists them. */
const legendOf = (mac: boolean): [string[], string][] => [
  [["J", "K"], "move"],
  [["1–9"], "pick"],
  [[modKey(mac, "↵")], "answer"],
  [["S"], "skip"],
  [["↵"], "open session"],
  [["U"], "undo"],
];

function legendFor(item: Listed | undefined, mac: boolean): [string[], string][] {
  if (item && "build" in item) return buildLegend(item.build, mac);
  if (item && isAsked(item)) return ASKED_LEGEND;
  if (item?.card.kind === "proposal") return proposalLegend(mac);
  if (item && "cloud" in item) return CLOUD_LEGEND;
  if (item && !("sessionId" in item)) return saidLegend(item);
  // With no card open there is nothing to accept (board CO-needs-quiet).
  if (!item) return legendOf(mac);
  const keys =
    item.card.kind === "surface" && item.card.multi
      ? legendOf(mac).filter(([, does]) => does !== "pick")
      : legendOf(mac);
  return [...keys, [["⇧R"], "accept recommended"]];
}

/** Needs you's filter chips. Trust prompts count as approvals: both ask leave to go on. */
const FILTERS = [
  { value: "all", label: "All" },
  { value: "questions", label: "Questions" },
  { value: "approvals", label: "Approvals" },
  { value: "screens", label: "Screens" },
  { value: "devops", label: "DevOps" },
  { value: "cloud", label: "Cloud" },
] as const;
export type Filter = (typeof FILTERS)[number]["value"];

/** Which chip a card, or an earlier ask, falls under. */
const CHIP: Record<Kind | PastAsk["kind"], Filter> = {
  question: "questions",
  approval: "approvals",
  trust: "approvals",
  compact: "approvals",
  proposal: "approvals",
  screen: "screens",
  surface: "screens",
  mention: "devops",
  build: "devops",
  push: "devops",
  comments: "devops",
  cloud: "cloud",
  asked: "questions",
};

/** Whether the filter shows the card, or an earlier ask of its kind. */
export const fits = (card: { kind: Kind | PastAsk["kind"] }, filter: Filter) =>
  filter === "all" || CHIP[card.kind] === filter;

/** The cards the filter shows, in the queue's order. */
function filtered(queue: readonly Listed[], filter: Filter): readonly Listed[] {
  return filter === "all" ? queue : queue.filter((w) => fits(w.card, filter));
}

/** The card Needs you opens on: the open one among those the filter shows, else the oldest waiting card. */
export function landingCard(waiting: readonly Listed[], filter: Filter, open: string | null): Listed | undefined {
  const fitting = filtered(waiting, filter);
  // A filter that shows nothing shows no card either.
  return fitting.length === 0 ? waiting[0] : shownCard(fitting, open);
}

/**
 * ⌘J's card: the one after the card Needs you shows (none when it isn't shown, so the oldest), among the cards the
 * filter shows, or the oldest waiting card when it shows none.
 */
export function nextCard(
  waiting: readonly Listed[],
  filter: Filter,
  open: string | null,
  inView: boolean,
): Listed | undefined {
  const fitting = filtered(waiting, filter);
  if (fitting.length === 0) return waiting[0];
  const showing = inView ? shownCard(fitting, open) : undefined;
  return fitting[(showing ? fitting.indexOf(showing) + 1 : 0) % fitting.length];
}

/** The card Needs you shows open: the picked one while it waits, else the oldest. */
export function shownCard(queue: readonly Listed[], open: string | null): Listed | undefined {
  return queue.find((w) => w.card.id === open) ?? queue[0];
}

interface NeedsYouProps {
  /** All it lists, in main's order. */
  queue: readonly Entry[];
  /** Shows a session with its message box focused, to answer what Claude asked there. */
  onAnswerInChat: (sessionId: string) => void;
  /** Shows a coordinator's conversation at what it decided. */
  onLook: (sessionId: string) => void;
  /** Has home start a session that fixes a build, from its failed step. */
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  /** Why some of them may be missing, or null. */
  buildsTrouble: string | null;
  /** Opens a mention's work item. */
  onOpenItem: (mention: Discussion) => void;
  /** Opens claude.ai for a cloud session, where its question is answered. */
  onOpenCloud: (id: string) => void;
  /** Not now: the mention leaves Needs you, and stays in DevOps' Threads. */
  onNotNow: (mention: Discussion) => void;
  /** Answered cards still in the outbox, oldest first. */
  sending: readonly Waiting[];
  /** Settings › Needs you & alerts › Order: how main ordered `queue`. */
  order?: QueueOrder;
  /** The announcement for the last answer, from the outbox. */
  said: string;
  /** The open card's id; the oldest is open when it is null or gone. */
  open: string | null;
  onOpen: (cardId: string) => void;
  /** Puts an answer or surface reply in the outbox. */
  answer: (item: Waiting, answer: QueueAnswer) => void;
  /** Takes an answer back out of main's outbox. */
  undo: (cardId: string) => void;
  sessionName: (sessionId: string) => string;
  /** Shows a session: where a surface in the queue is replied to in full. */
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
  /** Opens a comment's pull request in the author view, on its thread. */
  onOpenComment: (comment: NewComment) => void;
  /** The asks that left the queue, newest first: the Earlier list below everything waiting. */
  earlier: readonly PastAsk[];
  /** Opens an earlier ask's Claude Code session. */
  onReopen: (claudeSession: string) => void;
}

/** The card `by` places after (1) or before (-1) the shown one, wrapping when `wrap` is set. */
function step(list: readonly Listed[], from: Listed | undefined, by: 1 | -1, wrap: boolean): Listed | undefined {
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
    onAnswerInChat,
    onLook,
    buildsTrouble,
    onFix,
    onOpenItem,
    onOpenCloud,
    onNotNow,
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
    onOpenComment,
    earlier,
    onReopen,
  } = props;
  const waited = ({ since }: Counted) => (since === null ? "—" : ageOf(Math.max(0, now - since)));
  const about = (item: Counted) => aboutOf(item, sessionName);
  const goTo = useCallback(
    (item: Listed) => {
      if ("build" in item) window.open(logUrl(item.build), "_blank", "noopener");
      else if ("mention" in item) onOpenItem(item.mention);
      else if ("comments" in item) onOpenComment(item.comments[0]);
      else if ("cloud" in item) onOpenCloud(item.cloud.id);
      else if (isAsked(item)) onAnswerInChat(item.asked.sessionId);
      else onShowSession("push" in item ? item.push.sessionId : item.sessionId);
    },
    [onOpenItem, onOpenComment, onOpenCloud, onAnswerInChat, onShowSession],
  );
  const entries = useMemo(() => listed(queue), [queue]);
  const decided = useMemo(() => queue.filter(isDecided), [queue]);
  const shown = useMemo(() => filtered(entries, filter), [entries, filter]);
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
  const setAside = useCallback(
    (item: Listed & { mention: Discussion }) => {
      // The next card takes its place, for the last one the one before; without it the oldest would open.
      const at = shown.indexOf(item);
      const next = shown[at + 1] ?? shown[at - 1];
      if (next) onOpen(next.card.id);
      onNotNow(item.mention);
    },
    [shown, onOpen, onNotNow],
  );
  useEffect(() => {
    if (covered) return;
    const inList = (t: EventTarget | null) => t instanceof Element && t.closest("[data-nav-list]") !== null;
    const go = (to: Listed | undefined) => {
      if (to && to !== current) onOpen(to.card.id);
    };
    // With no card open, the quiet rows are all there is to walk: J and K move the focus between their buttons.
    const walk = (by: 1 | -1) => {
      if (current) return go(step(shown, current, by, false));
      const looks = [...(section.current?.querySelectorAll<HTMLElement>(".kd-needs-quiet > button") ?? [])];
      looks[looks.findIndex((b) => b === document.activeElement) + by]?.focus();
    };
    const keys: Record<string, () => void> = {
      j: () => walk(1),
      k: () => walk(-1),
      s: () => go(after),
      "/": () => section.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(),
      // U undoes the newest answer still in the outbox.
      u: () => {
        if (newest !== undefined) undo(newest);
      },
    };
    // ↵ goes where the open card is answered; on a button, a field or an option, Enter stays theirs.
    if (current) keys["build" in current ? "o" : "Enter"] = () => goTo(current);
    const [quiet] = decided;
    if (!current && quiet) keys.Enter = () => onLook(quiet.decided.sessionId);
    if (current && "mention" in current) keys.x = () => setAside(current);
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
        inList(e.target) ||
        sheetOpen()
      )
        return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, current, after, newest, onOpen, undo, covered, goTo, setAside, decided, onLook]);
  const openCard = (item: Counted) => (
    <ContextMenu
      key={item.card.id}
      className="kd-needs-menu"
      top={{ kind: "none", label: `${wordsOf(item).kind} · ${about(item)}` }}
      groups={[
        [
          { ...("build" in item ? wayOf(item) : { label: "Open", keys: "↵" }), onSelect: () => goTo(item) },
          ...(shown.length > 1 ? [{ label: "Skip", keys: "S", onSelect: skip }] : []),
        ],
      ]}
    >
      <div id={`kd-needs-${item.card.id}`} className="kd-needs-open" tabIndex={-1} data-view-focus>
        <p className="kd-needs-card-head">
          <StatusRing state="waiting" size={12} />
          <span className="kd-needs-kind">
            {wordsOf(item).kind} · {about(item)}
          </span>
          <span className="kd-needs-age">{waited(item)}</span>
        </p>
        <OpenBody
          item={item}
          covered={covered}
          mac={mac}
          skip={shown.length > 1 ? skip : null}
          answer={answer}
          goTo={goTo}
          onNotNow={setAside}
          onFix={onFix}
          onShowSession={onShowSession}
          onHandOff={onHandOff}
        />
      </div>
    </ContextMenu>
  );
  const foldedRow = (item: Counted) => (
    <ContextMenu
      key={item.card.id}
      className="kd-needs-menu"
      top={{ kind: "none", label: `${wordsOf(item).kind} · ${about(item)}` }}
      groups={[
        [
          { label: "Open", onSelect: () => onOpen(item.card.id) },
          { label: wayOf(item).label, onSelect: () => goTo(item) },
        ],
      ]}
    >
      <button type="button" className="kd-needs-row" onClick={() => onOpen(item.card.id)}>
        <StatusRing state="waiting" size={12} />
        <span className="kd-needs-kind">{wordsOf(item).kind}</span>
        <span className="kd-needs-row-text">{wordsOf(item).row}</span>
        <span className="kd-needs-row-session kd-needs-row-about" title={about(item)}>
          <span>{about(item)}</span> · {waited(item)}
        </span>
      </button>
    </ContextMenu>
  );
  /** The entries of `these` kinds: the open one as its card, the rest folded to a row. */
  const rows = (these: (item: Counted) => boolean) =>
    shown.map((item) => {
      if (isAsked(item) || !these(item)) return null;
      return item === current ? openCard(item) : foldedRow(item);
    });
  const under = (title: string, these: (item: Counted) => boolean) =>
    shown.some((item) => !isAsked(item) && these(item)) && (
      <section className="kd-needs-pulls" aria-label={title}>
        <h2 className="kd-needs-pulls-title">{title}</h2>
        {rows(these)}
      </section>
    );
  const nothing = entries.length + sending.length === 0;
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
            {f.label} <span className="kd-needs-count">{filtered(entries, f.value).length}</span>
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
      {nothing && decided.length > 0 && <p className="kd-needs-empty">Nothing needs you.</p>}
      {nothing && decided.length === 0 && (
        <EmptyState
          scene="calm"
          line="Nothing needs you. Questions, approvals and screens from your sessions land here."
        >
          <Button variant="secondary" kbd={modKey(mac, "N")} onClick={onNewSession}>
            New session
          </Button>
        </EmptyState>
      )}
      {entries.length > 0 && shown.length === 0 && (
        <p className="kd-needs-empty">Nothing here. {entries.length} waiting under All.</p>
      )}
      {rows((item) => !("push" in item || "comments" in item))}
      {buildsTrouble && <p className="kd-needs-empty">Some failed builds may be missing. {buildsTrouble}</p>}
      <Asked
        entries={shown.filter(isAsked)}
        open={current?.card.id}
        sessionName={sessionName}
        now={now}
        onOpen={onOpen}
        onAnswer={onAnswerInChat}
        skip={shown.length > 1 ? skip : null}
      />
      {under("Your reviews", (item) => "push" in item)}
      {under("Your pull requests", (item) => "comments" in item)}
      <Quiet rows={decided} sessionName={sessionName} now={now} onLook={onLook} />
      {shown.length + decided.length > 0 && (
        <p className="kd-needs-legend">
          {legendFor(current, mac).map(([keys, what]) => (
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
