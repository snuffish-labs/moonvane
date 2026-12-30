// Where you are on Settings' one page (plan SF1): the section at its top follows your scroll, and a link goes there.
import { type RefObject, startTransition, useEffect, useLayoutEffect, useRef } from "react";
import type { SettingsAt } from "./place.js";

type Place = { section: string; down: number };

const sectionsIn = (page: HTMLElement) => [...page.querySelectorAll<HTMLElement>("[data-section]:not([hidden])")];

/** How far a section's top is under the page's, where it stands when you go to it. */
const under = (page: HTMLElement, section: HTMLElement) =>
  section.getBoundingClientRect().top - page.getBoundingClientRect().top;

/** The last section whose top has come to the page's, with a pixel to spare for a zoom that rounds. */
function placeIn(page: HTMLElement): Place | null {
  const sections = sectionsIn(page);
  const at = sections.findLast((s) => under(page, s) <= 1) ?? sections[0];
  return at?.dataset.section ? { section: at.dataset.section, down: Math.max(0, -under(page, at)) } : null;
}

/** What you scroll with: until one of these, the page stays at the place it was sent to. */
const YOURS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** Hears of sections that fill in, and of your own scroll. */
function watch(page: HTMLElement, onFilled: () => void, onYours: () => void): () => void {
  const filled = new ResizeObserver(onFilled);
  for (const section of sectionsIn(page)) filled.observe(section);
  for (const input of YOURS) window.addEventListener(input, onYours, { capture: true, passive: true });
  return () => {
    filled.disconnect();
    for (const input of YOURS) window.removeEventListener(input, onYours, { capture: true });
  };
}

/**
 * Keeps `at` and the scroll of `page` together: `onAt` hears of each new section you scroll to, and an `at` that says
 * how far down goes there. A search starts at the top, and clearing it goes back to where you were. `isWhole` is false
 * while only the section you go to and the next are drawn. What it returns goes to a section among what a search found.
 */
export function useScrollPlace(
  page: RefObject<HTMLElement | null>,
  at: SettingsAt,
  onAt: (change: (was: SettingsAt) => SettingsAt) => void,
  { searching, isWhole }: { searching: string; isWhole: boolean },
): (section: string) => void {
  const place = useRef<Place>({ section: at.section, down: at.down ?? 0 });
  // Sections over the place you were sent to can still fill in, so the page is sent there again until you scroll.
  const held = useRef(false);
  const latest = useRef({ at, onAt });
  latest.current = { at, onAt };
  const searched = useRef("");

  const show = useRef(() => {
    const el = page.current;
    const section = el && sectionsIn(el).find((s) => s.dataset.section === place.current.section);
    if (el && section) el.scrollTop += under(el, section) + place.current.down;
  }).current;

  useLayoutEffect(() => {
    const { section, down } = at;
    const isSent = down !== null;
    if (isSent) place.current = { section, down };
    const isNewSearch = searched.current !== searching;
    searched.current = searching;
    if (searching && isNewSearch) page.current?.scrollTo?.({ top: 0 });
    if (searching || !(isSent || isNewSearch)) return;
    held.current = isSent;
    show();
  }, [at, searching, page, show]);
  // The sections over yours come in after it: the browser keeps your place only once the page has scrolled.
  useLayoutEffect(() => {
    if (isWhole && !searched.current) show();
  }, [isWhole, show]);

  useEffect(() => {
    const el = page.current;
    if (!el || searching || !isWhole) return;
    const onScroll = () => {
      // A search's own scroll can come before this stops listening.
      const now = held.current || searched.current ? null : placeIn(el);
      if (!now) return;
      place.current = now;
      const { at, onAt } = latest.current;
      if (now.section === at.section && at.down === null) return;
      // The window draws the new section's name in between frames, so the scroll never waits for it.
      startTransition(() => onAt((was) => ({ ...was, section: now.section, down: null })));
    };
    const letGo = () => {
      held.current = false;
    };
    const unwatch = watch(el, () => held.current && show(), letGo);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      unwatch();
      el.removeEventListener("scroll", onScroll);
    };
  }, [page, searching, isWhole, show]);

  // Among what a search found, a section can still fill in too, and the last one is too short to come to the top before.
  const found = useRef<string | null>(null);
  const showFound = useRef(() => {
    const el = page.current;
    const section = el && sectionsIn(el).find((s) => s.dataset.section === found.current);
    if (el && section) el.scrollTop += under(el, section);
  }).current;
  useEffect(() => {
    const el = page.current;
    if (!el || !searching) return;
    const letGo = () => {
      found.current = null;
    };
    letGo();
    return watch(el, showFound, letGo);
  }, [page, searching, showFound]);

  useEffect(
    () => () => {
      const { section, down } = place.current;
      latest.current.onAt((was) => ({ ...was, section, down }));
    },
    [],
  );

  return (section) => {
    found.current = section;
    showFound();
  };
}
