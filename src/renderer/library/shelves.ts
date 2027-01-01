// What the Library lists (plan LB5): the shelves main read, as groups of templates under tabs. No React.

import {
  type MacroSet,
  NO_MACROS,
  parseAndValidateSurface,
  parseMacros,
  printedData,
  printSurface,
} from "@moonvane/dsl";
import type { ShelfRef, Shelves, Template, TemplateRef } from "../../shared/templates.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { fuzzyMatches } from "../fuzzy.js";
import { folderName } from "../window/sessions.js";
import { type KitTab, type ShelfTab, shelfTab, templateKey } from "./place.js";

/** A template on its shelf, with the macros of its kit, which its surface may use; none for one of your own. */
export type Row = { at: TemplateRef; key: string; template: Template; macros: MacroSet };

/** Where a template's file is, as its shelf has it. */
export const fileOf = (at: TemplateRef): string =>
  at.shelf === "own" ? `Yours · ${at.file}` : `.moonvane/surfaces/${at.file}`;

/** A kit's macros from the text main read of them; none while it has none, or its file has a mistake. */
export const macrosOf = (source: string | null | undefined): MacroSet =>
  source === undefined || source === null ? NO_MACROS : parseMacros(source).macros;

/** A mistake in a template's source, and where. */
export type Mistake = { line: number; col: number; message: string };

/** What keeps a surface from starting from `source`, which may use `macros`, as main finds it when it lists a draft. */
export function mistakesIn(source: string, macros: MacroSet): Mistake[] {
  const { surface, diagnostics } = parseAndValidateSurface(source, macros);
  const found = diagnostics
    .filter((d) => d.severity === "error")
    .map(({ line, col, message }) => ({ line, col, message }));
  if (found.length === 0 && !surface) return [{ line: 1, col: 1, message: "It has no surface" }];
  return [...dataMistake(source), ...found];
}

/** A `# $data:` line that can't be read is a comment to the surface, and the template would have no example. */
function dataMistake(source: string): Mistake[] {
  try {
    printedData(source);
    return [];
  } catch (err) {
    const line = source.split("\n").findIndex((l) => /^\s*#\s*\$data:/.test(l)) + 1;
    return [{ line, col: 1, message: `The example data can't be read: ${errorText(err)}` }];
  }
}

type Said = { severity: string; message: string };
const firstError = (diagnostics: readonly Said[]) => diagnostics.find((d) => d.severity === "error");

/**
 * A surface's source with its kit's macros turned into primitives, as a session's host does before the window draws
 * one, and without the data its file shows. As it is when that can't be done, so that the drawing says what is wrong
 * with it.
 */
export function withMacros(source: string, macros: MacroSet): string {
  if (macros.size === 0) return source;
  const { surface, diagnostics } = parseAndValidateSurface(source, macros);
  return surface && !firstError(diagnostics) ? printSurface(surface, {}) : source;
}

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

const rowsOf = (at: ShelfRef, templates: readonly Template[], macros: MacroSet): Row[] =>
  templates.map((template) => {
    const ref = { ...at, file: template.file };
    return { at: ref, key: templateKey(ref), template, macros };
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
          ...{ untrusted: !p.trusted, problems: p.problems },
          rows: rowsOf(at, p.templates, macrosOf(p.macrosSource)),
        };
      }),
    {
      ...{ at: own, tab: shelfTab(own), title: "Yours, in every project", name: "Yours" },
      ...{ rows: rowsOf(own, shelves.own, NO_MACROS), untrusted: false },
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

/** A macro or a token of a kit: its name, and its params or its value as its row says them. */
export type KitRow = {
  key: string;
  name: string;
  says: string;
  macro: { params: string[]; drawn: MacroDrawn } | null;
};

/** The macros or the tokens of one project's kit. */
export type KitGroup = { folder: string; title: string; rows: KitRow[]; problems: string[] };

/** What a macro draws, as a surface's source, or why it can't be drawn alone. */
export type MacroDrawn = { source: string } | { why: string };

/**
 * What a macro draws: the source of a surface that holds it alone, turned into primitives, each param with its own
 * name as its value, which says where the value goes. That makes no surface for a macro that needs more of a value
 * than a name: a number, a list, or something to read inside (`$param.order.total`).
 */
function drawnBy(name: string, params: readonly string[], macros: MacroSet): MacroDrawn {
  const call = [name, ...params.map((p) => `${p}=${JSON.stringify(p)}`)].join(" ");
  const { surface, diagnostics } = parseAndValidateSurface(
    `surface "macro" title=${JSON.stringify(name)} {\n  ${call}\n}`,
    macros,
  );
  const error = firstError(diagnostics);
  if (surface && !error) return { source: printSurface(surface, {}) };
  return { why: error?.message ?? "It makes no surface." };
}

/** A project's macros or tokens with each project that has any, or whose file for them can't be read. */
export function kitGroups(shelves: Shelves, kind: KitTab): KitGroup[] {
  return shelves.projects.flatMap((p) => {
    const key = (name: string) => `${kind}/${p.folder}/${name}`;
    const macros = macrosOf(p.macrosSource);
    const rows: KitRow[] =
      kind === "macros"
        ? p.macros.map(({ name, params }) => ({
            key: key(name),
            name,
            says: params.join(", "),
            macro: { params, drawn: drawnBy(name, params, macros) },
          }))
        : p.tokens.map(({ name, value }) => ({ key: key(name), name, says: value, macro: null }));
    // What is wrong with the other file is said under the other tab.
    const problems = p.problems.filter((text) => text.includes(`${kind}.kdl`));
    return rows.length > 0 || problems.length > 0
      ? [{ folder: p.folder, title: folderName(p.folder), rows, problems }]
      : [];
  });
}

/** The groups with the rows that hold every word of `query`, in their name, params or value. */
export function kitShown(groups: readonly KitGroup[], query: string): KitGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...groups];
  const holds = ({ name, says }: KitRow) => words.every((word) => `${name} ${says}`.toLowerCase().includes(word));
  return groups.map((g) => ({ ...g, rows: g.rows.filter(holds) })).filter((g) => g.rows.length > 0);
}
