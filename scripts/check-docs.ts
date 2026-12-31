// Fails when the docs point at something that isn't there: a relative link to a missing file, a `#heading` no page
// has, or an `npm run` script no package.json defines; or when a folder's README.md leaves out a page beside it, so
// an index can't fall behind; or on an em-dash or a filler word that docs/style.md rules out (decision 0015); or on
// what makes parallel PRs collide: two decision records with one number, a record the index lists twice, or list
// items with no blank line between them in the pages most PRs edit (decision 0043); or on a PNG that can't be read.
// Prints one line per problem.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import { crc32 } from "node:zlib";

/** GitHub's id for a heading: its text lowercased, punctuation dropped, spaces as hyphens. */
export function slug(heading: string): string {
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
  // An image's alt text may describe a command run in another project.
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

/** Two PRs can each take the same number, and a union merge of the index can leave a row in twice. */
function decisionProblems(root: string, files: readonly string[]): string[] {
  const byNumber = new Map<string, string[]>();
  for (const file of files) {
    const number = /^docs\/decisions\/(\d{4})-/.exec(file)?.[1];
    if (number) byNumber.set(number, [...(byNumber.get(number) ?? []), basename(file)]);
  }
  const shared = [...byNumber]
    .filter(([, pages]) => pages.length > 1)
    .map(
      ([number, pages]) =>
        `docs/decisions: ${pages.join(" and ")} share ${number}; give the newer one its pull request's number`,
    );
  if (!files.includes("docs/decisions/README.md")) return shared;
  const counts = new Map<string, number>();
  const rows = withoutCode(readFileSync(join(root, "docs/decisions/README.md"), "utf8")).match(/^\|.*$/gm) ?? [];
  for (const row of rows) {
    const page = /\]\((\d{4}-[^)#\s]+\.md)\)/.exec(row)?.[1];
    if (page) counts.set(page, (counts.get(page) ?? 0) + 1);
  }
  const twice = [...counts]
    .filter(([, count]) => count > 1)
    .map(([page]) => `docs/decisions/README.md: lists ${page} more than once`);
  return [...shared, ...twice];
}

/** The pages most PRs edit: plan ticks, the design base's views and architecture's pieces. */
const SHARED_LISTS = new Set(["docs/design/plan.md", "docs/design/README.md", "docs/architecture.md"]);

/** Git can't merge edits to touching lines, so edits to neighbouring items conflict unless a blank line parts them. */
function listProblems(file: string, markdown: string): string[] {
  const lines = withoutFences(markdown).split("\n");
  return lines.flatMap((line, i) =>
    i > 0 && /^\s*[-*+] /.test(line) && (lines[i - 1] ?? "").trim() !== ""
      ? [`${file}:${i + 1}: put a blank line before this item, so an edit beside it merges cleanly`]
      : [],
  );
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
      ...proseProblems(file, markdown),
      ...(SHARED_LISTS.has(file) ? listProblems(file, markdown) : []),
    ];
  });
  return [...pageProblems, ...indexProblems(root, files), ...decisionProblems(root, files)];
}

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** What is wrong with a PNG's bytes, by the checksum each of its chunks carries, or null for a sound one. */
function pngFault(bytes: Buffer): string | null {
  if (!bytes.subarray(0, 8).equals(PNG_START)) return "doesn't start as a PNG does";
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + bytes.readUInt32BE(at);
    if (end > bytes.length) break;
    const type = bytes.toString("latin1", at + 4, at + 8);
    if (crc32(bytes.subarray(at + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) {
      return `its ${type} chunk doesn't match its checksum`;
    }
    if (type === "IEND") return null;
    at = end;
  }
  return "is cut off";
}

/**
 * The PNG files in `pictures` (relative to `root`) that can't be read. Nothing else opens every picture: a board
 * is only decoded when a test compares a build with it, and a guide picture only when someone looks.
 */
export function pictureProblems(root: string, pictures: readonly string[]): string[] {
  return pictures.flatMap((file) => {
    const fault = pngFault(readFileSync(join(root, file)));
    return fault ? [`${file}: ${fault}, so the picture can't be read`] : [];
  });
}

if (import.meta.main) {
  // -z: without it git writes a name with a letter outside ASCII in quotes, as escapes, which is no path to read.
  const tracked = (pattern: string) =>
    execFileSync("git", ["ls-files", "-z", pattern], { encoding: "utf8" }).split("\0").filter(Boolean);
  // Test fixtures are other projects' docs, and Markdown under a package's src is prompts that ship.
  const files = tracked("*.md").filter((file) => !/(^|\/)(tests\/fixtures|src|docs\/plans)\//.test(file));
  const pictures = tracked("*.png");
  const problems = [
    ...docProblems(
      process.cwd(),
      files,
      tracked("*package.json").filter((f) => !f.includes("fixtures")),
    ),
    ...pictureProblems(process.cwd(), pictures),
  ];
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exit(1);
  process.stdout.write(
    `Docs check: ${files.length} pages, no broken links or scripts; ${pictures.length} pictures, all can be read.\n`,
  );
}
