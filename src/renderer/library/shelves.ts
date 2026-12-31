// What the Library lists (plan LB5): the shelves main read, as groups of templates under tabs. No React.

import type { ShelfRef, Shelves, Template, TemplateRef } from "../../shared/templates.js";
import { ageOf } from "../clock.js";
import { fuzzyMatches } from "../fuzzy.js";
import { folderName } from "../window/sessions.js";
import { type ShelfTab, shelfTab, templateKey } from "./place.js";

/** A template on its shelf. */
export type Row = { at: TemplateRef; key: string; template: Template };

/** A shelf as the Library groups it: a project's kit, or your own. */
export type Group = {
  at: ShelfRef;
  tab: ShelfTab;
  /** Over its rows, and on its tab. */
  title: string;
  name: string;
  rows: Row[];
  /** A project whose kit isn't read, since its settings aren't trusted for good. */
  untrusted: boolean;
  /** Why the shelf, or a part of it, can't be read. */
  problems: string[];
};

const rowsOf = (at: ShelfRef, templates: readonly Template[]): Row[] =>
  templates.map((template) => {
    const ref = { ...at, file: template.file };
    return { at: ref, key: templateKey(ref), template };
  });

/** The shelves with something to show, each project's in the order main lists them, then your own. */
export function groupsOf(shelves: Shelves): Group[] {
  const own: ShelfRef = { shelf: "own" };
  return [
    ...shelves.projects
      .filter((p) => p.templates.length > 0 || !p.trusted || p.problems.length > 0)
      .map((p): Group => {
        const at: ShelfRef = { shelf: "project", folder: p.folder };
        return {
          ...{ at, tab: shelfTab(at), title: folderName(p.folder), name: folderName(p.folder) },
          ...{ rows: rowsOf(at, p.templates), untrusted: !p.trusted, problems: p.problems },
        };
      }),
    {
      ...{ at: own, tab: shelfTab(own), title: "Yours, in every project", name: "Yours" },
      ...{ rows: rowsOf(own, shelves.own), untrusted: false },
      problems: shelves.ownProblem === null ? [] : [shelves.ownProblem],
    },
  ];
}

/**
 * Whether a template holds every word of `query`: fuzzily in its name, or as written in what it is for, where fuzzy
 * letters would match almost anything.
 */
function matches({ name, when }: Template, query: string): boolean {
  const said = (when ?? "").toLowerCase();
  return query.split(/\s+/).every((word) => said.includes(word) || fuzzyMatches(word, name));
}

/**
 * The groups under `tab`, with the rows that match `query`. With a query, a group without a match is left out; without
 * one, a group with nothing but something to say stays.
 */
export function shownGroups(groups: readonly Group[], tab: ShelfTab, query: string): Group[] {
  const q = query.trim().toLowerCase();
  return groups
    .filter((g) => tab === "all" || g.tab === tab)
    .map((g) => ({ ...g, rows: q ? g.rows.filter((r) => matches(r.template, q)) : g.rows }))
    .filter((g) => g.rows.length > 0 || (!q && (g.untrusted || g.problems.length > 0 || tab !== "all")));
}

/** When a template was last used, as its row and its card say it. */
export const usedAgo = (used: number | null, now: number): string =>
  used === null ? "never used" : `used ${ageOf(Math.max(0, now - used))} ago`.replace("used now ago", "used just now");

/** What is wrong with a template's file, and where when the DSL says. */
export function problemText({ message, line, col }: NonNullable<Template["problem"]>): string {
  if (line === null) return message;
  return `Line ${line}${col === null ? "" : `, column ${col}`}: ${message}`;
}
