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

/** When the hold that is on now began, and how long those before it took. */
let heldSince: number | null = null;
let heldFor = 0;
/** The app's own timers, each with what is left of it: they stand still on hold too. */
type Timer = { run: () => void; left: number; since: number; id: number };
const timers = new Map<number, Timer>();
let later = (run: () => void, ms: number): number => window.setTimeout(run, ms);
let forget = (id: number): void => window.clearTimeout(id);

function begin(timer: Timer): void {
  timer.since = performance.now();
  timer.id = later(timer.run, timer.left);
}

/** Holds the clock of the example, or has it go on, by what the pace and the step are now. */
function settle(): void {
  const isHeld = pace === "hold" && doing === wanted;
  const now = performance.now();
  if (isHeld && heldSince === null) {
    heldSince = now;
    for (const timer of timers.values()) {
      forget(timer.id);
      timer.left = Math.max(0, timer.left - (now - timer.since));
    }
  } else if (!isHeld && heldSince !== null) {
    heldFor += now - heldSince;
    heldSince = null;
    for (const timer of timers.values()) begin(timer);
  }
}

export function keepPace(now: Pace, upTo: number): void {
  pace = now;
  wanted = upTo;
  settle();
}

export function beginStep(step: number): void {
  doing = step;
  settle();
}

/** The time in the example, which stands still on hold. */
export const time = (): number => (heldSince ?? performance.now()) - heldFor;

/**
 * Has the page's timers stand still on hold, so that what waits in the app, such as an answer you can still undo, is
 * there when it goes on. To be called before the app is loaded.
 */
export function holdTimers(): void {
  later = window.setTimeout.bind(window) as typeof later;
  forget = window.clearTimeout.bind(window);
  // Far from the browser's own numbers, which intervals still get.
  let last = 1e9;
  window.setTimeout = ((fn: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    last += 1;
    const mine = last;
    const run = () => {
      timers.delete(mine);
      fn(...args);
    };
    const timer: Timer = { run, left: ms, since: 0, id: 0 };
    timers.set(mine, timer);
    if (heldSince === null) begin(timer);
    return mine;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => {
    const timer = timers.get(Number(id));
    forget(timer ? timer.id : Number(id));
    timers.delete(Number(id));
  };
}

/** Whether what is done now is shown being done. */
export const isActed = (): boolean => doing === wanted && (pace === "act" || pace === "hold");

/** Ends after `ms` that weren't on hold, or at once when nothing is acted. `draw` gets how much of them has passed. */
export function rest(ms: number, draw?: (part: number) => void): Promise<void> {
  return spend(ms, () => pace !== "hold", draw);
}

/** The same between two keys that the app takes together only when they come soon after each other. */
export const restOnHoldToo = (ms: number): Promise<void> => spend(ms, () => true);

async function spend(ms: number, counts: () => boolean, draw?: (part: number) => void): Promise<void> {
  let spent = 0;
  let last = performance.now();
  while (isActed() && spent < ms) {
    draw?.(spent / ms);
    await new Promise((done) => later(() => done(undefined), TICK_MS));
    const now = performance.now();
    if (counts()) spent += now - last;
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
