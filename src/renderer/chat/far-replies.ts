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

function watchOf(log: Element): Watch {
  const known = watches.get(log);
  if (known) return known;
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting, boundingClientRect } of entries) {
        const reply = target as HTMLElement;
        if (isIntersecting) near(reply);
        // A session you aren't at is hidden, and its texts have no height then.
        else if (boundingClientRect.height > 0 && reply.dataset.far === undefined) {
          reply.style.setProperty("--tall", `${boundingClientRect.height}px`);
          reply.dataset.far = "";
        }
      }
    },
    { root: log, rootMargin: "800px 0px" },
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
 * Marks a text of Claude's with `data-far` and its height in `--tall` while it is more than a screen away. It is measured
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
