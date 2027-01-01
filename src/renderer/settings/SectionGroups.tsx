// The groups of a section under its name in Settings' list (plan SF2, board SF-sessions), and how many rows a search leaves
// in each, in a section and in all (plan SF3, board SF-search). Both are read from the page, since what loads late, such as
// Accounts, brings groups and rows of its own. A group can also say there how it is, as your server's do (plan SV8, board
// SV-server): its heading has that in `data-says`, with a `data-tone` for its colour.
import { useLayoutEffect, useState } from "react";

/** The page. Looked up, since a ref to it is still empty when the list, which stands before it, first asks. */
const pageOf = () => document.querySelector<HTMLElement>(".kd-settings-main");
const sectionOf = (section: string) => pageOf()?.querySelector(`[data-section="${section}"]`) ?? null;

/** Groups that something else on the page stands in place of, such as your server's view: they come back when asked to. */
const BEHIND = "[data-behind]";
export const COMES_BACK = "comes-back";

const groupsIn = (section: Element) =>
  [...section.querySelectorAll<HTMLElement>(".kd-settings-caps")].filter((caps) => !caps.closest("[hidden]"));

/** A row of its own: not one that only explains the others, nor one of those that a project opens to. */
const isFound = (row: Element) =>
  !row.closest("[hidden]") &&
  !row.matches(".kd-settings-project > .kd-settings-row ~ .kd-settings-row") &&
  !(row.childElementCount === 1 && row.firstElementChild?.matches(".kd-settings-note"));

const rowsIn = (part: Element | null) =>
  [...(part?.querySelectorAll(".kd-settings-row, .kd-key-row") ?? [])].filter(isFound).length;

/** Whether a found part still waits for you to come near it, so its rows aren't counted yet. */
const isWaiting = (part: Element | null) =>
  [...(part?.querySelectorAll(".kd-settings-part:empty") ?? [])].some((waiting) => !waiting.closest("[hidden]"));

/** How many rows the search `q` left in `section`, or on the whole page, with a + while some haven't loaded. */
export function RowsFound({ section, q }: { section?: string; q: string }) {
  const [count, setCount] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `q` is the trigger: it changes which rows are there.
  useLayoutEffect(() => {
    const read = () => {
      const part = section === undefined ? pageOf() : sectionOf(section);
      const rows = rowsIn(part);
      setCount(rows === 0 ? "" : `${rows}${isWaiting(part) ? "+" : ""}`);
    };
    read();
    const page = pageOf();
    // A section can also come later, such as Projects once they are read.
    const filled = new MutationObserver(read);
    if (page) filled.observe(page, { childList: true, subtree: true });
    return () => filled.disconnect();
  }, [section, q]);
  if (count === "") return null;
  return (
    <span className="kd-settings-count">
      {count}
      {section === undefined && <span className="kd-sr-only"> found</span>}
    </span>
  );
}

/** How far a group is under the section's name, which stays at the page's top. */
const under = (section: Element, caps: HTMLElement) =>
  (caps.parentElement ?? caps).getBoundingClientRect().top -
  (section.querySelector(".kd-settings-head")?.getBoundingClientRect().bottom ?? 0);

type Groups = { of: { name: string; rows: number; says: string | undefined; tone: string | undefined }[]; at: number };

/**
 * A button for each group of `section`, with the one you are in marked, or during the search `q` with how many rows are
 * left in it. A section with one group has nothing to unfold, but in a search it says which one that is.
 */
export function SectionGroups({ section, title, q }: { section: string; title: string; q: string }) {
  const [{ of, at }, setGroups] = useState<Groups>({ of: [], at: 0 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `q` is a trigger too: it changes which groups are there.
  useLayoutEffect(() => {
    const el = pageOf();
    const shown = sectionOf(section);
    if (!el || !shown) return;
    const read = () => {
      const groups = groupsIn(shown);
      // A pixel to spare for a zoom that rounds. While something stands in their place you are in none of them.
      const at = groups[0]?.closest(BEHIND)
        ? -1
        : Math.max(
            0,
            groups.findLastIndex((g) => under(shown, g) <= 1),
          );
      const of = groups.map((g) => ({
        ...{ name: g.textContent ?? "", rows: rowsIn(g.parentElement) },
        ...{ says: g.dataset.says, tone: g.dataset.tone },
      }));
      setGroups((was) => (was.at === at && JSON.stringify(was.of) === JSON.stringify(of) ? was : { of, at }));
    };
    read();
    const filled = new ResizeObserver(read);
    filled.observe(shown);
    // It changes without changing the page's size.
    const said = new MutationObserver(read);
    said.observe(shown, { subtree: true, attributeFilter: ["data-says", "data-tone", "data-behind"] });
    el.addEventListener("scroll", read, { passive: true });
    return () => {
      filled.disconnect();
      said.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, [section, q]);
  if (of.length < (q ? 1 : 2)) return null;
  const go = (index: number) => {
    const [el, shown] = [pageOf(), sectionOf(section)];
    const group = shown && groupsIn(shown)[index];
    group?.closest(BEHIND)?.dispatchEvent(new Event(COMES_BACK));
    if (el && group) el.scrollTop += under(shown, group);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's fields, and these are places on the page.
    <div className="kd-settings-in" role="group" aria-label={title}>
      {of.map(({ name, rows, says, tone }, i) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: two groups can have the same name, and a group is its place.
          key={i}
          type="button"
          className="kd-settings-to-group"
          title={name}
          aria-current={!q && i === at ? "location" : undefined}
          onClick={() => go(i)}
        >
          <span className="kd-settings-name">{name}</span>
          {q && rows > 0 && <span className="kd-settings-count"> {rows}</span>}
          {!q && says && (
            <span className="kd-settings-says" data-tone={tone}>
              {" "}
              {says}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
