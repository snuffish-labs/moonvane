// A project's own surface tokens and templates, from the `.kdl` files in its `.moonvane/surfaces/`. Claude gets a short
// index of them in its prompt and reads a template's file only when it needs one.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Diagnostic, extractSurfaceSummary, extractTokens, parseAndValidateSurface } from "@moonvane/dsl";

export const KIT_DIR = ".moonvane/surfaces";
const TOKENS_FILE = "tokens.kdl";
/** What the index may cost each session: past these the prompt says how many more there are. */
const MAX_TEMPLATES = 20;
const MAX_TOKENS = 40;
const MAX_TEXT = 120;

/** The kit's files. The home folder's `.moonvane/surfaces` holds MoonVane's own `.jsonl` records, which are not a kit. */
export function kitFiles(cwd: string): { names: string[]; error: string | null } {
  try {
    const names = readdirSync(join(cwd, KIT_DIR), { withFileTypes: true })
      .filter((f) => !f.isDirectory() && f.name.endsWith(".kdl"))
      .map((f) => f.name)
      .sort();
    return { names, error: null };
  } catch (err) {
    const code = err instanceof Error && "code" in err ? err.code : null;
    if (code === "ENOENT" || code === "ENOTDIR") return { names: [], error: null };
    return { names: [], error: `${KIT_DIR}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export type SurfaceKit = {
  /** What the session's prompt says about the kit; null without one. */
  prompt: string | null;
  /** Files left out of the prompt, each with why. */
  problems: string[];
};

const quoted = (text: string): string =>
  JSON.stringify(text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

function firstError(diagnostics: readonly Diagnostic[]): string | null {
  const d = diagnostics.find((x) => x.severity === "error");
  return d ? `${d.line}:${d.col} ${d.message}` : null;
}

function tokenLines(text: string): string[] {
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
  const tokens = Object.entries(extractTokens(surface));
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

function templateLine(file: string, text: string): string {
  const { surface, diagnostics } = parseAndValidateSurface(text);
  const error = firstError(diagnostics);
  if (error) throw new Error(error);
  if (!surface) throw new Error("It has no surface");
  return `- \`${KIT_DIR}/${file}\`: ${quoted(extractSurfaceSummary(surface).title)}`;
}

/** Reads the kit of a folder the user trusts: its text goes into Claude's prompt. */
export function readSurfaceKit(cwd: string): SurfaceKit {
  const { names: files, error } = kitFiles(cwd);
  const problems = error ? [error] : [];
  const read = <T>(file: string, use: (text: string) => T): T | null => {
    try {
      return use(readFileSync(join(cwd, KIT_DIR, file), "utf8"));
    } catch (err) {
      problems.push(`${KIT_DIR}/${file}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const tokens = files.includes(TOKENS_FILE) ? read(TOKENS_FILE, tokenLines) : null;
  const names = files.filter((f) => f !== TOKENS_FILE);
  const templates = names
    .slice(0, MAX_TEMPLATES)
    .flatMap((file) => read(file, (text) => templateLine(file, text)) ?? []);
  const more = names.length - MAX_TEMPLATES;
  const sections = [
    ...(tokens ? [tokens.join("\n")] : []),
    ...(templates.length > 0
      ? [
          [
            "Templates. When one fits what you are about to show, read its file and start from it, with an `id` of your own and this case's content:",
            ...templates,
            ...(more > 0 ? [`- and ${more} more in \`${KIT_DIR}/\``] : []),
          ].join("\n"),
        ]
      : []),
  ];
  return {
    prompt: sections.length > 0 ? `### This project's surfaces\n\n${sections.join("\n\n")}` : null,
    problems,
  };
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
    if (file === TOKENS_FILE) continue;
    try {
      writeFileSync(join(cwd, KIT_DIR, file), dsl, { flag: "wx" });
      return `${KIT_DIR}/${file}`;
    } catch (err) {
      if (!(err instanceof Error && "code" in err && err.code === "EEXIST")) throw err;
    }
  }
}
