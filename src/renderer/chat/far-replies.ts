// Claude's texts that are far from the view. They stay drawn, but the browser leaves them out of its work until they
// come near, or a long conversation gets slower with each text in it (decision 2165 does this in a review).

import { type RefObject, useLayoutEffect } from "react";

/** What watches the texts of one log. */
type Watch = { seen: IntersectionObserver; sized: ResizeObserver; width: number };
const watches = new WeakMap<Element, Watch>();

function near(reply: HTMLElement): void {
  delete reply.dataset.far;
  reply.style.removeProperty("--tall");
}

/**
 * Lays a text out again before you see it. Its height may have changed meanwhile, as with the density in Settings, and
 * what you read then stays where it is: the browser's own scroll anchoring passes a size container, as the log is.
 */
function comeNear(reply: HTMLElement, log: Element): void {
  const before = reply.getBoundingClientRect();
  near(reply);
  const more = reply.getBoundingClientRect().height - before.height;
  if (Math.abs(more) >= 1 && before.bottom <= log.getBoundingClientRect().top) log.scrollTop += more;
}

function watchOf(log: Element): Watch {
  const known = watches.get(log);
  if (known) return known;
  const seen = new IntersectionObserver(
    (entries) => {
      const isFar = ({ dataset }: HTMLElement) => dataset.far !== undefined;
      const all = entries.map((e) => ({ reply: e.target as HTMLElement, comes: e.isIntersecting }));
      for (const { reply, comes } of all) if (comes && isFar(reply)) comeNear(reply, log);
      // As they are now: Claude may have written more since the entry was made. All are asked before any is marked, or
      // each would lay the log out again. In a session you aren't at they are hidden, and have no height.
      const goes = all.filter(({ reply, comes }) => !comes && !isFar(reply));
      const tall = goes.map(({ reply }) => reply.getBoundingClientRect().height);
      goes.forEach(({ reply }, i) => {
        if (!tall[i]) return;
        reply.style.setProperty("--tall", `${tall[i]}px`);
        reply.dataset.far = "";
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
  });
  const watch = { seen, sized, width: log.clientWidth };
  watches.set(log, watch);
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
    const { seen, sized } = watchOf(log);
    near(reply);
    seen.observe(reply);
    sized.observe(reply);
    // The marks stay: a turn that folds moves on over the log once React is done with it (`foldTurn`).
    return () => {
      seen.unobserve(reply);
      sized.unobserve(reply);
    };
  }, [ref, text]);
}

/** Lets go of the heights measured in a log of another width, as lines wrap anew. Before anything asks for a place. */
export function measureAnew(log: Element): void {
  const watch = watches.get(log);
  if (!watch || log.clientWidth === 0 || log.clientWidth === watch.width) return;
  watch.width = log.clientWidth;
  for (const reply of log.querySelectorAll<HTMLElement>(".kd-reply[data-far]")) near(reply);
}
