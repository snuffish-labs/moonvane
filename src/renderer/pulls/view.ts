// How you want the pull requests listed (plan PL6, board PL-view): grouped, sorted, and what is left out. Kept in the
// page's own storage, so the next start shows the same.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type Place, placeOfPull } from "../../shared/place.js";
import { minutesOf } from "./found.js";
import { keyOf, NEXT_GROUPS, type NextPull, shortName, together } from "./next.js";

const STORE = "moonvane.pullView";

export const GROUPINGS = [
  { value: "next", label: "What's next", button: "Group by what's next" },
  { value: "person", label: "Person", button: "Group by person" },
  { value: "repository", label: "Repository", button: "Group by repository" },
] as const;
export const SORTS = [
  { value: "next", label: "Next first" },
  { value: "oldest", label: "Oldest first" },
  { value: "shortest", label: "Shortest first" },
] as const;

/** One repository or person, by an id that a rename leaves alone, and the name to show for it. */
export type Only = { id: string; name: string };
export type View = {
  group: (typeof GROUPINGS)[number]["value"];
  sort: (typeof SORTS)[number]["value"];
  updates: boolean;
  drafts: boolean;
  /** What every list of the window is narrowed to, and which of its repositories shows here; null for all. */
  place: Place | null;
  repository: Only | null;
  person: Only | null;
};
/** The view but for what the whole window is narrowed to (`narrowed.ts`), which is kept apart. */
export type KeptView = Omit<View, "place" | "repository">;
const KEPT: KeptView = { group: "next", sort: "next", updates: true, drafts: true, person: null };
export const PLAIN: View = { ...KEPT, place: null, repository: null };

/** What was kept, field by field: one that a later version wrote and this one doesn't know is as if never chosen. */
export function readView(): KeptView {
  const text = localStorage.getItem(STORE);
  const data: unknown = text === null ? null : JSON.parse(text);
  if (typeof data !== "object" || data === null) return KEPT;
  const kept = data as Partial<Record<keyof View, unknown>>;
  const only = (v: unknown): Only | null =>
    typeof v === "object" && v !== null && "id" in v && "name" in v ? { id: String(v.id), name: String(v.name) } : null;
  return {
    group: GROUPINGS.find((g) => g.value === kept.group)?.value ?? KEPT.group,
    sort: SORTS.find((s) => s.value === kept.sort)?.value ?? KEPT.sort,
    updates: kept.updates !== false,
    drafts: kept.drafts !== false,
    person: only(kept.person),
  };
}

export const writeView = (view: KeptView) => localStorage.setItem(STORE, JSON.stringify(view));

/** `full` tells apart two with the same name. */
type Named = Only & { full: string };
export const repositoryOf = (p: InboxPull): Named => ({
  id: `${p.organization}/${p.repositoryId}`,
  name: p.repository,
  full: `${p.project}/${p.repository}`,
});
/** You have an id per organization, and are one person all the same. */
const personOf = (p: InboxPull): Named =>
  p.group === "yours"
    ? { id: "you", name: "You", full: "You" }
    : { id: p.author.id, name: shortName(p.author.name), full: p.author.name };

/** Every one of a kind among the pull requests, in their order. */
function each(entries: NextPull[], of: (p: InboxPull) => Named): Only[] {
  const all = [...new Map(entries.map((e) => [of(e.pull).id, of(e.pull)])).values()];
  return all.map(({ id, name, full }) => ({
    id,
    name: all.filter((o) => o.name === name).length > 1 ? full : name,
  }));
}
const byName = (a: Only, b: Only) => a.name.localeCompare(b.name);
export const repositoriesIn = (entries: NextPull[]) => each(entries, repositoryOf).sort(byName);
/** The repositories to choose between, each with how many of `shown` are in it. The chosen one stays with none open. */
export function repositoryCounts(all: NextPull[], shown: NextPull[], chosen: Only | null) {
  const open = repositoriesIn(all);
  const gone = chosen && !open.some((r) => r.id === chosen.id) ? [chosen] : [];
  return [...open, ...gone]
    .sort(byName)
    .map((r) => ({ ...r, count: shown.filter((e) => repositoryOf(e.pull).id === r.id).length }));
}
export const peopleIn = (entries: NextPull[]) => each(entries, personOf).sort(byName);

/** Entries without what an entry builds on when that isn't among them, since it stands under it no more. */
export function standing(entries: NextPull[]): NextPull[] {
  const keys = new Set(entries.map((e) => keyOf(e.pull)));
  return entries.map((e) => (e.on && !keys.has(keyOf(e.on)) ? { ...e, on: null } : e));
}

/** Whether a pull request is where the window is narrowed to. */
export const shows = ({ place, repository }: Pick<View, "place" | "repository">, pull: InboxPull) =>
  (!place || place.id === placeOfPull(pull).id) && (!repository || repository.id === repositoryOf(pull).id);

/** The entries that the view doesn't leave out. */
export function inView(entries: NextPull[], view: View, ledTo: string | null = null): NextPull[] {
  return standing(
    entries.filter(
      ({ pull, group }) =>
        keyOf(pull) === ledTo ||
        ((view.updates || group !== "deps") &&
          (view.drafts || !pull.draft) &&
          shows(view, pull) &&
          (!view.person || view.person.id === personOf(pull).id)),
    ),
  );
}

/** What the view leaves out, each with the view that has it back. The repositories over the list say which one shows. */
export function leftOut(view: View): { text: string; without: View }[] {
  return [
    ...(view.person
      ? [
          {
            text: view.person.name === "You" ? "Only yours" : `Only ${view.person.name}`,
            without: { ...view, person: null },
          },
        ]
      : []),
    ...(view.updates ? [] : [{ text: "No dependency updates", without: { ...view, updates: true } }]),
    ...(view.drafts ? [] : [{ text: "No drafts", without: { ...view, drafts: true } }]),
  ];
}

export type Section = { key: string; title: string; rows: NextPull[] };

/** Those Claude hasn't timed come last, in the order they had. */
const SORTED: Record<Exclude<View["sort"], "next">, (e: NextPull) => number> = {
  oldest: (e) => Date.parse(e.pull.created),
  shortest: (e) => minutesOf(e.pull) ?? Number.MAX_SAFE_INTEGER,
};

/** The groups as the list shows them, from entries in the order to take them. A group starts where its first one did. */
export function sectionsOf(entries: NextPull[], view: View): Section[] {
  const inOrder = (rows: NextPull[]) => {
    if (view.sort === "next") return standing(rows);
    const by = SORTED[view.sort];
    // The updates to review in one go stay side by side.
    const batch = new Set(view.group === "next" ? together(rows) : []);
    return rows
      .map((e) => ({ ...e, on: null }))
      .sort((a, b) => Number(batch.has(b.pull)) - Number(batch.has(a.pull)) || by(a) - by(b));
  };
  if (view.group === "next")
    return NEXT_GROUPS.map((g) => ({
      key: g.group,
      title: g.title,
      rows: inOrder(entries.filter((e) => e.group === g.group)),
    })).filter((s) => s.rows.length > 0);
  const of = view.group === "person" ? personOf : repositoryOf;
  return each(entries, of).map(({ id, name }) => ({
    key: id,
    title: name,
    rows: inOrder(entries.filter((e) => of(e.pull).id === id)),
  }));
}
