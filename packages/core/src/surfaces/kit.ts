// A project's own surface tokens, macros and templates, from the `.kdl` files in its `.moonvane/surfaces/`, and the
// templates the user keeps for every project. Claude gets a short index of them in its prompt and reads a template's
// source only when it needs one.

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Diagnostic,
  extractSurfaceSummary,
  extractTokens,
  type MacroSet,
  NO_MACROS,
  parseAndValidateSurface,
  parseMacros,
} from "@moonvane/dsl";

export const KIT_DIR = ".moonvane/surfaces";
const TOKENS_FILE = "tokens.kdl";
const MACROS_FILE = "macros.kdl";
/** What the index may cost each session: past these the prompt says how many more there are. */
const MAX_TEMPLATES = 20;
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
function saidOf(text: string): { template?: string; when?: string } {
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
const told = (dir: string, names: string[], untold: readonly string[]) =>
  names.filter((file) => !untold.includes(join(dir, file)));

/** What the prompt says of the kit of `cwd`, and how many of its templates the user has Claude told of. */
function readKit(cwd: string, untold: readonly string[]) {
  const { names: files, error } = kitFiles(cwd);
  const problems = error ? [error] : [];
  const read = reader(join(cwd, KIT_DIR), `${KIT_DIR}/`, problems);
  const tokens = files.includes(TOKENS_FILE) ? read(TOKENS_FILE, tokenLines) : null;
  const macros = (files.includes(MACROS_FILE) && read(MACROS_FILE, readMacros)) || NO_MACROS;
  const names = told(
    join(cwd, KIT_DIR),
    files.filter((f) => f !== TOKENS_FILE && f !== MACROS_FILE),
    untold,
  );
  const templates = names
    .slice(0, MAX_TEMPLATES)
    .flatMap((file) => read(file, (text) => templateLine(`${KIT_DIR}/${file}`, text, macros)) ?? []);
  const more = names.length - MAX_TEMPLATES;
  const sections = [
    ...(tokens ? [tokens.join("\n")] : []),
    ...(macros.size > 0 ? [macroLines(macros).join("\n")] : []),
    ...(templates.length > 0
      ? [[TEMPLATES, ...templates, ...(more > 0 ? [`- and ${more} more in \`${KIT_DIR}/\``] : [])].join("\n")]
      : []),
  ];
  const prompt = sections.length > 0 ? `### This project's surfaces\n\n${sections.join("\n\n")}` : null;
  return { macros, prompt, problems, templates: names.length };
}

const NO_KIT: ReturnType<typeof readKit> = { macros: NO_MACROS, prompt: null, problems: [], templates: 0 };

/** What the prompt says of the user's own templates in `dir`: as many as there is `room` for. */
function readOwn(dir: string, untold: readonly string[], room: number, macros: MacroSet) {
  const { names: files, error } = kdlFiles(dir, "Your own templates");
  const problems = error ? [error] : [];
  const read = reader(dir, "", problems);
  const names = told(dir, files, untold);
  // One that uses a macro fits only where the project defines it, so it is checked with this session's.
  const templates = names
    .slice(0, room)
    .flatMap((file) => read(file, (text) => templateLine(file, text, macros)) ?? []);
  const more = names.length - room;
  const lines = [...templates, ...(more > 0 ? [`- and ${more} more, which this list has no room for`] : [])];
  const prompt =
    templates.length > 0 ? `### The user's own templates\n\n${[OWN_TEMPLATES, ...lines].join("\n")}` : null;
  return { prompt, problems };
}

/**
 * Reads what a session's prompt says of the surfaces its user has: the kit of `cwd`, a folder the user trusts, or null
 * for none, and the templates of their own in `own`, which need no trust. `untold` are the paths of the templates the
 * user keeps from Claude. The project's templates come first, and the limit holds for both together.
 */
export function readSurfaceKit(cwd: string | null, own: string | null, untold: readonly string[]): SurfaceKit {
  const kit = cwd === null ? NO_KIT : readKit(cwd, untold);
  const room = Math.max(0, MAX_TEMPLATES - kit.templates);
  const mine = own === null ? { prompt: null, problems: [] } : readOwn(own, untold, room, kit.macros);
  const prompts = [kit.prompt, mine.prompt].filter((prompt) => prompt !== null);
  return {
    macros: kit.macros,
    prompt: prompts.length > 0 ? prompts.join("\n\n") : null,
    problems: kit.problems,
    ownProblems: mine.problems,
    listsOwn: mine.prompt !== null,
  };
}

/**
 * The source of one template, by its file's name on the shelf `dir`. Only a `.kdl` file that is itself in that folder:
 * a session, or the window, asks for it by a name of its own choosing.
 */
export function readTemplate(dir: string, file: string): string {
  const found = readdirSync(dir, { withFileTypes: true }).find((f) => f.name === file);
  if (!found?.isFile() || !file.endsWith(".kdl")) throw new Error(`There is no template \`${file}\``);
  return readFileSync(join(dir, file), "utf8");
}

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

/** What the window lists of one file on a shelf; null for one that went away since the folder was read. */
function shelfTemplate(dir: string, file: string, macros: MacroSet): ShelfTemplate | null {
  const changed = statSync(join(dir, file), { throwIfNoEntry: false })?.mtimeMs;
  if (changed === undefined) return null;
  const broken = (message: string, line: number | null = null, col: number | null = null) => ({ message, line, col });
  try {
    const text = readFileSync(join(dir, file), "utf8");
    const { surface, diagnostics } = parseAndValidateSurface(text, macros);
    const error = diagnostics.find((d) => d.severity === "error");
    const { template = surface ? extractSurfaceSummary(surface).title : file, when = null } = saidOf(text);
    const problem = error ? broken(error.message, error.line, error.col) : surface ? null : broken("It has no surface");
    return { file, name: template, when, changed, problem };
  } catch (err) {
    return { file, name: file, when: null, changed, problem: broken(err instanceof Error ? err.message : String(err)) };
  }
}

/** A project's kit as the window lists it: every template, also one with an error, and its macros and tokens. */
export type ListedKit = {
  templates: ShelfTemplate[];
  macros: { name: string; params: string[] }[];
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
  const macros = (files.includes(MACROS_FILE) && read(MACROS_FILE, readMacros)) || NO_MACROS;
  return {
    templates: files
      .filter((f) => f !== TOKENS_FILE && f !== MACROS_FILE)
      .flatMap((file) => shelfTemplate(dir, file, macros) ?? []),
    macros: [...macros.values()].map(({ name, params }) => ({ name, params })),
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

/**
 * Saves a surface's source as a template in the kit of `cwd`, named after its title, and returns its path there. It
 * never writes over a file: a taken name gets the next free number.
 */
export function saveTemplate(cwd: string, dsl: string): string {
  const { surface, diagnostics } = parseAndValidateSurface(dsl);
  const error = firstError(diagnostics);
  if (!surface || error) throw new Error(`The surface has an error: ${error ?? "it is empty"}`);
  const stem = fileStem(extractSurfaceSummary(surface).title);
  mkdirSync(join(cwd, KIT_DIR), { recursive: true });
  for (let n = 1; ; n += 1) {
    const file = `${stem}${n > 1 ? `-${n}` : ""}.kdl`;
    if (file === TOKENS_FILE || file === MACROS_FILE) continue;
    try {
      writeFileSync(join(cwd, KIT_DIR, file), dsl, { flag: "wx" });
      return `${KIT_DIR}/${file}`;
    } catch (err) {
      if (!(err instanceof Error && "code" in err && err.code === "EEXIST")) throw err;
    }
  }
}
