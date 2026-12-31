// Claude's texts that are far from the view. They stay drawn, but the browser leaves them out of its work until they
// come near, or a long conversation gets slower with each text in it (decision 2165 does this in a review).

import { type RefObject, useLayoutEffect } from "react";

/**
 * What watches the texts of one log. `guessed`: those left out from the start, whose height nobody has measured, in
 * their order; `width` is 0 until the log is first laid out.
 */
type Watch = {
  seen: IntersectionObserver;
  sized: ResizeObserver;
  width: number;
  guessed: Set<HTMLElement>;
  idle: number | null;
};
const watches = new WeakMap<Element, Watch>();

function near(reply: HTMLElement): void {
  delete reply.dataset.far;
  reply.style.removeProperty("--tall");
}

function leaveOut(reply: HTMLElement, tall: number): void {
  reply.style.setProperty("--tall", `${tall}px`);
  reply.dataset.far = "";
}

/**
 * Lays texts out again and says how tall they are. Their heights may have changed meanwhile, as with the density in
 * Settings, or been a guess, and what you read then stays where it is: the browser's own scroll anchoring passes a size
 * container, as the log is.
 */
function layOut(replies: readonly HTMLElement[], log: Element): number[] {
  const { top } = log.getBoundingClientRect();
  const { scrollTop } = log;
  const atEnd = log.scrollHeight - scrollTop - log.clientHeight < 1;
  const before = replies.map((reply) => reply.getBoundingClientRect());
  replies.forEach(near);
  const tall = replies.map((reply) => reply.getBoundingClientRect().height);
  const more = before.reduce((sum, was, i) => (was.bottom <= top ? sum + (tall[i] ?? 0) - was.height : sum), 0);
  // From where it was: the browser has moved a log up already that got too short for its place.
  if (Math.abs(more) >= 1) log.scrollTop = atEnd ? log.scrollHeight : scrollTop + more;
  return tall;
}

/** About how tall a text is, for the scrollbar to be near right until it is measured. */
function guess(reply: HTMLElement): number {
  const lines = (reply.textContent ?? "").split("\n");
  return 24 * lines.reduce((n, line) => n + Math.ceil((line.length + 1) / 90), 0);
}

/**
 * Leaves out the texts over the last two screens of a conversation that is drawn for the first time, at its end. Laid
 * out to be measured first, they are most of the time it takes to show.
 */
function leaveOutFirst(log: Element): Set<HTMLElement> {
  const guessed: HTMLElement[] = [];
  let under = 0;
  for (const reply of [...log.querySelectorAll<HTMLElement>(".kd-reply")].reverse()) {
    const tall = guess(reply);
    if (under > 2 * window.innerHeight) {
      leaveOut(reply, tall);
      guessed.unshift(reply);
    }
    under += tall;
  }
  return new Set(guessed);
}

function measure(some: readonly HTMLElement[], log: Element, watch: Watch): void {
  layOut(some, log).forEach((tall, i) => {
    const reply = some[i];
    if (!reply) return;
    leaveOut(reply, tall);
    watch.guessed.delete(reply);
  });
}

/** Measures the guessed texts while the browser has nothing to do, a few at a time, the lowest first. */
function measureGuessed(log: Element, watch: Watch): void {
  if (watch.idle !== null || watch.guessed.size === 0) return;
  watch.idle = requestIdleCallback(() => {
    watch.idle = null;
    // Hidden, they have no height; they get a size as they show, which asks again.
    if (log.clientHeight === 0) return;
    measure([...watch.guessed].slice(-10), log, watch);
    measureGuessed(log, watch);
  });
}

const SCROLL_KEYS = ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "];

/**
 * Measures the texts still guessed at your first press, turn of the wheel or scroll key in the chat. Measured later,
 * each would move the log to keep what you read in place, and so stop the scroll or the glide you began.
 */
function measureBeforeScroll(log: Element, watch: Watch): void {
  const chat = log.closest(".kd-column") ?? log;
  const starts = ["pointerdown", "wheel", "keydown"] as const;
  const onStart = (e: Event) => {
    const isScroll = e instanceof KeyboardEvent ? SCROLL_KEYS.includes(e.key) : chat.contains(e.target as Node);
    if (watch.guessed.size > 0 && (!isScroll || log.clientHeight === 0)) return;
    if (watch.guessed.size > 0) measure([...watch.guessed], log, watch);
    for (const start of starts) window.removeEventListener(start, onStart, { capture: true });
  };
  for (const start of starts) window.addEventListener(start, onStart, { capture: true, passive: true });
}

function watchOf(log: Element): Watch {
  const known = watches.get(log);
  if (known) return known;
  const guessed = leaveOutFirst(log);
  const seen = new IntersectionObserver(
    (entries) => {
      const isFar = ({ dataset }: HTMLElement) => dataset.far !== undefined;
      const all = entries.map((e) => ({ reply: e.target as HTMLElement, comes: e.isIntersecting }));
      const come = all.filter(({ reply, comes }) => comes && isFar(reply)).map(({ reply }) => reply);
      if (come.length > 0) layOut(come, log);
      for (const reply of come) guessed.delete(reply);
      // As they are now: Claude may have written more since the entry was made. All are asked before any is marked, or
      // each would lay the log out again. In a session you aren't at they are hidden, and have no height.
      const goes = all.filter(({ reply, comes }) => !comes && !isFar(reply));
      const tall = goes.map(({ reply }) => reply.getBoundingClientRect().height);
      goes.forEach(({ reply }, i) => {
        if (tall[i]) leaveOut(reply, tall[i]);
      });
    },
    // Four of its heights away. Chromium lays a text out again by itself at one and a half heights of the window, which
    // is taller than the log, and this must come first, also when you scroll a whole screen at once.
    { root: log, rootMargin: "400% 0px" },
  );
  // It says nothing of a text that was hidden and shows again far away, so it looks anew as one gets a size.
  const sized = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if ((target as HTMLElement).dataset.far !== undefined) continue;
      seen.unobserve(target);
      seen.observe(target);
    }
    measureGuessed(log, watch);
  });
  const watch: Watch = { seen, sized, width: 0, guessed, idle: null };
  watches.set(log, watch);
  if (guessed.size > 0) measureBeforeScroll(log, watch);
  return watch;
}

/**
 * Marks a text of Claude's with `data-far` and its height in `--tall` while it is a few screens away. It is measured
 * again when its `text` changes, as Claude may still write what you have scrolled away from.
 */
export function useFar(ref: RefObject<HTMLElement | null>, text: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text has another height.
  useLayoutEffect(() => {
    const reply = ref.current;
    const log = reply?.closest(".kd-chat");
    if (!reply || !log || typeof IntersectionObserver === "undefined") return;
    const { seen, sized, guessed } = watchOf(log);
    if (!guessed.has(reply)) near(reply);
    seen.observe(reply);
    sized.observe(reply);
    // The marks stay: a turn that folds moves on over the log once React is done with it (`foldTurn`).
    return () => {
      guessed.delete(reply);
      seen.unobserve(reply);
      sized.unobserve(reply);
    };
  }, [ref, text]);
}

/** Lets go of the heights measured in a log of another width, as lines wrap anew. Before anything asks for a place. */
export function measureAnew(log: Element): void {
  const watch = watches.get(log);
  if (!watch || log.clientWidth === 0 || log.clientWidth === watch.width) return;
  const isFirst = watch.width === 0;
  watch.width = log.clientWidth;
  if (isFirst) return;
  watch.guessed.clear();
  for (const reply of log.querySelectorAll<HTMLElement>(".kd-reply[data-far]")) near(reply);
}
