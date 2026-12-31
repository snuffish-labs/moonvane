// What moves in the chat, each time because Claude or the user did something (DESIGN.md "What moves"). Played once from
// script and not in CSS, where a session shown again would play all of it again.

import { useLayoutEffect, useRef } from "react";
import { motionOn } from "../motion-on.js";

type Time = "--motion-state" | "--motion-step" | "--motion-band" | "--motion-rise" | "--motion-sway" | "--motion-send";

/** Not with reduced motion, and not for what a chat already held when it opened: that happened before. */
export const mayMove = (el: Element) => motionOn() && el.closest("[data-opened]") !== null;

/** Each time as the tokens have it. Asking the page lays the whole log out, so it is asked once. */
const times = new Map<Time, number>();

function lasting(time: Time): number {
  const known = times.get(time);
  if (known !== undefined) return known;
  const ms = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(time));
  times.set(time, ms);
  return ms;
}

export function play(el: Element, frames: Keyframe[], time: Time, easing: "ease-out" | "ease-in" | "ease-in-out") {
  const duration = lasting(time);
  return el.animate(frames, { duration, easing });
}

const rise = (from: number): Keyframe[] => [{ opacity: 0, transform: `translateY(${from}px)` }, {}];

/** Behind what stands under it: moved down by its own height, with what would lie over that cut off. */
const TUCKED: Keyframe = { transform: "translateY(100%)", clipPath: "inset(0 0 100% 0)" };
const OUT: Keyframe = { transform: "none", clipPath: "inset(0)" };

/**
 * Fades an element in and up as it arrives in the turn that runs: a step, or a word that took another's place. What is
 * there when the turn is over, or comes while something waits on the user, just stands there.
 */
export function useArrival<T extends HTMLElement>(what: "step" | "word") {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !mayMove(el) || !el.closest("[data-live]") || el.closest("[data-waiting]")) return;
    if (what === "step") play(el, rise(6), "--motion-step", "ease-out");
    else play(el, rise(4), "--motion-state", "ease-out");
  }, [what]);
  return ref;
}

/**
 * Plays the end of a turn on the line under your words, which is there from the turn's start: how it ended comes in for
 * Working, and Claude's result or error for what Claude was doing.
 */
export function useTurnEnd(ended: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const before = useRef(ended);
  useLayoutEffect(() => {
    if (ended && !before.current && ref.current) endTurn(ref.current);
    before.current = ended;
  }, [ended]);
  return ref;
}

function endTurn(state: HTMLElement): void {
  if (!mayMove(state) || state.closest("[data-waiting]")) return;
  const [ring, words] = state.children;
  if (ring) play(ring, [{ opacity: 0, transform: "scale(0.8)" }, {}], "--motion-step", "ease-out");
  if (words) play(words, rise(4), "--motion-state", "ease-out");
  const top = state.closest(".kd-turn")?.querySelector(".kd-result, .kd-ended-error, .kd-ended-title");
  const log = state.closest(".kd-chat");
  if (!top || !log) return;
  const { scrollTop } = log;
  // A log that follows its end scrolls after this, and nothing has been painted before the next frame.
  requestAnimationFrame(() => opensDown(top, log, log.scrollTop - scrollTop));
}

/**
 * Opens an element from the one line that stood in its place, and moves what stands under it down with its edge. Where
 * the log `scrolled` by what the element added, what stands under it stays where it was, and so it isn't moved.
 */
function opensDown(el: Element, log: Element, scrolled: number): void {
  const { height, bottom } = el.getBoundingClientRect();
  if (bottom <= log.getBoundingClientRect().top) return;
  const token = (name: string) => Number.parseFloat(getComputedStyle(el).getPropertyValue(name));
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const line = token("--text-xl") * rem * token("--leading-xl");
  const more = Math.max(0, height - line - Math.max(0, scrolled));
  play(el, [{ opacity: 0, clipPath: `inset(0 0 ${more}px)` }, { clipPath: "inset(0)" }], "--motion-band", "ease-out");
  if (more === 0) return;
  for (let under = el.nextElementSibling; under; under = under.nextElementSibling) {
    play(under, [{ transform: `translateY(${-more}px)` }, {}], "--motion-band", "ease-out");
  }
}

/** Slides an element up out of what stands under it. */
export function slideOut(el: HTMLElement): void {
  // The last one may still be on its way back, and would lie over this one.
  el.parentElement?.querySelector(":scope > :not(.kd-chat)[data-leaving]")?.remove();
  if (mayMove(el)) play(el, [TUCKED, OUT], "--motion-band", "ease-out");
}

/**
 * Slides an element back into what stands under it. The element itself is on its way out of the page, so a copy that
 * nothing can reach does the move, over the log and `bottom` px from the end of `over`.
 */
export function slideBack(el: HTMLElement, over: HTMLElement, bottom: () => number): void {
  if (!mayMove(el)) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  const { scrollTop } = el;
  ghost.inert = true;
  ghost.ariaHidden = "true";
  ghost.removeAttribute("aria-live");
  ghost.dataset.leaving = "";
  // What took its place is laid out by the next frame, and nothing has been painted before it.
  requestAnimationFrame(() => {
    // The whole chat went, or the element is in use again.
    if (!over.isConnected || el.childElementCount > 0) return;
    ghost.style.bottom = `${bottom()}px`;
    over.append(ghost);
    ghost.scrollTop = scrollTop;
    play(ghost, [OUT, TUCKED], "--motion-step", "ease-in").onfinish = () => ghost.remove();
  });
}

/**
 * Takes out what is over `top` of Claude's side of a turn, which then stands as it did. Moved with the turn as it
 * closes, the texts of a long one would each be laid out anew, and nobody sees them. It is measured now, and done once
 * the returned function is called.
 */
function cutOver(turn: HTMLElement, top: number): () => void {
  const claude = turn.querySelector(":scope > .kd-turn-claude");
  if (!claude) return () => undefined;
  const all = [...claude.children] as HTMLElement[];
  const places = all.map((el) => el.getBoundingClientRect());
  const shown = places.findIndex((at) => at.bottom > top);
  // One stays over the first that shows, whose own place may go by what it stands under. An empty text has no box.
  const stays = places.findLastIndex((at, i) => i < shown && at.height > 0);
  const start =
    claude.getBoundingClientRect().top + claude.clientTop + Number.parseFloat(getComputedStyle(claude).paddingTop);
  const down = (places[stays]?.top ?? 0) - start;
  return () => {
    if (stays < 1) return;
    for (const el of all.slice(0, stays)) el.remove();
    all[stays]?.style.setProperty("margin-top", `${down}px`);
  };
}

/**
 * Folds a turn that is about to give way to its row: what you saw of it closes to the row, and the turn under it rises
 * with its edge. React is done with `turn` once its row stands, so the element itself does the move over the log.
 */
export function foldTurn(turn: HTMLElement, log: HTMLElement): void {
  const column = log.closest<HTMLElement>(".kd-column");
  const view = log.getBoundingClientRect();
  if (!column || !mayMove(log) || log.closest("[data-waiting]") || view.height === 0) return;
  const { top: now, height } = turn.getBoundingClientRect();
  // A row to fold it with came over it in this very step, and hasn't been painted. A scrolled log makes up for that.
  const row = log.scrollTop === 0 ? turn.previousElementSibling : null;
  const top = now - (row?.matches(".kd-fold") ? row.getBoundingClientRect().height : 0);
  const edge = Math.min(top + height, view.bottom);
  if (edge <= view.top || top >= view.bottom) return;
  const cut = cutOver(turn, view.top - (top - now));
  requestAnimationFrame(() => {
    // The whole chat went.
    if (!log.isConnected) return;
    const next = [...log.querySelectorAll("[data-turn]")].at(-1);
    const row = next?.previousElementSibling;
    if (turn.isConnected || !next || !row?.matches(".kd-fold")) return;
    const [at, to] = [row.getBoundingClientRect(), next.getBoundingClientRect().top];
    if (edge <= to) return;
    const ghost = log.cloneNode() as HTMLElement;
    ghost.inert = true;
    ghost.ariaHidden = "true";
    ghost.removeAttribute("aria-live");
    ghost.dataset.leaving = "";
    const over = column.getBoundingClientRect();
    ghost.style.inset = `${view.top - over.top}px ${over.right - view.right}px ${over.bottom - view.bottom}px ${view.left - over.left}px`;
    cut();
    turn.style.top = `${top - view.top}px`;
    ghost.append(turn);
    column.append(ghost);
    const bottom = top + height;
    const closed = `inset(${Math.max(0, at.top - top)}px 0 ${Math.max(0, bottom - to)}px)`;
    const closes = [
      { clipPath: `inset(0 0 ${bottom - edge}px)`, opacity: 1 },
      { opacity: 1, offset: 0.6 },
      { clipPath: closed, opacity: 0 },
    ];
    play(turn, closes, "--motion-band", "ease-in-out").onfinish = () => ghost.remove();
    for (let el: Element | null = next; el; el = el.nextElementSibling) {
      play(el, [{ transform: `translateY(${edge - to}px)` }, {}], "--motion-band", "ease-in-out");
    }
  });
}
