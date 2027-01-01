// A project's own surface tokens, macros and templates, from the `.kdl` files in its `.moonvane/surfaces/`, and the
// templates the user keeps for every project. Claude gets a short index of them in its prompt and reads a template's
// source only when it needs one.

import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Diagnostic,
  extractSurfaceSummary,
  extractTokens,
  type MacroSet,
  NO_MACROS,
  parseAndValidateSurface,
  parseMacros,
  printSurface,
} from "@moonvane/dsl";

export const KIT_DIR = ".moonvane/surfaces";
const TOKENS_FILE = "tokens.kdl";
const MACROS_FILE = "macros.kdl";
/** The two files of a kit that are no templates. */
export const KIT_FILES: readonly string[] = [TOKENS_FILE, MACROS_FILE];
/** What the index may cost each session: past these the prompt says how many more there are. */
const MAX_TOKENS = 40;
const MAX_MACROS = 40;
const MAX_TEXT = 120;

/** The `.kdl` files in `dir`, by name; none when there is no such folder. `as` names the folder in the error. */
function kdlFiles(dir: string, as: string): { names: string[]; error: string | null } {
  try {
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((f) => !f.isDirectory() && f.name.endsWith(".kdl"))
      .map((f) => f.name)
      .sort();
    return { names, error: null };
  } catch (err) {
    const code = err instanceof Error && "code" in err ? err.code : null;
    if (code === "ENOENT" || code === "ENOTDIR") return { names: [], error: null };
    return { names: [], error: `${as}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** The kit's files. The home folder's `.moonvane/surfaces` holds MoonVane's own `.jsonl` records, which are not a kit. */
export const kitFiles = (cwd: string) => kdlFiles(join(cwd, KIT_DIR), KIT_DIR);

export type SurfaceKit = {
  /** What surfaces may use beside the primitives. */
  macros: MacroSet;
  /** What the session's prompt says about the kit and the user's own templates; null without either. */
  prompt: string | null;
  /** The folder's files left out of the prompt, each with why. */
  problems: string[];
  /** The user's own templates left out of the prompt, each with why. */
  ownProblems: string[];
  /** Whether the prompt lists any of the user's own templates, whose source Claude then asks MoonVane for. */
  listsOwn: boolean;
};

const quoted = (text: string): string =>
  JSON.stringify(text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

function firstError(diagnostics: readonly Diagnostic[]): string | null {
  const d = diagnostics.find((x) => x.severity === "error");
  return d ? `${d.line}:${d.col} ${d.message}` : null;
}

/** The tokens of a kit's `tokens.kdl`, each with its value. */
function readTokens(text: string): [name: string, value: string][] {
  // The block has to sit in a surface to be checked as one; on the same line, so an error keeps its line number.
  const { surface, diagnostics } = parseAndValidateSurface(`surface "kit" title="Kit" {${text}\n}`);
  const error = firstError(diagnostics);
  if (error) throw new Error(error);
  if (!surface || surface.children.length === 0 || surface.children.some((n) => n.kind !== "tokens")) {
    throw new Error('It takes `tokens { --name "value" }` and nothing else');
  }
  const odd = surface.children
    .flatMap((n) => n.children)
    .find((entry) => !["string", "number", "ident"].includes(entry.args[0]?.kind ?? ""));
  if (odd) throw new Error(`${odd.span.line}:${odd.span.col} The value of ${odd.kind} needs quotes`);
  return Object.entries(extractTokens(surface));
}

function tokenLines(text: string): string[] {
  const tokens = readTokens(text);
  const more = tokens.length - MAX_TOKENS;
  return [
    `Design tokens. When you mock up this project's UI, copy the ones the mockup uses into the surface's \`tokens\` block:`,
    ...tokens.slice(0, MAX_TOKENS).map(([name, value]) =>
      // Claude copies these, so a long one is never cut.
      value.length > MAX_TEXT
        ? `- \`${name}\`: long, so read it in \`${KIT_DIR}/${TOKENS_FILE}\``
        : `- \`${name}\` ${JSON.stringify(value)}`,
    ),
    ...(more > 0 ? [`- and ${more} more in \`${KIT_DIR}/${TOKENS_FILE}\``] : []),
  ];
}

function readMacros(text: string): MacroSet {
  const { macros, diagnostics } = parseMacros(text);
  const error = firstError(diagnostics);
  if (error) throw new Error(error);
  return macros;
}

function macroLines(macros: MacroSet): string[] {
  const more = macros.size - MAX_MACROS;
  return [
    "Macros: nodes this project defines, which turn into primitives when the surface opens. Where one fits, use it instead of writing the same thing out: as a leaf with every param below as `param=value`, and an `id` if you want to `replace` it later. To change what one shows, bind its params to `$data`.",
    ...[...macros.values()]
      .slice(0, MAX_MACROS)
      .map((m) => `- \`${[m.name, ...m.params.map((p) => `${p}=`)].join(" ")}\``),
    ...(more > 0 ? [`- and ${more} more in \`${KIT_DIR}/${MACROS_FILE}\``] : []),
  ];
}

/**
 * What a template says of itself in the comment lines it begins with: `# template: <name>` and `# when: <when it fits>`.
 * The DSL reads past a comment, so a surface's own props can't clash with them: `when` is one already.
 */
export function saidOf(text: string): { template?: string; when?: string } {
  const said: { template?: string; when?: string } = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (!line.startsWith("#") && !line.startsWith("//")) break;
    const [, key, value] = /^#\s*(template|when):\s*(.*\S)\s*$/.exec(line) ?? [];
    if ((key === "template" || key === "when") && value !== undefined) said[key] ??= value;
  }
  return said;
}

/** A template's line in the prompt, under the name Claude gets its source by. */
function templateLine(as: string, text: string, macros: MacroSet): string {
  const { surface, diagnostics } = parseAndValidateSurface(text, macros);
  const error = firstError(diagnostics);
  if (error) throw new Error(error);
  if (!surface) throw new Error("It has no surface");
  const { template = extractSurfaceSummary(surface).title, when } = saidOf(text);
  return `- \`${as}\`: ${quoted(template)}${when === undefined ? "" : `, for ${quoted(when)}`}`;
}

const TEMPLATES =
  "Templates, each with its name and, where its file says so, what it is for. When one fits what you are about to show, read its file and start from it, with an `id` of your own and this case's content:";
const OWN_TEMPLATES =
  "The user keeps these for every project, each with its name and, where its file says so, what it is for. They are in no folder of yours: when one fits what you are about to show, get its source with `surface_template` and start from it, with an `id` of your own and this case's content:";

/** Reads a shelf's files for the prompt, noting in `failed` each one that is left out, as `as` and its name. */
const reader =
  (dir: string, as: string, failed: string[]) =>
  <T>(file: string, use: (text: string) => T): T | null => {
    try {
      return use(readFileSync(join(dir, file), "utf8"));
    } catch (err) {
      failed.push(`${as}${file}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

/** A shelf's files without the ones the user keeps from Claude, which `untold` has by their paths. */
const toldOf = (dir: string, names: string[], untold: readonly string[]) =>
  names.filter((file) => !untold.includes(join(dir, file)));

/**
 * Which templates a session's prompt lists, as the user set it: none whose path is in `untold`, and at most `most` for
 * both shelves together, where 0 lists none. Past that, the ones in `used` get the room: it has the paths of the
 * templates the user used, the last used first. With `offer`, the prompt says a surface can be saved as a template.
 */
export type Told = { untold: readonly string[]; used: readonly string[]; most: number; offer: boolean };

const OFFER =
  "When you draw the same kind of surface a third time in this session, you may say once that the user can keep it with Save as template.";

/** What the prompt says of the kit of `cwd` beside its templates, and the templates the user has Claude told of. */
function readKit(cwd: string, untold: readonly string[]) {
  const dir = join(cwd, KIT_DIR);
  const { names: files, error } = kitFiles(cwd);
  const problems = error ? [error] : [];
  const read = reader(dir, `${KIT_DIR}/`, problems);
  const tokens = files.includes(TOKENS_FILE) ? read(TOKENS_FILE, tokenLines) : null;
  const macros = (files.includes(MACROS_FILE) && read(MACROS_FILE, readMacros)) || NO_MACROS;
  const sections = [
    ...(tokens ? [tokens.join("\n")] : []),
    ...(macros.size > 0 ? [macroLines(macros).join("\n")] : []),
  ];
  const names = toldOf(
    dir,
    files.filter((f) => !KIT_FILES.includes(f)),
    untold,
  );
  return { dir, macros, sections, problems, read, names };
}

/** Why a link on a shelf is no template there: `templatePath` takes only a file that is itself in the folder. */
const LINK = "It is a link, and MoonVane reads only a file that is itself in the folder";
const isLink = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;

/** The user's own templates in `dir` that they have Claude told of. A link is left out, as `surface_template` refuses it. */
function readOwn(dir: string, untold: readonly string[]) {
  const { names: files, error } = kdlFiles(dir, "Your own templates");
  const told = toldOf(dir, files, untold);
  const links = told.filter((file) => isLink(join(dir, file)));
  const problems = [...(error ? [error] : []), ...links.map((file) => `${file}: ${LINK}`)];
  const names = told.filter((file) => !links.includes(file));
  return { dir, problems, read: reader(dir, "", problems), names };
}

const NO_SHELF: ReturnType<typeof readOwn> = { dir: "", problems: [], read: () => null, names: [] };

/**
 * The files of the two shelves the prompt has room for. Past `most`, the ones used last come first, and then the rest
 * in their order: the project's before the user's own, each by file name.
 */
function roomFor(kit: { dir: string; names: string[] }, own: { dir: string; names: string[] }, told: Told) {
  const all = [kit, own].flatMap((shelf) => shelf.names.map((file) => ({ shelf, file, path: join(shelf.dir, file) })));
  if (all.length <= told.most) return all;
  const rank = (path: string) => {
    const at = told.used.indexOf(path);
    return at < 0 ? told.used.length : at;
  };
  return all.sort((a, b) => rank(a.path) - rank(b.path)).slice(0, told.most);
}

/**
 * Reads what a session's prompt says of the surfaces its user has: the kit of `cwd`, a folder the user trusts, or null
 * for none, and the templates of their own in `own`, which need no trust. `told` says which templates it lists.
 */
export function readSurfaceKit(cwd: string | null, own: string | null, told: Told): SurfaceKit {
  const kit = cwd === null ? { ...NO_SHELF, macros: NO_MACROS, sections: [] } : readKit(cwd, told.untold);
  const mine = own === null ? NO_SHELF : readOwn(own, told.untold);
  const listed = roomFor(kit, mine, told);
  const theirs = listed.filter((t) => t.shelf === kit).map((t) => t.file);
  const yours = listed.filter((t) => t.shelf === mine).map((t) => t.file);
  // One of the user's own that uses a macro fits only where the project defines it, so it is checked with this session's.
  const line = (as: string, file: string) => (text: string) => templateLine(`${as}${file}`, text, kit.macros);
  const kitLines = theirs.flatMap((file) => kit.read(file, line(`${KIT_DIR}/`, file)) ?? []);
  const ownLines = yours.flatMap((file) => mine.read(file, line("", file)) ?? []);
  const more = [kit.names.length - theirs.length, mine.names.length - yours.length] as const;
  const sections = [
    ...kit.sections,
    ...(kitLines.length > 0
      ? [[TEMPLATES, ...kitLines, ...(more[0] > 0 ? [`- and ${more[0]} more in \`${KIT_DIR}/\``] : [])].join("\n")]
      : []),
  ];
  const ownMore = more[1] > 0 ? [`- and ${more[1]} more, which this list has no room for`] : [];
  const prompts = [
    ...(told.offer ? [OFFER] : []),
    ...(sections.length > 0 ? [`### This project's surfaces\n\n${sections.join("\n\n")}`] : []),
    ...(ownLines.length > 0
      ? [`### The user's own templates\n\n${[OWN_TEMPLATES, ...ownLines, ...ownMore].join("\n")}`]
      : []),
  ];
  return {
    macros: kit.macros,
    prompt: prompts.length > 0 ? prompts.join("\n\n") : null,
    problems: kit.problems,
    ownProblems: mine.problems,
    listsOwn: ownLines.length > 0,
  };
}

/**
 * Where the template `file` is on the shelf `dir`. Only a `.kdl` file that is itself in that folder: a session, or the
 * window, names it as it likes. Throws for any other, and for one that is gone.
 */
export function templatePath(dir: string, file: string): string {
  const found = readdirSync(dir, { withFileTypes: true }).find((f) => f.name === file);
  if (!found?.isFile() || !file.endsWith(".kdl")) throw new Error(`There is no template \`${file}\``);
  return join(dir, file);
}

/** The source of one template, by its file's name on the shelf `dir`. */
export const readTemplate = (dir: string, file: string): string => readFileSync(templatePath(dir, file), "utf8");

/** A template as the window lists it. */
export type ShelfTemplate = {
  file: string;
  /** What its file calls it, else its surface's title, else its file's name. */
  name: string;
  /** What its file says it is for; null when it doesn't. */
  when: string | null;
  /** When the file last changed, in ms. */
  changed: number;
  /** Why no surface can start from it, with where in the file when the DSL says; null for one that is fine. */
  problem: { message: string; line: number | null; col: number | null } | null;
};

const broken = (message: string, line: number | null = null, col: number | null = null) => ({ message, line, col });

/** What is wrong with a template's source, by what the DSL made of it; null for one a surface can start from. */
function problemOf({ surface, diagnostics }: ReturnType<typeof parseAndValidateSurface>): ShelfTemplate["problem"] {
  const error = diagnostics.find((d) => d.severity === "error");
  if (error) return broken(error.message, error.line, error.col);
  return surface ? null : broken("It has no surface");
}

/**
 * Why no surface could start from `text` as a template of the project in `cwd`, a folder the user trusts, whose macros
 * it may use, or with null as one of the user's own; null for source that is fine.
 */
export function templateProblem(cwd: string | null, text: string): ShelfTemplate["problem"] {
  return problemOf(parseAndValidateSurface(text, macrosFor(cwd)));
}

/**
 * The source `text` of a template of the project in `cwd`, a folder the user trusts, for a session that hasn't its kit:
 * with the macros it uses turned into primitives, under the comment lines it begins with. As it is when it uses none,
 * and when it has a mistake, which whoever opens it is then told. Tokens need nothing: a surface has those in its own
 * `tokens` block, and a kit's are only for Claude to copy.
 */
export function withoutMacros(cwd: string, text: string): string {
  if (problemOf(parseAndValidateSurface(text)) === null) return text;
  const read = parseAndValidateSurface(text, macrosFor(cwd));
  if (!read.surface || problemOf(read) !== null) return text;
  const lines = text.split("\n");
  const begins = lines.findIndex((line) => !/^\s*(#|\/\/|$)/.test(line));
  return [...lines.slice(0, begins), printSurface(read.surface, {})].join("\n");
}

/** The macros of the kit in `cwd`, a folder the user trusts; none without a kit, and with null. */
function macrosFor(cwd: string | null): MacroSet {
  const text = cwd === null ? null : macrosText(cwd);
  return text === null ? NO_MACROS : readMacros(text);
}

/**
 * The text of `macros.kdl` in the kit of `cwd`, a folder the user trusts. Null without one, and for one with a mistake:
 * the kit has no macros then, and its list says what is wrong there.
 */
export function macrosText(cwd: string): string | null {
  if (!kitFiles(cwd).names.includes(MACROS_FILE)) return null;
  return reader(
    join(cwd, KIT_DIR),
    "",
    [],
  )(MACROS_FILE, (text) => {
    readMacros(text);
    return text;
  });
}

/** What the window lists of one file on a shelf; null for one that went away since the folder was read. */
function shelfTemplate(dir: string, file: string, macros: MacroSet): ShelfTemplate | null {
  const stat = lstatSync(join(dir, file), { throwIfNoEntry: false });
  if (stat === undefined) return null;
  const changed = stat.mtimeMs;
  // The window can't read or change it, so it says why and reads nothing through the link.
  if (stat.isSymbolicLink()) return { file, name: file, when: null, changed, problem: broken(LINK) };
  try {
    const text = readFileSync(join(dir, file), "utf8");
    const read = parseAndValidateSurface(text, macros);
    const { template = read.surface ? extractSurfaceSummary(read.surface).title : file, when = null } = saidOf(text);
    return { file, name: template, when, changed, problem: problemOf(read) };
  } catch (err) {
    return { file, name: file, when: null, changed, problem: broken(err instanceof Error ? err.message : String(err)) };
  }
}

/** A project's kit as the window lists it: every template, also one with an error, and its macros and tokens. */
export type ListedKit = {
  templates: ShelfTemplate[];
  macros: { name: string; params: string[] }[];
  /** The text of `macros.kdl` while it has no error, for a window that draws what uses the macros. */
  macrosSource?: string;
  tokens: { name: string; value: string }[];
  /** What is wrong with the folder, `tokens.kdl` or `macros.kdl`. */
  problems: string[];
};

/** Reads the kit of `cwd`, a folder the user trusts, for the window's list. */
export function listKit(cwd: string): ListedKit {
  const dir = join(cwd, KIT_DIR);
  const { names: files, error } = kitFiles(cwd);
  const problems = error ? [error] : [];
  const read = reader(dir, `${KIT_DIR}/`, problems);
  const tokens = (files.includes(TOKENS_FILE) && read(TOKENS_FILE, readTokens)) || [];
  const kept = files.includes(MACROS_FILE) ? read(MACROS_FILE, (text) => ({ text, macros: readMacros(text) })) : null;
  const macros = kept?.macros ?? NO_MACROS;
  return {
    templates: files
      .filter((f) => f !== TOKENS_FILE && f !== MACROS_FILE)
      .flatMap((file) => shelfTemplate(dir, file, macros) ?? []),
    macros: [...macros.values()].map(({ name, params }) => ({ name, params })),
    ...(kept && { macrosSource: kept.text }),
    tokens: tokens.map(([name, value]) => ({ name, value })),
    problems,
  };
}

/** Reads the user's own templates in `dir` for the window's list, and why the folder can't be read when it can't. */
export function listOwn(dir: string): { templates: ShelfTemplate[]; problem: string | null } {
  const { names, error } = kdlFiles(dir, "Your own templates");
  return { templates: names.flatMap((file) => shelfTemplate(dir, file, NO_MACROS) ?? []), problem: error };
}

/** A surface's title as a file name: lowercase letters, digits and dashes. */
const fileStem = (title: string): string =>
  title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "") || "surface";

/** A name, or what a template is for, as the one line its file's comment has room for. */
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function nameOf(name: string): string {
  if (oneLine(name) === "") throw new Error("A template needs a name");
  return oneLine(name);
}

/**
 * `text` beginning with what the template says of itself, in place of what it said before: its name, then what it is
 * for, each only when given. The other comments it begins with stay.
 */
export function withSaid(text: string, said: { template?: string | undefined; when?: string | undefined }): string {
  const lines = text.split("\n");
  const starts = lines.findIndex((line) => !/^\s*($|#|\/\/)/.test(line));
  const head = lines
    .slice(0, starts < 0 ? lines.length : starts)
    .filter((line) => !/^\s*#\s*(template|when):/.test(line));
  return [
    ...(said.template === undefined ? [] : [`# template: ${said.template}`]),
    ...(said.when === undefined ? [] : [`# when: ${said.when}`]),
    ...head,
    ...lines.slice(starts < 0 ? lines.length : starts),
  ].join("\n");
}

/** Writes a new file on the shelf `dir` and returns its name. It never writes over one: a taken name gets a number. */
function writeNew(dir: string, stem: string, text: string): string {
  mkdirSync(dir, { recursive: true });
  for (let n = 1; ; n += 1) {
    const file = `${stem}${n > 1 ? `-${n}` : ""}.kdl`;
    // A template of your own may move to a project's shelf later, where these two are the kit's own.
    if (file === TOKENS_FILE || file === MACROS_FILE) continue;
    try {
      writeFileSync(join(dir, file), text, { flag: "wx" });
      return file;
    } catch (err) {
      if (!(err instanceof Error && "code" in err && err.code === "EEXIST")) throw err;
    }
  }
}

/** Puts `text` in place of what the template's file holds, in one rename, so a crash leaves the old file whole. */
function rewrite(path: string, text: string): void {
  writeFileSync(`${path}.moonvane.tmp`, text);
  renameSync(`${path}.moonvane.tmp`, path);
}

/**
 * Saves a surface's source as a new template on the shelf `dir`, and returns its file's name. With `as`, the file
 * begins with that name and what it is for, and is named after the name; without, it is named after the surface's
 * title. It never writes over a file. The source may use the macros of the kit in `macrosOf`, a folder the user trusts.
 */
export function saveTemplate(
  dir: string,
  dsl: string,
  as: { name: string; when: string | null } | null,
  macrosOf: string | null = null,
): string {
  const { surface, diagnostics } = parseAndValidateSurface(dsl, macrosFor(macrosOf));
  const error = firstError(diagnostics);
  if (!surface || error) throw new Error(`The surface has an error: ${error ?? "it is empty"}`);
  if (as === null) return writeNew(dir, fileStem(extractSurfaceSummary(surface).title), dsl);
  const said = { template: nameOf(as.name), when: oneLine(as.when ?? "") || undefined };
  return writeNew(dir, fileStem(as.name), withSaid(dsl, said));
}

/**
 * Gives the template `file` on the shelf `dir` another name: in the line it begins with, and as its file's name.
 * Returns the file's name now. The new file is written before the old one goes.
 */
export function renameTemplate(dir: string, file: string, name: string): string {
  const path = templatePath(dir, file);
  const text = readFileSync(path, "utf8");
  const renamed = withSaid(text, { template: nameOf(name), when: saidOf(text).when });
  const stem = fileStem(name);
  // Its own file's name is no taken one: `late-orders-2.kdl` stays for a name that would give `late-orders.kdl`.
  if (new RegExp(`^${stem}(-\\d+)?\\.kdl$`).test(file)) {
    rewrite(path, renamed);
    return file;
  }
  const now = writeNew(dir, stem, renamed);
  rmSync(path);
  return now;
}

/** Says what the template `file` on the shelf `dir` is for, in the lines it begins with, or with null no longer. */
export function describeTemplate(dir: string, file: string, when: string | null): void {
  const path = templatePath(dir, file);
  const text = readFileSync(path, "utf8");
  rewrite(path, withSaid(text, { template: saidOf(text).template, when: oneLine(when ?? "") || undefined }));
}

/**
 * Puts `text` in place of what the template `file` on the shelf `dir` holds, once `keep` has taken what it held: the
 * way back from the one change that writes over a template's source. Leaves a file that no longer holds `was`, which
 * someone changed since the caller read it, also while `keep` was at it, and returns what it holds now; null once the
 * template holds `text`.
 */
export async function writeTemplate(
  dir: string,
  file: string,
  change: { was: string; text: string },
  keep: (held: string) => Promise<void>,
): Promise<string | null> {
  const { was } = change;
  const before = readTemplate(dir, file);
  if (before !== was) return before;
  // A text field gives every line the same ending, so the file's own is put back.
  const text = was.includes("\r\n") ? change.text.replace(/\r?\n/g, "\r\n") : change.text;
  if (text === was) return null;
  await keep(was);
  const now = readTemplate(dir, file);
  if (now !== was) return now;
  rewrite(templatePath(dir, file), text);
  return null;
}

/** Copies the template `file` on the shelf `dir` to a new one there called `name`, and returns that one's file name. */
export function duplicateTemplate(dir: string, file: string, name: string): string {
  const text = readTemplate(dir, file);
  return writeNew(dir, fileStem(name), withSaid(text, { template: nameOf(name), when: saidOf(text).when }));
}

/**
 * Moves the template `file` from the shelf `from` to the shelf `to`, and returns its file's name there. The new file is
 * written first, under a free name, and then the old one goes.
 */
export function moveTemplate(from: string, file: string, to: string): string {
  const path = templatePath(from, file);
  const now = writeNew(to, file.slice(0, -".kdl".length), readFileSync(path, "utf8"));
  rmSync(path);
  return now;
}
