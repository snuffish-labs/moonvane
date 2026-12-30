// The groups of the section you are in, under its name in Settings' list (plan SF2, board SF-sessions).
import { useLayoutEffect, useState } from "react";

/** The page. Looked up, since a ref to it is still empty when the list, which stands before it, first asks. */
const pageOf = () => document.querySelector<HTMLElement>(".kd-settings-main");
const sectionOf = (section: string) => pageOf()?.querySelector(`[data-section="${section}"]`) ?? null;

const groupsIn = (section: Element) =>
  [...section.querySelectorAll<HTMLElement>(".kd-settings-caps")].filter((caps) => !caps.closest("[hidden]"));

/** How far a group is under the section's name, which stays at the page's top. */
const under = (section: Element, caps: HTMLElement) =>
  (caps.parentElement ?? caps).getBoundingClientRect().top -
  (section.querySelector(".kd-settings-head")?.getBoundingClientRect().bottom ?? 0);

/**
 * A button for each group of `section`, with the one you are in marked. They are read from the page, since what loads
 * late, such as Accounts, brings groups of its own. A section with one group has nothing to unfold.
 */
export function SectionGroups({ section, title }: { section: string; title: string }) {
  const [{ names, at }, setGroups] = useState<{ names: string[]; at: number }>({ names: [], at: 0 });
  useLayoutEffect(() => {
    const el = pageOf();
    const shown = sectionOf(section);
    if (!el || !shown) return;
    const read = () => {
      const groups = groupsIn(shown);
      // A pixel to spare for a zoom that rounds.
      const at = Math.max(
        0,
        groups.findLastIndex((g) => under(shown, g) <= 1),
      );
      const names = groups.map((g) => g.textContent ?? "");
      setGroups((was) => (was.at === at && was.names.join("\n") === names.join("\n") ? was : { names, at }));
    };
    read();
    const filled = new ResizeObserver(read);
    filled.observe(shown);
    el.addEventListener("scroll", read, { passive: true });
    return () => {
      filled.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, [section]);
  if (names.length < 2) return null;
  const go = (index: number) => {
    const [el, shown] = [pageOf(), sectionOf(section)];
    const group = shown && groupsIn(shown)[index];
    if (el && group) el.scrollTop += under(shown, group);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's fields, and these are places on the page.
    <div className="kd-settings-in" role="group" aria-label={title}>
      {names.map((name, i) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: two groups can have the same name, and a group is its place.
          key={i}
          type="button"
          className="kd-settings-to-group"
          title={name}
          aria-current={i === at ? "location" : undefined}
          onClick={() => go(i)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
