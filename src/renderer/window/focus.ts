// Where focus goes in the window's normal mode (plan M2 K1, decision 0016): into the view you pick, and back out of a
// text field on Esc.
import { type RefObject, useEffect } from "react";
import type { VimSettings } from "../../shared/settings.js";
import { typing } from "../keys.js";
import { isSelecting, useCursor } from "../review/code-field.js";

/** Where a view's keys start: its open card or first row, which takes focus when it is shown, or its message box. */
const TARGET = "[data-view-focus]";

/** How long a view may take to draw what it wants focused, such as History reading its rows. */
const LATE_MS = 2000;

/**
 * Whether an element is in the shown view: a view that steps aside (a session under its Review tab) is `hidden`, and
 * a pane's view beside the shown one (WS3) is `data-quiet`.
 */
const drawn = (el: Element) => el.closest("[hidden], [data-quiet]") === null;

/** The shown view's focus target in the window's main region, if it has drawn one. */
function targetIn(main: HTMLElement): HTMLElement | null {
  return [...main.querySelectorAll<HTMLElement>(TARGET)].find(drawn) ?? null;
}

/** Whether a sheet or popover is open over the window; a view's own overlay (vc's "Starting") sits inside `main`. */
export const sheetOver = (main: HTMLElement) =>
  [...document.querySelectorAll('[role="dialog"]')].some((d) => !main.contains(d));

/** Whether focus is nowhere in particular: on the page, or on the main region itself. */
const idle = (main: HTMLElement) =>
  document.activeElement === null || document.activeElement === document.body || document.activeElement === main;

/**
 * Moves focus into the shown view whenever `shown` changes: its target, or the main region until a target that is
 * drawn late (rows read from disk) appears. A message box is never focused for you, so opening a session stays in
 * normal mode; one that already has focus (New session's, or a click in another pane) keeps it. A focus the user moves
 * meanwhile wins, and so do an open sheet and an Esc pressed meanwhile.
 */
export function useViewFocus(main: RefObject<HTMLElement | null>, shown: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` is the trigger: focus moves each time the view changes.
  useEffect(() => {
    const region = main.current;
    if (!region || sheetOver(region)) return;
    const target = targetIn(region);
    if (target && (target === document.activeElement || !typing(target))) return target.focus();
    region.focus({ preventScroll: true });
    if (target) return;
    const late = new MutationObserver(() => {
      const found = targetIn(region);
      if (!found) return;
      stop();
      if (idle(region) && !typing(found)) found.focus();
    });
    // Esc before the target is drawn means stay on the view.
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && stop();
    const timer = setTimeout(() => stop(), LATE_MS);
    const stop = () => {
      late.disconnect();
      clearTimeout(timer);
      window.removeEventListener("keydown", onEsc);
    };
    late.observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    window.addEventListener("keydown", onEsc);
    return stop;
  }, [main, shown]);
}

/** What can take the focus in place of an element that is gone: a view's target, or the sidebar's row of the shown view. */
const TAKES = `${TARGET}, .kd-sidebar [aria-current]`;

/** What takes the focus itself when something in it that had it goes, and nothing nearer can. */
const BACK = "[data-focus-back], main, [role=dialog]";

/**
 * What takes the focus of `gone` in `at`, or `at` itself. A message box does only from itself, drawn anew, and a part
 * of a view that asks for it only when `gone` was in sight (`seen`): else it is a part you scrolled away from.
 */
function takerIn(at: HTMLElement, gone: HTMLElement, seen: boolean): HTMLElement | null {
  const target = at.matches(TAKES) ? at : [...at.querySelectorAll<HTMLElement>(TAKES)].find(drawn);
  if (target && (!typing(target) || (typing(gone) && gone.matches(TARGET)))) return target;
  return at.matches(seen ? BACK : "main, [role=dialog]") ? at : null;
}

/**
 * What takes the focus when `gone`, which had it, left the page: itself where it was only drawn in another place, else
 * the nearest that can around where it stood. `around` is what it stood in, from the inside out.
 */
function takerOf(gone: HTMLElement, around: readonly HTMLElement[], seen: boolean): HTMLElement | null {
  if (gone.isConnected) return gone;
  for (const at of around) {
    // A sheet or menu of its own, over the window: it says itself where the focus goes as it closes.
    if (at === document.body) return null;
    // Out of the sidebar or a bar, into the shown view.
    const taker = at.isConnected ? takerIn(at.querySelector<HTMLElement>("main") ?? at, gone, seen) : null;
    if (taker) return taker;
  }
  return null;
}

/**
 * Brings the focus back when what had it leaves the page: a row that closed or moved to another group, a button that
 * took itself away. The browser drops it on the page then, where J, K and ↵ do nothing. A view marks its picked row
 * with `data-view-focus` and needs no repair of its own. Returns its own end.
 */
export function keepFocus(): () => void {
  let had: HTMLElement | null = null;
  let around: HTMLElement[] = [];
  let seen = true;
  // Where the page can't tell, everything counts as in sight.
  const sight =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          seen = entries.at(-1)?.isIntersecting ?? seen;
        });
  const hold = (el: EventTarget | null) => {
    had = el instanceof HTMLElement && el !== document.body ? el : null;
    // Read now: once it is gone, it stands in nothing.
    around = [];
    for (let at = had?.parentElement; at; at = at.parentElement) around.push(at);
    seen = true;
    sight?.disconnect();
    if (had) sight?.observe(had);
  };
  /** Whether `changes` took what had the focus off the page, or to another place on it. */
  const took = (changes: readonly MutationRecord[]) =>
    changes.some((c) => [...c.removedNodes].some((n) => had !== null && n.contains(had)));
  const bring = () => {
    if (!had || document.activeElement !== document.body) return;
    const to = takerOf(had, around, seen);
    // A row stays in sight, unless you had scrolled away from it. What it stood in shows already, and may be long.
    to?.focus({ preventScroll: !seen || around.includes(to) });
  };
  const removals = new MutationObserver((changes) => took(changes) && bring());
  const onIn = (e: FocusEvent) => hold(e.target);
  // Chromium says so too as it takes the element out. Let go by hand (a click on nothing), nothing is out yet, also when
  // the element goes for that very reason, as a field does that closes when you leave it: then nothing takes the focus.
  const onOut = () =>
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      if (took(removals.takeRecords())) bring();
      else had = null;
    });
  // The view may have taken it before the window came to this.
  hold(document.activeElement);
  document.addEventListener("focusin", onIn);
  document.addEventListener("blur", onOut, true);
  removals.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", onIn);
    document.removeEventListener("blur", onOut, true);
    removals.disconnect();
    sight?.disconnect();
  };
}

/** How soon the second letter of jk or jj must follow the first to leave the field rather than be typed. */
const PAIR_MS = 300;

/** The text field a key went to, outside a sheet, unless the field used the key itself. */
function fieldOf(e: KeyboardEvent, main: HTMLElement | null): HTMLElement | null {
  if (e.defaultPrevented || !main || !typing(e.target) || !(e.target instanceof HTMLElement)) return null;
  return e.target.closest('[role="dialog"]') ? null : e.target;
}

/** Takes `letter` back out of the field if it is the one just before the caret, as the pair's first letter is. */
function takeBack(field: HTMLElement, letter: string): boolean {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false;
  const at = field.selectionStart;
  if (at === null || at === 0 || at !== field.selectionEnd || field.value[at - 1] !== letter) return false;
  field.setRangeText("", at - 1, at, "end");
  // A controlled field (the message box) learns of the change from the input event, as from typing.
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

/** Whether the key ends Settings › Vim's letter pair (jk, jj) in `field`; `typed` holds when and where its first came. */
function endsPair(e: KeyboardEvent, field: HTMLElement, pair: string, typed: Typed): boolean {
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing;
  const quick = typed.field === field && e.timeStamp - typed.at < PAIR_MS;
  const ends = plain && e.key === pair[1] && quick && takeBack(field, pair[0] ?? "");
  typed.field = plain && e.key === pair[0] && !ends ? field : null;
  typed.at = e.timeStamp;
  return ends;
}

/** Whether a key leaves the field: Esc, or with the Vim keys on, Settings › Vim's second way out. */
function leaves(e: KeyboardEvent, field: HTMLElement, vim: VimSettings, typed: Typed): boolean {
  if (e.key === "Escape") return true;
  if (!vim.vimKeys || vim.leaveField === "esc") return false;
  if (vim.leaveField === "ctrl-[") return e.key === "[" && e.ctrlKey && !e.metaKey && !e.altKey;
  return endsPair(e, field, vim.leaveField, typed);
}

/**
 * Esc in a text field outside a sheet leaves it, as Esc leaves insert mode: focus goes to the view's target, or to
 * the main region when the field is the target (the message box). A field that used Esc itself prevents it. Settings ›
 * Vim adds a second way out: jk or jj typed quickly (the first letter taken back out of the text), or Ctrl-[.
 */
function leaveField(e: KeyboardEvent, main: HTMLElement | null, vim: VimSettings, typed: Typed): boolean {
  const field = fieldOf(e, main);
  if (!main || !field || !leaves(e, field, vim, typed)) return false;
  if (e.key !== "Escape") e.preventDefault();
  const target = targetIn(main);
  field.blur();
  (target && target !== field ? target : main).focus({ preventScroll: true });
  return true;
}

/** The keyboard's mode: typing into a field, code selected, or normal. Single keys act in the last two. */
export type KeyMode = "normal" | "insert" | "visual";

const modeNow = (): KeyMode => {
  const at = document.activeElement;
  // A drawing with code gets every key while it has the focus.
  if (typing(at) || at instanceof HTMLIFrameElement) return "insert";
  return isSelecting() ? "visual" : "normal";
};

/** The mode, from where focus is: INSERT in a text field or a drawing with code, VISUAL while code is selected in a review, NORMAL elsewhere. */
export const useKeyMode = (): KeyMode => useCursor(modeNow);

/** A list j/k walk through: the attribute holds the selector of its rows (`data-nav-list=".kd-history-row"`). */
const LIST = "[data-nav-list]";

/** How long after a first g a second one still means the top, as vc's own gg in the chat. */
const GG_MS = 800;

/** The rows of a list that can take focus, in the order they are drawn. */
function rowsOf(list: Element): HTMLElement[] {
  const rows = list.querySelectorAll<HTMLElement>(list.getAttribute("data-nav-list") ?? "");
  return [...rows].filter((r) => !(r instanceof HTMLButtonElement && r.disabled) && drawn(r));
}

/** Which way a key moves in a list: the arrows always, j and k with the Vim keys on; 0 for any other key. */
function direction(key: string, vimKeys: boolean): -1 | 0 | 1 {
  if (key === "ArrowDown" || (vimKeys && key === "j")) return 1;
  if (key === "ArrowUp" || (vimKeys && key === "k")) return -1;
  return 0;
}

/** One row on from `at` (-1 when no row has focus yet), stopping at the ends or, with `wrap`, going round them. */
function moveBy(by: -1 | 1, at: number, count: number, wrap: boolean): number {
  const to = at + by;
  if (to >= 0 && to < count) return to;
  if (wrap && at !== -1) return to < 0 ? count - 1 : 0;
  return to < 0 ? 0 : count - 1;
}

/**
 * Where a key moves in a list of `count` rows from row `at` (-1 when focus is not on a row yet); null for other keys.
 * With Settings › Vim's Vim keys off only the arrows move, and its Wrap at the ends goes round the ends.
 */
function step(key: string, at: number, count: number, afterG: boolean, vim: VimSettings): number | null {
  const by = direction(key, vim.vimKeys);
  if (by !== 0) return moveBy(by, at, count, vim.listWrap);
  if (!vim.vimKeys) return null;
  if (key === "G") return count - 1;
  if (key === "g" && afterG) return 0;
  return null;
}

/**
 * j/k (and the arrows), gg and G in the list focus is in (plan M2 K2): the sidebar, History, the pull requests. From
 * the view itself, with no row focused yet, they go to its first list. ↵ is the row's own: it presses the button.
 * `lastG` holds when a lone g was pressed, for gg.
 */
function listKey(e: KeyboardEvent, main: HTMLElement | null, lastG: { at: number }, vim: VimSettings): boolean {
  // A view that took the key for itself (Needs you's J and K between cards) keeps it.
  if (e.defaultPrevented) return false;
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !(e.target instanceof HTMLElement)) return false;
  const list = e.target.closest(LIST) ?? (e.target === main ? main.querySelector(LIST) : null);
  if (!list) return false;
  const rows = rowsOf(list);
  const at = rows.indexOf(e.target);
  const afterG = e.key === "g" && e.timeStamp - lastG.at < GG_MS;
  lastG.at = e.key === "g" && !afterG ? e.timeStamp : 0;
  const to = step(e.key, at, rows.length, afterG, vim);
  if (to === null || rows.length === 0) return false;
  e.preventDefault();
  rows[to]?.focus();
  return true;
}

/** When the last key typed into a field came, and the field if it was the first letter of Settings › Vim's pair. */
export type Typed = { at: number; field: HTMLElement | null };

/** Whether a key is a bare h or l where keys act, outside a sheet, that no view took for itself first. */
function freeHl(e: KeyboardEvent, main: HTMLElement): boolean {
  if (e.key !== "h" && e.key !== "l") return false;
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || typing(e.target)) return false;
  return !sheetOver(main) && !(e.target instanceof Element && e.target.closest('[role="dialog"]'));
}

/**
 * Settings › Vim's h and l between panes, set to Always: a bare h or l focuses the pane left or right, as Space h and
 * Space l do. The window hears it after the views, so a view that uses the key (vc's L for its Live pane) keeps it.
 */
function paneKey(e: KeyboardEvent, main: HTMLElement | null, vim: VimSettings): boolean {
  if (!main || !vim.vimKeys || vim.hlPanes !== "always" || !freeHl(e, main)) return false;
  e.preventDefault();
  focusPane(main, e.key === "h" ? -1 : 1);
  return true;
}

/**
 * The window's normal-mode keys, before its ⌘ keys: out of a field (Esc, jk…), then j/k, gg and G in a list, then h
 * and l between panes when Settings › Vim says Always.
 */
export function normalKey(
  e: KeyboardEvent,
  main: HTMLElement | null,
  memory: { lastG: { at: number }; typed: Typed },
  vim: VimSettings,
): boolean {
  return leaveField(e, main, vim, memory.typed) || listKey(e, main, memory.lastG, vim) || paneKey(e, main, vim);
}

/** The window's panes from left to right: the sidebar, then the session's chat and screen, else the view itself. */
function panes(main: HTMLElement): HTMLElement[] {
  const side = document.querySelector<HTMLElement>(".kd-sidebar");
  // vc's rail (the chat) and pane (the screen) side by side; a pane nested in another isn't one of its own.
  const inner = [...main.querySelectorAll<HTMLElement>(".rail, .pane")].filter(
    (p) => drawn(p) && p.parentElement?.closest(".rail, .pane") === null,
  );
  return [...(side ? [side] : []), ...(inner.length > 0 ? inner : [main])];
}

/**
 * Scrolls `session`, just shown, to what its coordinator decided last, and opens the turn that holds it when it is
 * folded. That may not be drawn yet, and the chat first goes to its own place in the frame it is shown in, so this comes
 * a frame later. Without such a turn it stays there.
 */
export function scrollToDecided(main: HTMLElement, session: string): void {
  const inLook = (what: string) => main.querySelector<HTMLElement>(`[data-session="${session}"] [data-look]${what}`);
  const scroll = () => {
    const list = inLook(" [data-decided]");
    list?.scrollIntoView({ block: "center" });
    // The browser tells the chat a frame later, and until then it follows its end when anything in it is drawn again.
    list?.closest(".kd-chat")?.dispatchEvent(new Event("scroll"));
  };
  const go = () => {
    if (!inLook("")) return false;
    inLook('[aria-expanded="false"]')?.click();
    requestAnimationFrame(() => requestAnimationFrame(scroll));
    return true;
  };
  if (go()) return;
  const late = new MutationObserver(() => {
    if (go()) stop();
  });
  const timer = setTimeout(() => stop(), LATE_MS);
  const stop = () => {
    late.disconnect();
    clearTimeout(timer);
  };
  // The turns can be drawn before what was decided is read.
  late.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-look"] });
}

/** What takes focus in a pane: its picked row or focus target, else its first control, else the pane itself. */
function focusIn(pane: HTMLElement): void {
  const marked = [...pane.querySelectorAll<HTMLElement>("[aria-current], [data-view-focus]")].find(drawn);
  const first = [...pane.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], textarea, input, iframe")].find(
    drawn,
  );
  const to = marked ?? first;
  if (to) to.focus();
  else pane.focus({ preventScroll: true });
}

/**
 * h and l under Space: focus the pane left (-1) or right (1) of the one focus is in. Resting on the view after Esc
 * left its message box, focus counts as in the box's pane; with no target, h goes to the sidebar and l to the first.
 */
export function focusPane(main: HTMLElement, step: -1 | 1): void {
  const all = panes(main);
  const target = targetIn(main);
  const from = document.activeElement === main && target ? target : document.activeElement;
  const at = all.findIndex((p) => p.contains(from));
  const to = at === -1 ? (step < 0 ? 0 : 1) : Math.min(Math.max(at + step, 0), all.length - 1);
  const pane = all[Math.min(to, all.length - 1)];
  if (pane) focusIn(pane);
}

function focusBox(box: HTMLTextAreaElement | undefined): void {
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
}

const messageBoxes = (main: HTMLElement) =>
  [...main.querySelectorAll<HTMLTextAreaElement>("textarea.kd-composer-box")].filter(drawn);

/** m under Space: the shown session's message box, with the caret at the end as ⌘L puts it. */
export function focusMessageBox(main: HTMLElement): void {
  focusBox(messageBoxes(main)[0]);
}

/**
 * The same for `session`, just shown, whose box may not be drawn or take text yet. Esc or a focus the user moves
 * meanwhile wins, as in `useViewFocus`.
 */
export function focusMessageBoxOf(main: HTMLElement, session: string): void {
  const tryNow = () => {
    const box = messageBoxes(main).find((b) => b.closest<HTMLElement>("[data-session]")?.dataset.session === session);
    focusBox(box);
    return box !== undefined && document.activeElement === box;
  };
  if (tryNow()) return;
  const late = new MutationObserver(() => {
    if (!idle(main) || tryNow()) stop();
  });
  const onEsc = (e: KeyboardEvent) => e.key === "Escape" && stop();
  const timer = setTimeout(() => stop(), LATE_MS);
  const stop = () => {
    late.disconnect();
    clearTimeout(timer);
    window.removeEventListener("keydown", onEsc);
  };
  late.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
  window.addEventListener("keydown", onEsc);
}
