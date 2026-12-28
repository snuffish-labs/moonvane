// Where you are in the pull request inbox (plans PL2 and PL3): the shown tab, the picked line, the folded groups, the
// pull request open in place where none stands beside the list, and the keys that move among them. Kept while a review is open over the list.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { placeOfPull } from "../../shared/place.js";
import { actOf, isKey } from "../bound-keys.js";
import { typing } from "../keys.js";
import { useRoom, useWindow } from "../list/room.js";
import { narrowTo, useNarrowed } from "../places/narrowed.js";
import { stepTabs } from "../tabs.js";
import type { CameFrom } from "../window/came-from.js";
import { foundIn, wordsOf } from "./find.js";
import type { NextStep } from "./NextStep.js";
import { keyOf, type NextGroup, type NextPull } from "./next.js";
import { canFold, type Folds, foldKey, type Line, linesOf, type Room, unfolded } from "./PullList.js";
import {
  inView,
  readView,
  repositoriesIn,
  repositoryCounts,
  repositoryOf,
  sectionsOf,
  shows,
  type View,
  writeView,
} from "./view.js";

/** The list's tabs (board PL-list): every pull request, those to review now, or your own. */
export const TABS = [
  { value: "everything", label: "Everything", none: "", fits: () => true },
  {
    value: "review",
    label: "To review",
    none: "Nothing waits for your review.",
    fits: (e: NextPull) => e.group === "review",
  },
  {
    value: "yours",
    label: "Yours",
    none: "You have no pull request open.",
    fits: (e: NextPull) => e.pull.group === "yours",
  },
] as const;
export type PullTab = (typeof TABS)[number]["value"];

/** From here the window has room for every group without folding. */
const ROOMY = "(min-width: 1800px)";
/** From here the panel beside the list has room for what to read beside the rest of it. */
const WIDE = "(min-width: 2000px)";

type Act =
  "review" | "whole" | "together" | "step" | "open" | "close" | "fold" | "unfold" | "next" | "find" | "clear" | "view";

/** What a key does wherever you are in the list. */
function findKey(e: KeyboardEvent, finding: boolean): Act | null {
  if (isKey(e.nativeEvent, "pulls.find")) return "find";
  return finding && e.key === "Escape" && !e.metaKey && !e.ctrlKey ? "clear" : null;
}

/** What the keys do that the view does; `step` is null while the picked line has no button for its next step. */
type LineActs = {
  review: (pull: InboxPull) => void;
  /** Null while the picked line has no part to leave out: you haven't reviewed it, or nothing was pushed since. */
  whole: (() => void) | null;
  together: (pulls: InboxPull[]) => void;
  step: Exclude<NextStep, string>;
};

/** An open menu, a row's or View's, has keys of its own, and they reach the list too. */
const inMenu = (target: EventTarget) => target instanceof Element && target.closest('[role="menu"]') !== null;

/** What a key does in the list on the line `at`, or null when it isn't the list's. `can`: what these may do there. */
function listKey(
  e: KeyboardEvent,
  at: Line | undefined,
  can: Record<"l" | "h" | "pulls.whole" | "pulls.merge" | "pulls.start", Act | null>,
): Act | null {
  const { l, h, ...own } = can;
  const act = actOf<Act | null>(e.nativeEvent, { "pulls.next": "next", "pulls.view": "view", ...own });
  if (act) return act;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  // Where these have nothing to do, the window may take them to the next pane.
  if (e.key === "l") return l;
  if (e.key === "h") return h;
  // A click on a row opens it in place, so ↵ can't be the click that a button makes of it.
  const onRow = e.target instanceof Element && e.target.closest(".kd-list-title") !== null;
  if (e.key !== "Enter" || !onRow) return null;
  return at?.together ? "together" : at?.pull ? "review" : at ? "unfold" : null;
}

/** What L and H do on a line: open a row and close it, then fold its group. `opened`: null beside the list too. */
function canDo(at: Line | undefined, opened: string | null, room: Room): { l: Act | null; h: Act | null } {
  if (!at) return { l: null, h: null };
  const fold = canFold(at.group, room.only) ? "fold" : null;
  if (at.together) return { l: null, h: fold };
  if (!at.pull) return { l: "unfold", h: null };
  if (opened === at.key) return { l: null, h: "close" };
  return { l: room.beside ? null : "open", h: fold };
}

/** Calls `show` as another link leads here. */
function useLed(linked: CameFrom | null, show: () => void): void {
  const [led, setLed] = useState(linked);
  if (linked === led) return;
  setLed(linked);
  if (linked) show();
}

const EVERYWHERE = { place: null, repository: null };

/** Narrows the window to what the view was set to, when that is another place or repository than before. */
function narrow(all: readonly NextPull[], was: View, { place, repository }: Pick<View, "place" | "repository">) {
  if (repository?.id === was.repository?.id && place?.id === was.place?.id) return;
  const its = repository && all.find((e) => repositoryOf(e.pull).id === repository.id);
  narrowTo(its ? placeOfPull(its.pull) : place, repository);
}

function shownOf(all: readonly NextPull[], view: View): string[] | null {
  if (!view.place) return null;
  if (view.repository) return [view.repository.id];
  return repositoriesIn(all.filter((e) => shows(view, e.pull))).map((r) => r.id);
}

/** The pull request that a link led to, by key. Another place leaves it out again, wherever that was picked. */
function useLedTo(linked: CameFrom | null, picked: string | null, { place, repository }: View) {
  const [ledTo, setLedTo] = useState(() => (linked ? picked : null));
  const where = `${place?.id} ${repository?.id}`;
  const [was, setWas] = useState(where);
  if (was !== where) {
    setWas(where);
    setLedTo(null);
  }
  return [ledTo, setLedTo] as const;
}

/**
 * `picked`: the line picked last, by key. A pull request picked before the view opened opens with it. `shown`: whether
 * the list is, and no review over it. `linked`: a link led to the picked one, so it shows though the view leaves it out.
 */
export function usePullLines(
  all: NextPull[],
  picked: string | null,
  setPicked: (key: string | null) => void,
  shown: boolean,
  linked: CameFrom | null,
) {
  const [kept, setView] = useState(readView);
  const view: View = { ...kept, ...(useNarrowed() ?? EVERYWHERE) };
  const [viewOpen, setViewOpen] = useState(false);
  const [ledTo, setLedTo] = useLedTo(linked, picked, view);
  const entries = inView(all, view, ledTo);
  const [tabOn, setTab] = useState<PullTab>("everything");
  const tab = TABS.find((t) => t.value === tabOn) ?? TABS[0];
  const inTab = entries.filter(tab.fits);
  const [query, setText] = useState("");
  const words = wordsOf(query);
  const finding = words.length > 0;
  const ordered = finding ? foundIn(inTab, words) : inTab;
  const sections = sectionsOf(ordered, view);
  const listed = sections.flatMap((s) => s.rows);
  const region = useRef<HTMLElement>(null);
  const beside = useRoom(region, shown);
  const wide = useWindow(WIDE);
  const roomy = useWindow(ROOMY);
  // What is found shows wherever it stands, so no group is folded meanwhile.
  const mixed = view.group !== "next";
  const room = { only: tabOn !== "everything" || finding || mixed, roomy, beside, wide, mixed };
  const [folded, setFolds] = useState<Folds>({});
  // A group that holds the picked pull request stays open, also when a sync moves it there or makes the list long.
  const folds = { ...unfolded(entries, picked), ...folded };
  const rows = linesOf(listed, folds, room);
  // A sync can take the picked line away or fold it in: then the first line is the one.
  const at = rows.find((l) => l.key === picked) ?? rows[0];
  // Something is open until you close it, so what to do next is said at once: what you opened, else the first line. Where
  // nothing needs you, none is.
  const [chosen, setChosen] = useState<string | null | undefined>(
    all.some((e) => keyOf(e.pull) === picked) ? picked : undefined,
  );
  // Among what was found nothing is open until you open it, and clearing it brings the list back as it was.
  const [foundOpen, setFoundOpen] = useState<string | null>(null);
  const setOpened = finding ? setFoundOpen : setChosen;
  // A link in a review led to another one while this view stayed: it shows as from anywhere else.
  useLed(linked, () => {
    setLedTo(picked);
    setTab("everything");
    setText("");
    setFolds({});
    setChosen(picked);
  });
  const quiet = all.every((e) => canFold(e.group, false));
  const first = !quiet && rows[0]?.pull ? rows[0].key : null;
  const inPlace = chosen === null || rows.some((l) => l.key === chosen) ? (chosen ?? null) : first;
  const opened = finding ? (rows.find((l) => l.key === foundOpen)?.key ?? null) : inPlace;
  const pick = (key: string) => {
    setPicked(key);
    setFolds({ ...folds, ...unfolded(entries, key) });
    // A sync that puts another one first doesn't open that instead. With none open yet, the first one still will.
    // Beside the list the picked one shows, so that is the one to open once the view has no room for the panel.
    if (beside) setOpened(key);
    else if (opened !== null) setOpened(opened);
  };
  // A tab, a fold and N can draw the focused line anew, and an open row that closes can have held the focus, so focus
  // goes to the picked one, or to the view while the tab lists none, where the next ⇥ still reaches it.
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (moved === 0) return;
    const line = region.current?.querySelector<HTMLElement>("[data-view-focus]");
    (line ?? region.current)?.focus();
    // With what it opened under it.
    line?.closest("li")?.scrollIntoView?.({ block: "nearest" });
  }, [moved]);
  const goTo = (key: string) => {
    pick(key);
    setMoved((n) => n + 1);
  };
  const fold = (group: NextGroup, folded: boolean) => {
    const after = { ...folds, [group]: folded };
    goTo(linesOf(listed, after, room).find((l) => l.group === group)?.key ?? foldKey(group));
    setFolds(after);
  };
  const toNext = () => {
    const keys = (finding ? ordered : entries).filter((e) => e.group === "review").map((e) => keyOf(e.pull));
    // From another line it is the first.
    const next = keys[(keys.indexOf(at?.key ?? "") + 1) % keys.length];
    if (next === undefined) return;
    if (tabOn === "yours" && !finding) setTab("everything");
    goTo(next);
    setOpened(next);
  };
  /** Opens a row in place, or closes the open one with null, and shows it whole. Beside the list, none opens. */
  const show = (key: string | null) => {
    setOpened(key);
    setMoved((n) => n + 1);
  };
  const toggle = (key: string) => {
    pick(key);
    show(key === opened ? null : key);
  };
  const box = useRef<HTMLInputElement>(null);
  // Looking moves the pick and unfolds what it lands in, so where you were is kept until you stop looking.
  const before = useRef({ picked, folded });
  const setQuery = (text: string) => {
    if (!finding) before.current = { picked, folded };
    if (finding && wordsOf(text).length === 0) {
      setPicked(before.current.picked);
      setFolds(before.current.folded);
      setFoundOpen(null);
    }
    setText(text);
  };
  const clear = () => {
    setQuery("");
    setMoved((n) => n + 1);
  };
  /** Picks the line `by` lines on, while the focus stays in the Find box. */
  const step = (by: number) => {
    const to = at && rows[rows.indexOf(at) + by];
    if (!to) return;
    pick(to.key);
    const lines = region.current?.querySelectorAll(".kd-list-title");
    lines?.[rows.indexOf(to)]?.closest("li")?.scrollIntoView?.({ block: "nearest" });
  };
  const openFound = () => {
    if (at) goTo(at.key);
    if (at?.pull) setOpened(at.key);
  };
  const boxKeys: Record<string, () => void> = {
    ArrowDown: () => step(1),
    ArrowUp: () => step(-1),
    Enter: openFound,
    Escape: clear,
  };
  /** The Find box's keys: they move among what it found without leaving it, until ↵ opens one. */
  const onFindKey = (e: KeyboardEvent) => {
    const act = boxKeys[e.key];
    if (!act || e.nativeEvent.isComposing) return;
    e.preventDefault();
    act();
  };
  const run = {
    find: () => {
      box.current?.focus();
      box.current?.select();
    },
    clear,
    view: () => setViewOpen(true),
    next: toNext,
    open: () => at && show(at.key),
    close: () => show(null),
    fold: () => at && fold(at.group, true),
    unfold: () => at && fold(at.group, false),
  };
  /** Puts the focus back on the picked line, as after a dialog. */
  const refocus = () => setMoved((n) => n + 1);
  const can = canDo(at, beside ? null : opened, room);
  const onKeyDown = (e: KeyboardEvent, on: LineActs) => {
    if (typing(e.target) || inMenu(e.target)) return;
    const values = TABS.map((t) => t.value);
    if (stepTabs(e, values, tabOn, setTab)) return setMoved((n) => n + 1);
    const step = { "pulls.merge": null, "pulls.start": null, ...(on.step && { [on.step.shortcut]: "step" as const }) };
    const act = findKey(e, finding) ?? listKey(e, at, { ...can, ...step, "pulls.whole": on.whole && "whole" });
    if (!act) return;
    e.preventDefault();
    const all = {
      ...run,
      review: () => at?.pull && on.review(at.pull),
      whole: () => on.whole?.(),
      together: () => at?.together && on.together(at.together),
      step: () => on.step?.run(),
    };
    all[act]();
  };
  const find = { box, query, setQuery, words, of: inTab.length, clear, onKeyDown: onFindKey };
  const viewing = {
    view,
    set: ({ place, repository, ...next }: View) => {
      writeView(next);
      setView(next);
      narrow(all, view, { place, repository });
      // What you leave out yourself goes, also when a link led to it.
      setLedTo(null);
    },
    /** The same from a chip, which goes away with what it brings back, and the focus with it. */
    bringBack: (next: View) => {
      viewing.set(next);
      setMoved((n) => n + 1);
    },
    open: viewOpen,
    setOpen: setViewOpen,
    /** Every repository with how many of the shown tab are in it, whichever of them the view shows. */
    repositories: repositoryCounts(
      all,
      inView(all, { ...view, place: null, repository: null }, ledTo).filter(tab.fits),
      view.repository,
    ),
    /** The repositories of the place the window is narrowed to, or the one of them picked here; null for all. */
    shownRepositories: shownOf(all, view),
    /** How many of the shown tab it leaves out. */
    hides: all.filter(tab.fits).length - inTab.length,
  };
  return {
    tab,
    setTab,
    all,
    entries,
    ordered,
    sections,
    viewing,
    listed,
    find,
    at,
    room,
    folds,
    fold,
    pick,
    opened,
    toggle,
    region,
    refocus,
    onKeyDown,
  };
}
export type PullLines = ReturnType<typeof usePullLines>;
