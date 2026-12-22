// What moves in the chat, each time because Claude or the user did something (DESIGN.md "What moves"). Played once from
// script and not in CSS, where a session shown again would play all of it again.

import { useLayoutEffect, useRef } from "react";

type Time = "--motion-state" | "--motion-step" | "--motion-band" | "--motion-rise" | "--motion-sway" | "--motion-send";

export const motionOn = () => window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

/** Not with reduced motion, and not for what a chat already held when it opened: that happened before. */
export const mayMove = (el: Element) => motionOn() && el.closest("[data-opened]") !== null;

export function play(el: Element, frames: Keyframe[], time: Time, easing: "ease-out" | "ease-in" | "ease-in-out") {
  const duration = Number.parseFloat(getComputedStyle(el).getPropertyValue(time));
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
  el.parentElement?.querySelector(":scope > [data-leaving]")?.remove();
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
