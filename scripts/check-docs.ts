// Fails when the docs point at something that isn't there: a relative link to a missing file, a `#heading` no page
// has, or an `npm run` script no package.json defines; or when a folder's README.md leaves out a page beside it, so
// an index can't fall behind; or on an em-dash or a filler word that docs/style.md rules out (decision 0015). Prints
// one line per problem.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";

/** GitHub's id for a heading: its text lowercased, punctuation dropped, spaces as hyphens. */
function slug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, "")
    .replace(/ /g, "-");
}

/** The Markdown with each fenced block blanked, keeping its lines so line numbers still match. */
function withoutFences(markdown: string): string {
  return markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, (block) => block.replace(/[^\n]/g, ""));
}

function withoutCode(markdown: string): string {
  return withoutFences(markdown).replace(/`[^`\n]*`/g, "");
}

function headingIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  for (const [, text = ""] of withoutFences(markdown).matchAll(/^#{1,6} +(.+?) *#*$/gm)) {
    const id = slug(text);
    const count = seen.get(id) ?? 0;
    ids.add(count === 0 ? id : `${id}-${count}`);
    seen.set(id, count + 1);
  }
  return ids;
}

function scriptNames(root: string, packageFiles: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const file of packageFiles) {
    const parsed: unknown = JSON.parse(readFileSync(join(root, file), "utf8"));
    const scripts = typeof parsed === "object" && parsed !== null && "scripts" in parsed ? parsed.scripts : {};
    for (const name of Object.keys(scripts ?? {})) names.add(name);
  }
  return names;
}

function linkProblems(root: string, file: string, markdown: string, idsOf: (file: string) => Set<string>): string[] {
  const problems: string[] = [];
  for (const [, target = ""] of withoutCode(markdown).matchAll(/\]\(<?([^)\s>]+)>?(?: "[^"]*")?\)/g)) {
    if (/^[a-z][a-z+.-]*:/i.test(target)) continue;
    const [path = "", anchor] = target.split("#", 2);
    const linked = path === "" ? file : normalize(join(dirname(file), decodeURI(path)));
    if (!existsSync(join(root, linked))) {
      problems.push(`${file}: links to ${target}, which doesn't exist`);
    } else if (
      anchor &&
      linked.endsWith(".md") &&
      statSync(join(root, linked)).isFile() &&
      !idsOf(linked).has(anchor)
    ) {
      problems.push(`${file}: links to ${target}, but ${linked} has no such heading`);
    }
  }
  return problems;
}

function scriptProblems(file: string, markdown: string, scripts: Set<string>): string[] {
  // An image's alt text may describe a command run in another project, as vc's skill pictures do.
  const named = markdown.replace(/!\[[^\]]*\]/g, "").matchAll(/\bnpm run ([\w:.-]*\w)/g);
  return [...named]
    .map(([, name = ""]) => name)
    .filter((name) => !scripts.has(name))
    .map((name) => `${file}: names \`npm run ${name}\`, which no package.json defines`);
}

/** docs/style.md's filler, as whole words; "just" stays out, since "just arrived" is fine. */
const FILLER = /\b(simply|easily|basically|note that|it is worth noting|please)\b/i;

function proseProblems(file: string, markdown: string): string[] {
  return withoutCode(markdown)
    .split("\n")
    .flatMap((line, i) => {
      // Link targets aren't prose.
      const text = line.replace(/\]\([^)]*\)/g, "]");
      const filler = FILLER.exec(text)?.[1];
      return [
        ...(text.includes("\u2014") ? [`${file}:${i + 1}: an em-dash; use a full stop, comma or colon`] : []),
        ...(filler ? [`${file}:${i + 1}: "${filler}" is filler (docs/style.md)`] : []),
      ];
    });
}

/** Under `docs/`, a folder's README.md is its index, so it links every page beside it. */
function indexProblems(root: string, files: readonly string[]): string[] {
  const indexes = new Set(files.filter((file) => file.startsWith("docs/") && basename(file) === "README.md"));
  return files
    .filter((file) => basename(file) !== "README.md")
    .flatMap((file) => {
      const index = join(dirname(file), "README.md");
      if (!indexes.has(index)) return [];
      const page = basename(file);
      const links = withoutCode(readFileSync(join(root, index), "utf8"));
      return links.includes(`](${page})`) || links.includes(`](${page}#`) ? [] : [`${index}: doesn't link ${page}`];
    });
}

/** Problems in `files` (Markdown, relative to `root`), checked against the scripts in `packageFiles`. */
export function docProblems(root: string, files: readonly string[], packageFiles: readonly string[]): string[] {
  const scripts = scriptNames(root, packageFiles);
  const ids = new Map<string, Set<string>>();
  const idsOf = (file: string): Set<string> => {
    const found = ids.get(file) ?? headingIds(readFileSync(join(root, file), "utf8"));
    ids.set(file, found);
    return found;
  };
  const pageProblems = files.flatMap((file) => {
    const markdown = readFileSync(join(root, file), "utf8");
    return [
      ...linkProblems(root, file, markdown, idsOf),
      ...scriptProblems(file, markdown, scripts),
      // vc's docs follow vc's own style until its code moves into MoonVane's core, as in .markdownlint-cli2.jsonc.
      ...(file.startsWith("packages/vc/") ? [] : proseProblems(file, markdown)),
    ];
  });
  return [...pageProblems, ...indexProblems(root, files)];
}

if (import.meta.main) {
  const tracked = (pattern: string) =>
    execFileSync("git", ["ls-files", pattern], { encoding: "utf8" }).split("\n").filter(Boolean);
  // Test fixtures are other projects' docs, Markdown under a package's src is prompts that ship, and vc's plans were
  // written for projects vc was tried on (plan D7 sorts them).
  const files = tracked("*.md").filter((file) => !/(^|\/)(tests\/fixtures|src|docs\/plans)\//.test(file));
  const problems = docProblems(
    process.cwd(),
    files,
    tracked("*package.json").filter((f) => !f.includes("fixtures")),
  );
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exit(1);
  process.stdout.write(`Docs check: ${files.length} pages, no broken links or scripts.\n`);
}
