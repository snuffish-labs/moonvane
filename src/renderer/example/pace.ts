// How fast a demonstration is done (plan TR17): at a pace you can follow for the step that is shown, on hold while you
// have paused it, and at once for the steps before it, for one you skip and once the example is yours.

import type { Pace } from "../../shared/example.js";

const TICK_MS = 16;
/** How long the pointer stands where it is needed when it may not glide there. */
const JUMP_MS = 250;

let pace: Pace = "skip";
/** The step the Tour wants, and the one that is being done. */
let wanted = 0;
let doing = 0;

export function keepPace(now: Pace, upTo: number): void {
  pace = now;
  wanted = upTo;
}

export function beginStep(step: number): void {
  doing = step;
}

/** Whether what is done now is shown being done. */
export const isActed = (): boolean => doing === wanted && (pace === "act" || pace === "hold");

/** Ends after `ms` that weren't on hold, or at once when nothing is acted. `draw` gets how much of them has passed. */
export async function rest(ms: number, draw?: (part: number) => void): Promise<void> {
  let spent = 0;
  let last = performance.now();
  while (isActed() && spent < ms) {
    draw?.(spent / ms);
    await new Promise((done) => setTimeout(done, TICK_MS));
    const now = performance.now();
    if (pace !== "hold") spent += now - last;
    last = now;
  }
  draw?.(1);
}

/** The same for something that moves: with reduced motion it is where it goes at once. */
export function glide(ms: number, draw: (part: number) => void): Promise<void> {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) return rest(ms, draw);
  draw(1);
  return rest(Math.min(ms, JUMP_MS));
}
