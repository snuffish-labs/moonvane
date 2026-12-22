// What moves in the chat, each time because Claude or the user did something (DESIGN.md "What moves"). Played once from
// script and not in CSS, where a session shown again would play all of it again.

import { useLayoutEffect, useRef } from "react";

type Time = "--motion-state" | "--motion-step" | "--motion-band";

const mayMove = () => window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

function play(el: HTMLElement, frames: Keyframe[], time: Time, easing: "ease-out" | "ease-in"): Animation {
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
    if (!mayMove() || !el?.closest("[data-live]") || el.closest("[data-waiting]")) return;
    if (what === "step") play(el, rise(6), "--motion-step", "ease-out");
    else play(el, rise(4), "--motion-state", "ease-out");
  }, [what]);
  return ref;
}

/** Slides an element up out of what stands under it. */
export function slideOut(el: HTMLElement): void {
  if (mayMove()) play(el, [TUCKED, OUT], "--motion-band", "ease-out");
}

/**
 * Slides an element back into what stands under it. The element itself is on its way out of the page, so a copy that
 * nothing can reach does the move, over the log and `bottom` px from the end of `over`.
 */
export function slideBack(el: HTMLElement, over: HTMLElement, bottom: () => number): void {
  if (!mayMove()) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  const { scrollTop } = el;
  ghost.inert = true;
  ghost.ariaHidden = "true";
  ghost.removeAttribute("aria-live");
  ghost.dataset.leaving = "";
  // What took its place is laid out by the next frame, and nothing has been painted before it.
  requestAnimationFrame(() => {
    ghost.style.bottom = `${bottom()}px`;
    over.append(ghost);
    ghost.scrollTop = scrollTop;
    play(ghost, [OUT, TUCKED], "--motion-step", "ease-in").onfinish = () => ghost.remove();
  });
}
