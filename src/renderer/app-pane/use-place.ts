// Keeps the app's page over its place in the window. The page is a view of its own that covers all of the window's, so
// while a menu or a sheet lies there a picture stands in for it (decision 2384).

import { type RefObject, useLayoutEffect, useState } from "react";
import { bridge } from "../bridge.js";
import type { AppScreen } from "../session/app-tab.js";

/** How far apart the points are that are looked at for something over the place: closer than any menu is wide or tall. */
const STEP = 48;

/** Whether something that isn't in `el` can be clicked over it. */
function covered(el: Element, { left, top, width, height }: DOMRect): boolean {
  const across = Math.ceil(width / STEP);
  const down = Math.ceil(height / STEP);
  for (let row = 0; row < down; row++)
    for (let at = 0; at < across; at++) {
      const over = document.elementFromPoint(left + ((at + 0.5) * width) / across, top + ((row + 0.5) * height) / down);
      if (over && !el.contains(over)) return true;
    }
  return false;
}

/** The largest box of `screen`'s shape that fits in `at`, no larger than `screen` itself, in the middle across. */
export function fitted(at: { x: number; y: number; width: number; height: number }, screen: AppScreen) {
  // A DOMRect's sizes aren't its own, so a copy of one has none.
  if (!screen) return { x: at.x, y: at.y, width: at.width, height: at.height };
  const scale = Math.min(1, at.width / screen.width, at.height / screen.height);
  const width = Math.round(screen.width * scale);
  return { x: Math.round(at.x + (at.width - width) / 2), y: at.y, width, height: Math.round(screen.height * scale) };
}

/**
 * Puts `session`'s page over `place` while `on`, and takes it out of sight when it leaves. Returns the picture to draw
 * there meanwhile.
 */
export function usePlace(
  place: RefObject<HTMLElement | null>,
  session: string,
  screen: AppScreen,
  onError: (err: unknown) => void,
): string | null {
  const [picture, setPicture] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = place.current;
    if (!el) return;
    const { app } = bridge();
    let said = "";
    let over = false;
    let frame = 0;
    const put = (at: Parameters<typeof app.place>[1]) => {
      const now = JSON.stringify(at);
      if (now === said) return;
      said = now;
      app.place(session, at).then(() => !over && setPicture(null), onError);
    };
    const look = () => {
      frame = 0;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return put(null);
      if (!covered(el, box)) {
        over = false;
        put({ ...fitted(box, screen), screen });
        return;
      }
      if (over) return;
      over = true;
      app
        .picture(session)
        .then((taken) => over && setPicture(taken), onError)
        // What lies over the place has to be seen, with a picture under it or not.
        .finally(() => over && put(null));
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    const sizes = new ResizeObserver(soon);
    sizes.observe(el);
    const changes = new MutationObserver(soon);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true });
    window.addEventListener("resize", soon);
    window.addEventListener("scroll", soon, true);
    return () => {
      over = false;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", soon);
      window.removeEventListener("scroll", soon, true);
      put(null);
    };
  }, [place, session, screen, onError]);
  return picture;
}
