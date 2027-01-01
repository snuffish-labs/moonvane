import type { Discussion, ExplainedBuild, FailedStep, NewComment } from "@moonvane/azure-devops/protocol";
import type { ProposalCard } from "@moonvane/core/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  aboutOf,
  type Counted,
  commandOf,
  type DecidedEntry,
  type Entry,
  type PastAsk,
  placeOf,
  pushSentence,
  quickSurfaceReply,
  type SurfaceAsk,
  summaryOf,
  type Waiting,
  wordsOf,
} from "../../shared/cards.js";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { Place } from "../../shared/place.js";
import type { QueueOrder } from "../../shared/settings.js";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { ActionsSlot, CardActions } from "../../ui/components/CardActions.js";
import { isLong } from "../../ui/components/Change.js";
import { Choices } from "../../ui/components/Choices.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { recommended } from "../../ui/components/QuestionCard.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { actOf, type Chips, isKey, useKeys } from "../bound-keys.js";
import { CardView } from "../chat/Cards.js";
import { ageOf } from "../clock.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { useActiveInView } from "../in-view.js";
import { modKey, typing } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { useWindow } from "../list/room.js";
import { usePanelSize, useWidth } from "../panel-size.js";
import { fixable, logUrl } from "../parts/FailedBuild.js";
import { Nowhere } from "../places/Nowhere.js";
import { narrowTo } from "../places/narrowed.js";
import { stepTabs } from "../tabs.js";
import { moveBy } from "../window/focus.js";
import type { Go } from "../window/route.js";
import { AskedView } from "./Asked.js";
import { AskText } from "./AskText.js";
import { BuildView } from "./Build.js";
import { Earlier } from "./Earlier.js";
import { EntryHead, EntryRow } from "./EntryRow.js";
import { Foot, wayOf } from "./Foot.js";
import type { QueueAnswer } from "./outbox.js";
import { PastBeside, type ReadAround } from "./Past.js";
import {
  FILTERS,
  type Filter,
  filtered,
  fits,
  groupsOf,
  isPast,
  type Listed,
  linkIn,
  listed,
  type NeedsYouAt,
  pastName,
  shownCard,
} from "./place.js";
import { Quiet } from "./Quiet.js";
import { SaidView } from "./Said.js";
import { answeredAt } from "./ways.js";

// Few have a cloud session that asks, so its card stays out of the window's first paint.
const CloudAskView = lazyView(async () => (await import("./Cloud.js")).CloudAskView);
const Mentioned = lazyView(async () => (await import("./Words.js")).Mentioned);
const Commented = lazyView(async () => (await import("./Words.js")).Commented);
const CommentList = lazyView(async () => (await import("./Words.js")).CommentList);

/** From here the window has room for what the open entry is about, beside it. */
const ABOUT_ROOM = "(min-width: 2400px)";

/** How the sessions' cards are ordered, matching Settings › Needs you & alerts › Order. */
const ORDER_LABEL: Record<QueueOrder, string> = {
  "least-sure": "least sure first, then oldest",
  oldest: "oldest first",
};

/** The open entry with its bar, and what the window has room for beside them. */
const READING = ".kd-needs-read, .kd-needs-about";
/** What ⇥ goes to beside the list. */
const CONTROL = ["a[href]", "button:not(:disabled)", "input", "textarea", '[tabindex="0"]']
  .map((c) => `.kd-needs-read ${c}:not([tabindex="-1"], .kd-needs-open)`)
  .join();

/** The row of what is open under this name. */
const rowNamed = (open: string) => document.getElementById(`kd-needs-${open}`);

/** Whether `at` is in a list outside the view, such as the sidebar's, whose keys walk its own rows. */
const inOtherList = (at: Element, view: Element | null) => {
  const list = at.closest("[data-nav-list]");
  return list !== null && !view?.contains(list);
};

/** Whether ⇥ steps the chips from here: from them, the open entry as a whole, or what is around the view. */
const stepsFrom = (at: Element, view: Element) =>
  at.closest(".kd-needs-chips") !== null || at.matches(".kd-needs-open") || at.contains(view);

/**
 * Where L goes, into what stands beside the list, whose controls ⇥ then goes through, and H, to the open entry's row or
 * else the first: from there ⇥ goes on over the rows.
 */
function crossing(key: string, at: Element, view: Element, open: string | undefined): HTMLElement | null {
  if (key === "h" && !at.closest(".kd-needs-row"))
    return (
      (open === undefined ? null : rowNamed(open)) ??
      view.querySelector<HTMLElement>(".kd-needs-row:not(:disabled, .kd-needs-sent)")
    );
  if (key === "l" && (!at.closest(READING) || at.matches(".kd-needs-open")))
    return view.querySelector<HTMLElement>(CONTROL);
  return null;
}

/** The keys that move about in the view: ⇥ and ⇧⇥ from chip to chip, and L and H to what stands beside the list and to the list. */
function useMoves(
  view: RefObject<HTMLElement | null>,
  covered: boolean,
  filter: Filter,
  onFilter: (filter: Filter) => void,
  open: string | undefined,
) {
  useEffect(() => {
    if (covered) return;
    const step = (e: KeyboardEvent, at: Element) => {
      const values = FILTERS.map((f) => f.value);
      if (!stepTabs(e, values, filter, (next) => flushSync(() => onFilter(next)))) return;
      // A chip with nothing under it took the open entry away, and the focus with it.
      const to = at.closest(".kd-needs-chips") ? '.kd-needs-chips [aria-checked="true"]' : ".kd-needs-open";
      view.current?.querySelector<HTMLElement>(to)?.focus({ preventScroll: true });
    };
    const cross = (e: KeyboardEvent, at: Element, inView: Element) => {
      const to = e.metaKey || e.ctrlKey || e.altKey ? null : crossing(e.key, at, inView, open);
      if (!to) return;
      e.preventDefault();
      to.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      const { target: at } = e;
      if (!view.current || !(at instanceof Element) || e.defaultPrevented || typing(at) || layerOpen()) return;
      if (inOtherList(at, view.current)) return;
      if (e.key !== "Tab") cross(e, at, view.current);
      else if (stepsFrom(at, view.current)) step(e, at);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, covered, filter, onFilter, open]);
}

const isDecided = (item: Entry): item is DecidedEntry => "decided" in item;

function matchSurfacePickKey(e: KeyboardEvent, surface: SurfaceAsk, mac: boolean): string | null {
  if (e.defaultPrevented || e.repeat || typing(e.target) || layerOpen()) return null;
  if (isKey(e, "question.recommended", mac)) return surface.recommended;
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (!surface.multi && !e.shiftKey && e.key >= "1" && e.key <= "9")
    return surface.choices[Number(e.key) - 1]?.id ?? null;
  return null;
}

/**
 * A blocking DSL surface waiting on the user: supports 1-9 quick-pick choices, a key that accepts the recommended one, or
 * opening the full interactive surface inside its session. A surface that takes several picks lists none here, since one
 * press would send the answer.
 */
function SurfaceAskView({
  surface,
  keys,
  mac,
  onPick,
}: {
  surface: SurfaceAsk;
  keys: boolean;
  mac: boolean;
  onPick: (choiceId: string) => void;
}) {
  const chips = useKeys(mac);
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      const choiceId = matchSurfacePickKey(e, surface, mac);
      if (!choiceId) return;
      e.preventDefault();
      onPick(choiceId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, surface, mac, onPick]);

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
      {surface.recommended && (
        <CardActions className="kd-card-actions">
          <Button
            variant="primary"
            kbd={chips("question.recommended")}
            onClick={() => onPick(surface.recommended as string)}
          >
            Accept recommended
          </Button>
        </CardActions>
      )}
    </Card>
  );
}

/** The open entry, by what it is. Its answers stand in the bar under it, as `CardActions` puts them there. */
function OpenBody(props: {
  item: Listed;
  covered: boolean;
  mac: boolean;
  inPlan: (sessionId: string) => boolean;
  now: number;
  answer: (item: Waiting, answer: QueueAnswer) => void;
  picture: NeedsYouProps["picture"];
  /** The link in it that you came back to. */
  back: string | null;
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  onHandOff: (sessionId: string) => boolean | void;
}) {
  const { item, covered, mac, inPlan, now, answer, picture, back, onFix, onHandOff } = props;
  if ("asked" in item) return <AskedView entry={item} now={now} />;
  if ("plan" in item) return <p className="kd-needs-plan-body">{item.plan.message}</p>;
  if ("build" in item) return <BuildView build={item.build} keys={!covered} mac={mac} onFix={onFix} />;
  if ("cloud" in item)
    return (
      <Suspense fallback={null}>
        <CloudAskView ask={item.cloud} />
      </Suspense>
    );
  if ("mention" in item) {
    const { title, comment } = item.mention;
    return (
      <SaidView title={title} from={comment.author.name}>
        <Mentioned mention={item.mention} {...{ picture, back }} />
      </SaidView>
    );
  }
  if ("comments" in item) {
    const [first, ...more] = item.comments;
    if (more.length === 0)
      return (
        <SaidView title={first.title} from={first.author}>
          <Commented comment={first} {...{ picture, back }} />
        </SaidView>
      );
    return (
      <SaidView title={wordsOf(item).title} from={null}>
        <CommentList comments={item.comments} {...{ picture, back }} />
      </SaidView>
    );
  }
  if ("push" in item) {
    const { push } = item.push;
    return <SaidView title={pushSentence(push)} from={push.by && `Pushed by ${push.by}`} />;
  }
  const { card } = item;
  if (card.kind === "surface")
    return (
      <SurfaceAskView
        surface={card}
        keys={!covered}
        mac={mac}
        onPick={(choiceId) => answer(item, { surfaceReply: quickSurfaceReply(card.id, choiceId) })}
      />
    );
  return (
    <CardView
      card={card}
      keys={!covered}
      mac={mac}
      inPlan={inPlan(item.sessionId)}
      answer={(_, a) => answer(item, a)}
      onHandOff={() => {
        if (onHandOff(item.sessionId) === false) return;
        answer(item, { compact: false });
      }}
    />
  );
}

/** The list's width and that of what the open entry is about, in pixels, and what the entry keeps (DESIGN.md › Divider). */
const LIST = { min: 300, max: 640 };
const ABOUT = { min: 320, max: 960 };
const ENTRY = { least: 340, leastWide: 600, usual: 1160 };

const within = ({ min, max }: { min: number; max: number }, room: number) => Math.max(min, Math.min(max, room));

/** The list, the open entry and what it is about. The sizes live here, so a drag draws none of them again. */
function Parts({ children }: { children: ReactNode }) {
  const parts = useRef<HTMLDivElement>(null);
  const wide = useWindow("(min-width: 2000px)");
  const room = useWindow(ABOUT_ROOM);
  // No limit until it is drawn.
  const width = useWidth(parts) || Number.POSITIVE_INFINITY;
  const listMax = within(LIST, width - (room ? ENTRY.leastWide + ABOUT.min : ENTRY.least));
  const list = usePanelSize("needs-list", { usual: wide ? 520 : 376, min: LIST.min, max: listMax });
  const about = usePanelSize("needs-about", {
    // All that the entry leaves.
    usual: Math.max(480, width - list.value - ENTRY.usual),
    min: ABOUT.min,
    max: within(ABOUT, width - list.value - ENTRY.leastWide),
  });
  const style = { "--needs-list": `${list.value}px`, "--needs-about": `${about.value}px` } as CSSProperties;
  return (
    <div ref={parts} className="kd-needs-parts" style={style}>
      {children}
      <Divider {...list} className="kd-needs-divider" what="needs you list" dir="row" step={16} />
      {room && (
        <Divider {...about} className="kd-needs-about-divider" what="about panel" dir="row" side="after" step={16} />
      )}
    </div>
  );
}

/** What the open entry is about, where the window has room for it. */
function Beside({
  item,
  back,
  about,
}: {
  item: Listed | undefined;
  back: string | null;
  about: NeedsYouProps["about"];
}) {
  const room = useWindow(ABOUT_ROOM);
  return item && room ? about(item, back) : null;
}

/** Beside the list while no entry that waits is open: an earlier ask, or that there is nothing. */
function NoneWaiting(props: {
  past: ReactNode;
  /** The shown place has nothing, and others have. */
  nowhere: { name: string; elsewhere: number } | null;
  /** How many wait that the picked chip leaves out. */
  hidden: number;
  onAll: () => void;
  /** New session's key. */
  newSession: string;
  onNewSession: () => void;
}) {
  const { past, nowhere, hidden, onAll, newSession, onNewSession } = props;
  if (past) return past;
  if (nowhere) {
    const { name, elsewhere } = nowhere;
    const others = elsewhere === 1 ? "1 waits in another place" : `${elsewhere} wait in other places`;
    return (
      <div className="kd-needs-none">
        <Nowhere line={`Nothing in ${name} needs you. ${others}.`} />
      </div>
    );
  }
  return (
    <div className="kd-needs-none">
      {hidden > 0 ? (
        <EmptyState scene="calm" line={`Nothing here. ${hidden} waiting under All.`}>
          <Button variant="secondary" onClick={onAll}>
            Show all
          </Button>
        </EmptyState>
      ) : (
        <EmptyState
          scene="calm"
          line="Nothing needs you. Questions, approvals and surfaces from your sessions land here."
        >
          <Button variant="secondary" kbd={newSession} onClick={onNewSession}>
            New session
          </Button>
        </EmptyState>
      )}
    </div>
  );
}

/** The keys of a coordinator's proposal. */
const proposalHints = ({ images }: ProposalCard, main: string[], chips: Chips): KeyHint[] => [
  [[chips("briefs.edit")], "edit a brief"],
  ...(images ? [[[chips("briefs.picture")], "next picture"] satisfies KeyHint] : []),
  [main, "start"],
];

/** The keys that answer a card in place. */
function answerHints({ card }: Waiting, mac: boolean, chips: Chips): KeyHint[] {
  const main = [modKey(mac, "↵")];
  if (card.kind === "approval")
    return [
      ...(card.change && isLong(card.change) ? [[[chips("briefs.edit")], "show all"] satisfies KeyHint] : []),
      [main, "allow"],
    ];
  if (card.kind === "trust") return [[main, "trust and load"]];
  if (card.kind === "compact") return [[main, "hand off"]];
  if (card.kind === "proposal") return proposalHints(card, main, chips);
  if (card.kind === "surface")
    return [
      ...(!card.multi && card.choices.length > 0 ? [[["1–9"], "pick"] satisfies KeyHint] : []),
      ...(card.recommended ? [[[chips("question.recommended")], "accept recommended"] satisfies KeyHint] : []),
    ];
  return [
    [["1–9"], "pick"],
    ...(card.questions.some((q) => recommended(q.options))
      ? [[[chips("question.recommended")], "pick recommended"] satisfies KeyHint]
      : []),
    ...(card.questions.some((q) => !q.multiSelect && q.options.length >= 2)
      ? [[[chips("question.mix")], "mix"] satisfies KeyHint]
      : []),
    [main, "answer"],
  ];
}

/** The keys of the open entry alone: how it is answered, and the way out of Needs you. */
function entryHints(item: Listed, mac: boolean, chips: Chips): KeyHint[] {
  if ("asked" in item) return [[["↵"], "answer in the chat"]];
  const { label, id } = wayOf(item);
  const out: KeyHint = [[id ? chips(id) : "↵"], label.toLowerCase()];
  if ("build" in item)
    return [...(fixable(item.build) ? [[[modKey(mac, "↵")], "fix in a session"] as const] : []), out];
  if ("cloud" in item) return [[["↵"], "open on claude.ai"]];
  if ("mention" in item) return [[[chips("queue.notNow")], "not now"], out];
  if (!("sessionId" in item)) return [out];
  return [
    ...answerHints(item, mac, chips),
    [["↵"], item.card.kind === "proposal" ? "open the coordinator" : "open session"],
  ];
}

/**
 * The keys that act now, at the view's foot: with nothing open (board CO-needs-quiet) the quiet rows' own, and only the
 * way to help while no other key does.
 */
function Hints(props: {
  item: Listed | undefined;
  past: PastAsk | undefined;
  mac: boolean;
  chips: Chips;
  cards: number;
  /** All that J and K go to once something is open. */
  rows: number;
  quiet: number;
  sending: boolean;
}) {
  const { item, past, mac, chips, cards, rows, quiet, sending } = props;
  const open = item !== undefined || past !== undefined;
  const other: KeyHint[] = past?.claudeSession === null ? [] : [[["↵"], past ? "open session" : "look"]];
  const hints: KeyHint[] = [
    ...((open ? rows : rows + quiet) > 1 ? [[["J", "K"], "move"] satisfies KeyHint] : []),
    ...(item ? entryHints(item, mac, chips) : other),
    ...(item && cards > 1 ? [[[chips("queue.skip")], "skip"] satisfies KeyHint] : []),
    ...(sending ? [[[chips("queue.undo")], "undo"] satisfies KeyHint] : []),
  ];
  return <HelpKeys hints={open || quiet > 0 ? hints : []} />;
}

/**
 * What stands open under the chip picked, an entry that waits or an earlier ask, and `here`, what `NeedsYouAt` calls it.
 * With an earlier ask no entry is open, so no key answers one that doesn't show. `stops`: all that J and K go to.
 */
function useOpen(
  shown: readonly Listed[],
  earlier: readonly PastAsk[],
  { open, filter }: NeedsYouAt,
  { onReopen, onAt }: Pick<NeedsYouProps, "onReopen" | "onAt">,
) {
  const pasts = useMemo(() => earlier.filter((a) => fits(a, filter)), [earlier, filter]);
  const stops = useMemo(() => [...shown.map((e) => e.card.id), ...pasts.map(pastName)], [shown, pasts]);
  const past = pasts.find((a) => pastName(a) === open);
  // An ask that the chip or the place hides isn't what is open any more, or ⌘J would start from it.
  const hidden = !past && isPast(open);
  useEffect(() => {
    if (hidden) onAt((was) => ({ ...was, open: null }));
  }, [hidden, onAt]);
  const current = past ? undefined : shownCard(shown, open);
  const session = past?.claudeSession;
  const reopenPast = useMemo(() => (session ? () => onReopen(session) : null), [session, onReopen]);
  return { pasts, past, current, here: past ? pastName(past) : current?.card.id, stops, reopenPast };
}

/**
 * Where J and K go from `here` among `stops`. While nothing is open they move the focus between the quiet rows' buttons,
 * and J goes on from the last of them to the first stop.
 */
function nextStop(
  by: 1 | -1,
  { here, stops, wrap }: { here: string | undefined; stops: readonly string[]; wrap: boolean },
  view: HTMLElement | null,
): string | HTMLElement | undefined {
  if (here !== undefined) return stops[moveBy(by, stops.indexOf(here), stops.length, wrap)];
  const looks = [...(view?.querySelectorAll<HTMLElement>(".kd-needs-quiet") ?? [])];
  const at = looks.indexOf(document.activeElement as HTMLElement);
  if (by === 1 && at === looks.length - 1 && stops.length > 0) return stops[0];
  return looks[moveBy(by, at, looks.length, wrap)];
}

interface NeedsYouProps {
  /** All it lists, in main's order: what waits in `only`, or everywhere. */
  queue: readonly Entry[];
  /** The one place that shows; its name stays off the rows. */
  only?: Place | null;
  /** How many open in other places. */
  elsewhere?: number;
  go: Go;
  /** Has home start a session that fixes a build, from its failed step. */
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  /** Why some of them may be missing, or null. */
  buildsTrouble: string | null;
  /** Azure DevOps is offline and discussions/builds weren't read, so Needs you there isn't known. */
  devOpsOffline?: boolean;
  /** Opens claude.ai for a cloud session, where its question is answered. */
  onOpenCloud: (id: string) => void;
  /** The repository of the pull request that a push or comments are on; null for anything else. */
  repositoryOf: (item: Counted) => string | null;
  /** Opens the pull request on GitHub that a mention is on. */
  onOpenMentioned: (mention: Discussion) => void;
  /** Reads a picture in what someone wrote in `organization`, as a data URL. */
  picture: (organization: string, src: string) => Promise<string>;
  /** Not now: the mention leaves Needs you, and stays in Work's Threads. */
  onNotNow: (mention: Discussion) => void;
  /** Answered cards still in the outbox, oldest first. */
  sending: readonly Waiting[];
  /** Settings › Needs you & alerts › Order: how main ordered `queue`. */
  order?: QueueOrder;
  /** The announcement for the last answer, from the outbox. */
  said: string;
  /** The open entry and the chip picked; the window holds them so that ⌘J walks what the view shows. */
  at: NeedsYouAt;
  onAt: (change: (was: NeedsYouAt) => NeedsYouAt) => void;
  /** Puts an answer or surface reply in the outbox. */
  answer: (item: Waiting, answer: QueueAnswer) => void;
  /** Takes an answer back out of main's outbox. */
  undo: (cardId: string) => void;
  sessionName: (sessionId: string) => string;
  /** Whether a session currently runs a phase of a plan, so trust cards show the plan-trust note (PL7). */
  inPlan?: (sessionId: string) => boolean;
  /** A held compact's Hand off: the handoff sheet for that session (HO4d). */
  onHandOff: (sessionId: string) => boolean | void;
  /** With nothing waiting, New session (⌘N): the sheet that starts one. */
  onNewSession: () => void;
  mac: boolean;
  /** Settings › Vim › Wrap at the ends: J on the last card goes to the first, K on the first to the last. */
  wrap: boolean;
  /** The window's clock, for how long each card has waited. */
  now: number;
  /** A sheet is open over the view: its keys are the sheet's. */
  covered?: boolean;
  /** Opens a comment's pull request in the author view, on its thread. */
  onOpenComment: (comment: NewComment) => void;
  /** What the open entry is about, for a wide window; `back` is the link in it that you came back to. */
  about: (item: Listed, back: string | null) => ReactNode;
  /** The asks that left the queue, newest first: the Earlier list below everything waiting. */
  earlier: readonly PastAsk[];
  /** Opens an earlier ask's Claude Code session. */
  onReopen: (claudeSession: string) => void;
  /** Reads what was said around an earlier ask. */
  around: ReadAround;
}

/**
 * Needs you (plan steps 4b, N1, N2, NY3): the list of what waits, narrowed by the filter chips, and beside it the open
 * entry over the bar with its buttons. J and K open the next and previous card, Skip the next one, wrapping, and a
 * key focuses the chips; an open question takes 1–9 and ⌘↵. An answer waits in main's outbox, folded with Undo, until
 * your next press; each step is announced. ⇥ steps the chips, L goes into the open entry and H back to the list.
 */
export function NeedsYou(props: NeedsYouProps) {
  const {
    queue,
    only = null,
    elsewhere = 0,
    go,
    buildsTrouble,
    onFix,
    onOpenCloud,
    onNotNow,
    sending,
    order = "least-sure",
    said,
    at,
    onAt,
    answer,
    undo,
    sessionName,
    inPlan = () => false,
    onHandOff,
    onNewSession,
    mac,
    wrap,
    now,
    covered = false,
    onOpenComment,
    onOpenMentioned,
    picture,
    about,
    earlier,
    onReopen,
    around,
  } = props;
  const { filter } = at;
  const chips = useKeys(mac);
  // The bar under the open entry, where its card puts its answers.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const reading = useRef<HTMLElement>(null);
  const waited = ({ since }: Listed) => (since === null ? "—" : ageOf(Math.max(0, now - since)));
  const place = (item: Listed) => {
    const name = placeOf(item) ?? ("asked" in item ? null : props.repositoryOf(item));
    // One that shares its name with another place is picked as `owner/name`.
    return name === only?.name.split("/").at(-1) ? null : name;
  };
  const onOpen = useCallback((id: string) => onAt((was) => ({ ...was, open: id, linked: null })), [onAt]);
  const goTo = useCallback(
    (item: Entry) => {
      if ("build" in item) window.open(logUrl(item.build), "_blank", "noopener");
      else if ("comments" in item) onOpenComment(item.comments[0]);
      else if ("mention" in item && item.mention.pull) onOpenMentioned(item.mention);
      else if ("cloud" in item) onOpenCloud(item.cloud.id);
      else if ("plan" in item && item.plan.state === "handoff") {
        go(answeredAt(item));
        onHandOff(item.plan.sessionId);
      } else go(answeredAt(item));
    },
    [onOpenComment, onOpenMentioned, onOpenCloud, onHandOff, go],
  );
  const onFilter = useCallback((filter: Filter) => onAt((was) => ({ ...was, filter, linked: null })), [onAt]);
  const entries = useMemo(() => listed(queue), [queue]);
  const decided = useMemo(() => queue.filter(isDecided), [queue]);
  const shown = useMemo(() => filtered(entries, filter), [entries, filter]);
  const section = useRef<HTMLElement>(null);
  const { pasts, past, current, here, stops, reopenPast } = useOpen(shown, earlier, at, props);
  const back = linkIn(current, at);
  // J, K and S open an entry without moving focus, so nothing else would bring its row into sight.
  useActiveInView(here && `kd-needs-${here}`);
  // The next entry starts at its top, not where the last one was scrolled to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another entry is what it waits for.
  useLayoutEffect(() => {
    if (reading.current) reading.current.scrollTop = 0;
  }, [here]);
  const newest = sending.at(-1)?.card.id;
  // Skip's card: the next one, wrapping to the first.
  const after = current && shown[(shown.indexOf(current) + 1) % shown.length];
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
    const show = (to: string | undefined) => {
      if (to === undefined || to === here) return;
      const fromRow = document.activeElement?.matches(".kd-needs-row") === true;
      // Its row may not be drawn yet.
      flushSync(() => onOpen(to));
      // From a row the focus goes along, or ↵ would open the row it was on.
      if (fromRow) rowNamed(to)?.focus();
    };
    const walk = (by: 1 | -1) => {
      const to = nextStop(by, { here, stops, wrap }, section.current);
      if (typeof to === "string") show(to);
      else to?.focus();
    };
    const keys: Record<string, () => void> = { j: () => walk(1), k: () => walk(-1) };
    const bound: Partial<Record<ShortcutId, () => void>> = {
      "queue.skip": () => show(after?.card.id),
      "queue.filters": () =>
        section.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(),
      // The newest answer still in the outbox.
      "queue.undo": () => {
        if (newest !== undefined) undo(newest);
      },
    };
    // ↵ goes where the open card is answered; on a button, a field or an option, Enter stays theirs.
    if (current && "build" in current) bound["queue.log"] = () => goTo(current);
    else if (current) keys.Enter = () => goTo(current);
    const [quiet] = decided;
    if (here === undefined && quiet) keys.Enter = () => goTo(quiet);
    if (reopenPast) keys.Enter = reopenPast;
    if (current && "mention" in current) bound["queue.notNow"] = () => setAside(current);
    const onKey = (e: KeyboardEvent) => {
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
      const act = (plain && keys[e.key]) || actOf(e, bound, mac);
      if (
        e.key === "Enter" &&
        e.target instanceof Element &&
        e.target.closest("button, input, textarea, select, a, label, summary")
      )
        return;
      // A held key would undo one answer after another, or run through the cards. In the sidebar, j/k walk its rows, and
      // U still undoes, as the line about the answer says.
      const inOther = e.target instanceof Element && inOtherList(e.target, section.current);
      const listsKey = inOther && !isKey(e, "queue.undo", mac);
      if (!act || e.defaultPrevented || e.repeat || typing(e.target) || listsKey || layerOpen()) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stops, here, current, reopenPast, after, newest, onOpen, undo, covered, goTo, setAside, decided, wrap, mac]);
  useMoves(section, covered, filter, onFilter, here);
  const where = (item: Listed) => ({
    item,
    place: place(item),
    about: aboutOf(item, sessionName),
    waited: waited(item),
  });
  const menuTop = (item: Listed) => ({
    kind: "none" as const,
    label: `${wordsOf(item).kind} · ${aboutOf(item, sessionName)}`,
  });
  /** The open entry's menu, on its row and on the entry itself. */
  const openMenu = (item: Listed) => {
    const { label, id } = wayOf(item);
    return {
      top: menuTop(item),
      groups: [
        [
          {
            label: "build" in item || "asked" in item ? label : "Open",
            keys: id ? chips(id) : "↵",
            onSelect: () => goTo(item),
          },
          ...(shown.length > 1 ? [{ label: "Skip", keys: chips("queue.skip"), onSelect: skip }] : []),
        ],
      ],
    };
  };
  const rowMenu = (item: Listed) => ({
    top: menuTop(item),
    groups: [
      [
        { label: "Open", onSelect: () => onOpen(item.card.id) },
        { label: wayOf(item).label, onSelect: () => goTo(item) },
      ],
    ],
  });
  const nothing = entries.length + sending.length === 0;
  const nowhere = only !== null && elsewhere > 0 && nothing && decided.length === 0;
  return (
    <section ref={section} className="kd-needs" aria-labelledby="kd-needs-title">
      <Parts>
        <div className="kd-needs-list">
          <h1 id="kd-needs-title" className="kd-needs-title">
            Needs you
            <HelpMark part="needs-you" />
          </h1>
          <p className="kd-needs-said" aria-live="polite">
            {said}
          </p>
          <RadioGroup
            className="kd-needs-chips"
            aria-label="Show"
            value={filter}
            onValueChange={(v) => {
              onFilter(FILTERS.find((f) => f.value === v)?.value ?? "all");
            }}
          >
            {FILTERS.map((f) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={f.value} className="kd-needs-chip">
                <Radio value={f.value} className="kd-sr-only" />
                {f.label}{" "}
                <span className="kd-needs-count">
                  {props.devOpsOffline && f.value === "all" && entries.length === 0
                    ? "offline"
                    : filtered(entries, f.value).length}
                </span>
              </label>
            ))}
            <Kbd keys="⇥" />
            <HelpMark part="needs-you.filters" />
          </RadioGroup>
          {elsewhere > 0 && !nowhere && (
            <p className="kd-needs-elsewhere">
              <StatusRing state="waiting" size={12} />
              {elsewhere === 1 ? "1 more waits in another place" : `${elsewhere} more wait in other places`}
              <Button variant="quiet" onClick={() => narrowTo(null)}>
                Show them
              </Button>
            </p>
          )}
          {props.devOpsOffline && (
            <p className="kd-needs-empty" role="status">
              Discussions and builds aren't kept on disk, so what needs you isn't known until you're back.
            </p>
          )}
          {sending.map((item) => (
            <ContextMenu
              key={item.card.id}
              className="kd-needs-menu"
              top={{ kind: "none", label: `Held · ${sessionName(item.sessionId)}` }}
              groups={[
                [
                  {
                    label: "Undo",
                    ...(item.card.id === newest ? { keys: chips("queue.undo") } : {}),
                    onSelect: () => undo(item.card.id),
                  },
                  { label: "Show session", onSelect: () => goTo(item) },
                ],
              ]}
            >
              <div className="kd-needs-row kd-needs-sent">
                <StatusRing state="done" size={14} />
                <span className="kd-needs-sent-words">
                  <AskText asked={summaryOf(item.card)} command={commandOf(item.card)} />
                  <span className="kd-needs-row-where">Held · {sessionName(item.sessionId)}</span>
                </span>
                <Button
                  variant="quiet"
                  {...(item.card.id === newest ? { kbd: chips("queue.undo") } : {})}
                  onClick={() => undo(item.card.id)}
                >
                  Undo
                </Button>
              </div>
            </ContextMenu>
          ))}
          {groupsOf(shown).map(({ title, help, items }) => (
            <section key={title} className="kd-needs-group" aria-label={title}>
              <h2 className="kd-needs-group-title" title={title === "Your sessions" ? ORDER_LABEL[order] : undefined}>
                {title} <span>{items.length}</span>
                <HelpMark part={help} />
              </h2>
              {items.map((item) => (
                <EntryRow
                  key={item.card.id}
                  {...where(item)}
                  open={item === current}
                  now={now}
                  menu={item === current ? openMenu(item) : rowMenu(item)}
                  onOpen={() => {
                    onOpen(item.card.id);
                    // ↵ is the open entry's from here on, not the row's.
                    reading.current?.focus();
                  }}
                  onGo={() => goTo(item)}
                />
              ))}
            </section>
          ))}
          {buildsTrouble && <p className="kd-needs-empty">Some failed builds may be missing. {buildsTrouble}</p>}
          <Quiet rows={decided} sessionName={sessionName} now={now} onLook={goTo} />
          <Earlier
            asks={pasts}
            open={past}
            onShow={(ask) => onOpen(pastName(ask))}
            onPick={(ask) => {
              // Before the focus goes there, as nothing may have been open.
              flushSync(() => onOpen(pastName(ask)));
              reading.current?.focus();
            }}
            onReopen={onReopen}
            now={now}
          />
        </div>
        <div className="kd-needs-read" data-kind={current?.card.kind}>
          {current ? (
            <ActionsSlot value={slot}>
              <ContextMenu className="kd-needs-menu" {...openMenu(current)}>
                <section
                  ref={reading}
                  className="kd-needs-open"
                  aria-label={menuTop(current).label}
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: a long entry scrolls by the keys only while it has the focus.
                  tabIndex={0}
                  // The link you came back to has the focus instead.
                  data-view-focus={back === null || undefined}
                >
                  <div className="kd-needs-entry">
                    <EntryHead {...where(current)} />
                    <OpenBody
                      key={current.card.id}
                      item={current}
                      {...{ covered, mac, inPlan, now, answer, picture, back, onFix, onHandOff }}
                    />
                  </div>
                </section>
              </ContextMenu>
              {/* Keyed, so the focus on one entry's button goes to the next entry, not to its button. */}
              <Foot
                key={current.card.id}
                item={current}
                mac={mac}
                onOpen={() => goTo(current)}
                onNotNow={setAside}
                skip={shown.length > 1 ? skip : null}
                slot={setSlot}
              />
            </ActionsSlot>
          ) : (
            <NoneWaiting
              past={
                past && <PastBeside key={here} ask={past} {...{ reading, now }} read={around} onOpen={reopenPast} />
              }
              nowhere={nowhere && only ? { name: only.name, elsewhere } : null}
              hidden={entries.length}
              onAll={() => onAt((was) => ({ ...was, filter: "all" }))}
              newSession={chips("window.newSession")}
              onNewSession={onNewSession}
            />
          )}
        </div>
        <Beside item={current} back={back} about={about} />
      </Parts>
      <Hints
        item={current}
        {...{ mac, chips, past }}
        cards={shown.length}
        rows={stops.length}
        quiet={decided.length}
        sending={newest !== undefined}
      />
    </section>
  );
}
