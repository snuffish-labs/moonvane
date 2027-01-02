// What a folder's own Claude Code settings would load if the user trusts it (plan step 5): the hooks with their
// commands, the MCP servers and the instruction files. The trust card shows this, so "Trust" is an informed yes.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { type FolderSettings, worktreesOf } from "../protocol.js";

export {
  antigravityFingerprintsBeforeKit,
  antigravityTrustFingerprint,
} from "../providers/antigravity/folder-settings.js";

import { KIT_DIR, kitFiles } from "../surfaces/kit.js";
import { skillFoldersBelow, skillFoldersWithoutGit } from "./nested-skills.js";
import { fieldsOf, skillSettingsIn } from "./skill-settings.js";

/** Files and folders Claude Code loads from a project's own folder when its project settings are trusted. */
const PROJECT_FILES = [
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".mcp.json",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude/CLAUDE.md",
  ".claude/skills",
  ".claude/agents",
  ".claude/commands",
  ".claude/rules",
];
const LOCAL_SETTINGS = ".claude/settings.local.json";
const SETTINGS_FILES = [".claude/settings.json", LOCAL_SETTINGS];
/** Those it takes from the folders above only up to the repository's own; the rest it takes from every one. */
const REPO_FILES = [".claude/skills", ".claude/agents", ".claude/commands"];
const ANCESTOR_FILES = PROJECT_FILES.filter((f) => !SETTINGS_FILES.includes(f) && !REPO_FILES.includes(f));

const isSettingsFile = (file: string): boolean => SETTINGS_FILES.some((f) => file === f || file.endsWith(`/${f}`));
const isMcpFile = (file: string): boolean => basename(file) === ".mcp.json";
/** A folder of skills, agents or commands. */
const isSkillDir = (file: string): boolean => REPO_FILES.some((f) => file === f || file.endsWith(`/${f}`));

/** The folders above `dir`, nearest first. */
function foldersAbove(dir: string): string[] {
  const up = dirname(dir);
  return up === dir ? [] : [up, ...foldersAbove(up)];
}

/** The checkout a git worktree was made from, or `root` itself when it isn't one. */
function mainCheckout(root: string): string {
  const git = join(root, ".git");
  if (!statSync(git).isFile()) return root;
  const gitDir = resolve(
    root,
    readFileSync(git, "utf8")
      .replace(/^gitdir:\s*/, "")
      .trim(),
  );
  const pointer = join(gitDir, "commondir");
  // A submodule's `.git` is a file too, but its git folder has no `commondir`.
  if (!existsSync(pointer)) return root;
  const common = resolve(gitDir, readFileSync(pointer, "utf8").trim());
  // A bare repository has no checkout: Claude Code looks in the repository's folder itself.
  return basename(common) === ".git" ? dirname(common) : common;
}

/**
 * The project files that load for a session in `cwd` (a real path), relative to it, nearest first. Found by running
 * Claude Code 2.1.353 on folders with each file: besides `cwd`'s own it takes instructions, rules and MCP servers from
 * every folder above, skills, agents and commands up to the repository's folder, and local settings, with their hooks,
 * from the repository's main checkout. A worktree without skills, agents or commands takes the main checkout's.
 */
function namedFiles(cwd: string): { files: string[]; inGit: boolean } {
  const own = PROJECT_FILES.map((f) => join(cwd, f));
  const found: string[] = [];
  const above = foldersAbove(cwd);
  const root = [cwd, ...above].find((dir) => existsSync(join(dir, ".git")));
  // The home folder's `.claude` holds the user's own settings, which load without trust.
  const home = existsSync(homedir()) ? realpathSync(homedir()) : null;
  const repoDepth = root === undefined ? above.length : [cwd, ...above].indexOf(root);
  for (const [i, dir] of above.entries()) {
    const inRepo = i < repoDepth;
    const files = inRepo ? [...ANCESTOR_FILES, ...REPO_FILES] : ANCESTOR_FILES;
    found.push(...files.filter((f) => dir !== home || !f.startsWith(".claude/")).map((f) => join(dir, f)));
  }
  if (root !== undefined) {
    const main = mainCheckout(root);
    const missing = main === root ? [] : REPO_FILES.filter((f) => !existsSync(join(root, f)));
    if (main !== home) found.push(...[LOCAL_SETTINGS, ...missing].map((f) => join(main, f)));
  }
  const present = (paths: string[]): string[] =>
    [...new Set(paths)].filter((p) => existsSync(p)).map((p) => relative(cwd, p).split(sep).join("/"));
  const files = [...present(own), ...kitDirOf(cwd), ...present(found.filter((p) => !own.includes(p)))];
  return { files, inGit: root !== undefined };
}

/**
 * Those files, and last the skills in subfolders: only those that run or allow something, so a folder without any keeps
 * the answer it had. `failed` says why they couldn't be looked for.
 */
function projectFiles(cwd: string): { files: string[]; failed: string | null } {
  const { files, inGit } = namedFiles(cwd);
  const { dirs, failed } = skillFoldersIn(cwd, inGit);
  // A link can lead to a folder above, whose skills are named already.
  const named = new Set(files.filter(isSkillDir).map((dir) => realpathSync(join(cwd, dir))));
  const below = dirs.filter(
    (dir) => !named.has(realpathSync(join(cwd, dir))) && skillSettingsIn(join(cwd, dir)).length > 0,
  );
  return { files: [...files, ...below], failed: failed && `Skills in subfolders: ${failed}` };
}

function skillFoldersIn(cwd: string, inGit: boolean): { dirs: string[]; failed: string | null } {
  if (!inGit) return skillFoldersWithoutGit(cwd);
  try {
    return skillFoldersBelow(cwd);
  } catch (err) {
    return { dirs: [], failed: err instanceof Error ? err.message : String(err) };
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The folder's surface kit, when it has one. It is MoonVane's own, and goes into Claude's prompt as CLAUDE.md does. */
function kitDirOf(cwd: string): string[] {
  const kit = kitFiles(cwd);
  return kit.names.length > 0 || kit.error !== null ? [KIT_DIR] : [];
}

/** A JSON file of the folder, or the reason it can't be read: a file we can't read may still load in Claude Code. */
function readJson(cwd: string, file: string): { value: unknown } | { error: string } {
  try {
    return { value: JSON.parse(readFileSync(join(cwd, file), "utf8")) };
  } catch (err) {
    return { error: `${file}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** `hooks: { Event: [{ matcher?, hooks: [{ type, command }] }] }` as one line per command. */
function hooksOf(settings: unknown): FolderSettings["hooks"] {
  if (!isObj(settings) || !isObj(settings.hooks)) return [];
  return Object.entries(settings.hooks).flatMap(([event, groups]) =>
    (Array.isArray(groups) ? groups : []).flatMap((group) => {
      const matcher = isObj(group) && typeof group.matcher === "string" && group.matcher ? group.matcher : null;
      const hooks = isObj(group) && Array.isArray(group.hooks) ? group.hooks : [];
      return hooks.map((h) => ({
        event,
        matcher,
        command: isObj(h) && typeof h.command === "string" ? h.command : `(${isObj(h) ? String(h.type) : "?"} hook)`,
      }));
    }),
  );
}

function mcpServersOf(mcp: unknown): FolderSettings["mcpServers"] {
  if (!isObj(mcp) || !isObj(mcp.mcpServers)) return [];
  return Object.entries(mcp.mcpServers).map(([name, s]) => {
    const command = isObj(s) && typeof s.command === "string" ? s.command : null;
    const args = isObj(s) && Array.isArray(s.args) ? s.args.filter((a) => typeof a === "string") : [];
    const url = isObj(s) && typeof s.url === "string" ? s.url : null;
    return { name, run: command ? [command, ...args].join(" ") : (url ?? "(no command)") };
  });
}

/** An agent's own servers: each the name of one that is configured elsewhere, or a server under its name. */
function agentServersOf(fields: unknown): FolderSettings["mcpServers"] {
  const servers = isObj(fields) ? fields.mcpServers : undefined;
  return (Array.isArray(servers) ? servers : [servers]).flatMap((mcpServers) => mcpServersOf({ mcpServers }));
}

/** What trusting `folder` would load. Empty `files`: the folder has no project settings, so there is nothing to ask. */
export function folderSettings(folder: string): FolderSettings {
  // A past session's folder may be gone; its start says so.
  if (!existsSync(folder)) return { files: [], hooks: [], mcpServers: [], unreadable: [] };
  // Claude Code climbs from the folder itself, not from a link to it.
  const cwd = realpathSync(folder);
  const { files: loads, failed } = projectFiles(cwd);
  const skills = loads
    .filter(isSkillDir)
    .flatMap((dir) => skillSettingsIn(join(cwd, dir)).map((s) => ({ ...s, dir, file: `${dir}/${s.file}` })));
  // One that runs or allows something is named, or nothing on the card would say why it asks.
  const files = loads.flatMap((file) => [file, ...skills.filter(({ dir }) => dir === file).map((s) => s.file)]);
  const kitError = kitFiles(cwd).error;
  const unreadable = [kitError, failed].filter((error) => error !== null);
  const read = (file: string): unknown => {
    const r = readJson(cwd, file);
    if ("error" in r) unreadable.push(r.error);
    return "value" in r ? r.value : undefined;
  };
  const fields = skills.map((skill) => {
    try {
      return fieldsOf(skill);
    } catch (err) {
      unreadable.push(`${skill.file}: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  });
  const hooks = [...loads.filter(isSettingsFile).map(read), ...fields].flatMap(hooksOf);
  // Of two servers with one name, the nearest folder's is the one that starts.
  const mcpServers = loads
    .filter(isMcpFile)
    .flatMap((f) => mcpServersOf(read(f)))
    .filter((server, i, all) => all.findIndex((s) => s.name === server.name) === i);
  // An agent's own server starts beside one of the same name.
  return { files, hooks, mcpServers: [...mcpServers, ...fields.flatMap(agentServersOf)], unreadable };
}

/**
 * What a remembered "trust this folder" holds to (plan M2, S3): which project files exist and the exact bytes of the
 * ones that run or allow things (settings with hooks and permissions, MCP servers), and what the frontmatter of a skill,
 * an agent or a command runs or allows. Any change there asks again; editing CLAUDE.md, a skill's words or a surface
 * template does not.
 */
export function trustFingerprint(folder: string): string {
  return fingerprintOf(folderReading(folder));
}

function folderReading(folder: string): Reading {
  const cwd = realpathSync(folder);
  const { files, failed } = projectFiles(cwd);
  return { files: files.map((name) => ({ name, said: saidIn(name, join(cwd, name)) })), failed };
}

/**
 * The fingerprints that a template MoonVane is about to save in `folder`, which has no kit yet, makes of its settings:
 * `now`, and `withKit` once the kit is there and nothing else changed. Both are of one reading, so that what changes
 * while the template is saved is in neither, and asks. For the folder itself, or as `worktreeFingerprint` has it.
 */
export function fingerprintsBeforeKit(folder: string, as: "folder" | "worktrees"): { now: string; withKit: string } {
  const reading = as === "folder" ? folderReading(folder) : worktreeReading(folder, folder);
  const own = reading.files.filter(({ name }) => PROJECT_FILES.includes(name));
  const rest = reading.files.filter(({ name }) => !PROJECT_FILES.includes(name));
  const files = [...own, { name: KIT_DIR, said: [] }, ...rest];
  return { now: fingerprintOf(reading), withKit: fingerprintOf({ ...reading, files }) };
}

/**
 * What a start of Claude Code in `folder` reads, as it is now: another answer when any of it changed since, your own
 * settings and instructions too. Skills in subfolders aren't in it: Claude Code looks for those while it runs, and
 * finding them takes git.
 */
export function startFingerprint(folder: string): string {
  const cwd = realpathSync(folder);
  const own = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const paths = [
    ...namedFiles(cwd).files.map((file) => join(cwd, file)),
    ...["settings.json", "CLAUDE.md"].map((file) => join(own, file)).filter((path) => existsSync(path)),
  ];
  const stamps = paths.flatMap((path) => {
    const inside = statSync(path).isDirectory() ? readdirSync(path, { recursive: true, encoding: "utf8" }) : [];
    return [path, ...inside.map((name) => join(path, name))].map((file) => {
      const stat = statSync(file, { throwIfNoEntry: false });
      return [file, stat?.mtimeMs, stat?.size];
    });
  });
  return createHash("sha256").update(JSON.stringify(stamps)).digest("hex");
}

/** The order `projectFiles` gives a folder's own files in, which a fingerprint holds to. */
const OWN_ORDER = [...PROJECT_FILES, KIT_DIR];

/**
 * The fingerprint `repository`, a main checkout, would have if it loaded what its worktree `folder` loads. So the
 * worktree's is the remembered one when both load the same files, with the same bytes in those that run or allow
 * things. What Claude Code takes from the main checkout for a worktree, such as `.claude/settings.local.json`, goes by
 * its name there. A file from anywhere else goes by its whole path, which no fingerprint of `repository` holds.
 */
export function worktreeFingerprint(folder: string, repository: string): string {
  return fingerprintOf(worktreeReading(folder, repository));
}

function worktreeReading(folder: string, repository: string): Reading {
  const cwd = realpathSync(folder);
  const inside = (dir: string, path: string): string | null => {
    const name = relative(dir, path);
    return name.startsWith("..") || isAbsolute(name) ? null : name.split(sep).join("/");
  };
  const place = (name: string) => (OWN_ORDER.includes(name) ? OWN_ORDER.indexOf(name) : OWN_ORDER.length);
  // A local settings file that was copied into the worktree is there twice, and counts once while the two are the same.
  const copied = (a: { name: string; path: string }, b: { name: string; path: string }) =>
    a.name === b.name && Buffer.from(bytesOf(a.path)).equals(Buffer.from(bytesOf(b.path)));
  const { files: loads, failed } = projectFiles(cwd);
  const files = loads
    .map((file) => join(cwd, file))
    .map((path) => ({ name: inside(cwd, path) ?? inside(realpathSync(repository), path) ?? path, path }))
    .filter((file, i, all) => !isSettingsFile(file.name) || all.findIndex((other) => copied(other, file)) === i);
  files.sort((a, b) => place(a.name) - place(b.name));
  return { files: files.map(({ name, path }) => ({ name, said: saidIn(name, path) })), failed };
}

/** The files a fingerprint holds to, each with what it says that runs or allows something; `failed` as `projectFiles` has it. */
type Reading = { files: { name: string; said: (string | Buffer)[] }[]; failed: string | null };

/** What the file or folder at `path`, which goes by `name`, says that runs or allows something. */
function saidIn(name: string, path: string): (string | Buffer)[] {
  if (isSettingsFile(name) || isMcpFile(name)) return [bytesOf(path), "\0"];
  // Only those that run or allow something, so a folder without any keeps the answer it had.
  return isSkillDir(name) ? skillSettingsIn(path).map(({ file, text }) => `${name}/${file}\0${text}\0`) : [];
}

/** With `failed`, why some files couldn't be looked for, it is another one than without: what they hold isn't known. */
function fingerprintOf({ files, failed }: Reading): string {
  const hash = createHash("sha256");
  for (const { name, said } of files) {
    hash.update(`${name}\0`);
    for (const part of said) hash.update(part);
  }
  if (failed !== null) hash.update(failed);
  return hash.digest("hex");
}

/**
 * Whether a session in `worktree`, the same place as `folder` in another worktree of its repository, loads nothing that
 * one in `folder` doesn't: it may load less, such as without a file that isn't committed. Each file counts by its place
 * in the checkout, and those that run or allow something by what they say.
 */
export function loadsNothingMore(worktree: string, folder: string): boolean {
  const from = realpathSync(folder);
  const at = realpathSync(worktree);
  const rootOf = (cwd: string) => [cwd, ...foldersAbove(cwd)].find((dir) => existsSync(join(dir, ".git"))) ?? cwd;
  const [root, theirs] = [rootOf(at), rootOf(from)];
  const partsOf = (path: string, as: string): string[] => {
    if (isSettingsFile(as) || isMcpFile(as)) return [`${as}\0${Buffer.from(bytesOf(path)).toString("latin1")}`];
    return [as, ...(isSkillDir(as) ? skillSettingsIn(path).map(({ file, text }) => `${as}/${file}\0${text}`) : [])];
  };
  const [its, known] = [projectFiles(at), projectFiles(from)];
  if (its.failed !== null || known.failed !== null) return false;
  const seen = new Set(known.files.map((file) => join(from, file)).flatMap((path) => partsOf(path, path)));
  return its.files
    .map((file) => join(at, file))
    .flatMap((path) => partsOf(path, path.startsWith(root + sep) ? join(theirs, relative(root, path)) : path))
    .every((part) => seen.has(part));
}

/** A file's bytes, or why it can't be read: the card names such a file, so it must not stop the card from showing. */
function bytesOf(path: string): Buffer | string {
  try {
    return readFileSync(path);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Whether what is remembered for a folder, or for your pull requests in a repository, holds for the settings
 * `fingerprint` stands for. It can hold more than one: a folder whose first template MoonVane saved has two.
 */
export const holdsFor = (kept: string | undefined, fingerprint: string): boolean =>
  kept !== undefined && kept.split(" ").includes(fingerprint);

/** Whether the user trusted `folder` (a real path) with the settings `fingerprint` stands for, also through a link to it. */
function isRemembered(remembered: ReadonlyMap<string, string>, folder: string, fingerprint: string): boolean {
  return [...remembered].some(
    ([dir, kept]) => holdsFor(kept, fingerprint) && existsSync(dir) && realpathSync(dir) === folder,
  );
}

/** Whose a folder is and what you trusted there in this session before, as main says. */
export type Whose = {
  /** The repository whose worktree MoonVane made the folder as; null for any other folder. */
  worktreeOf: string | null;
  /** What your own pull requests in its repository are remembered under; null for any other folder. */
  trustFor: string | null;
  /** The fingerprint of the settings you trusted before; null for none. */
  trustedBefore: string | null;
};

/** The name `trustFor` ends in. */
export const repositoryIn = (trustFor: string) => trustFor.slice(trustFor.lastIndexOf("/") + 1);

/** Whether `repository` was remembered on a worktree's card with the settings that `cwd`, it or a worktree of it, loads. */
function inWorktrees(remembered: ReadonlyMap<string, string>, cwd: string, repository: string): boolean {
  const kept = remembered.get(worktreesOf(repository));
  return kept !== undefined && holdsFor(kept, worktreeFingerprint(cwd, repository));
}

/** Why the folder's settings, which `fp` stands for, need no asking: what the chat says then. Null when they do. */
export function trustedAlready(
  cwd: string,
  { worktreeOf, trustFor, trustedBefore }: Whose,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  fp: string,
): string | null {
  if (holdsFor(remembered.get(cwd), fp)) return "Trusted this folder's project settings, as you asked to remember.";
  const root = realpathSync(cwd);
  if (inWorktrees(remembered, root, root))
    return "Trusted this folder's project settings: they are the ones you asked to remember for it and its worktrees.";
  if (trustFor !== null && holdsFor(remembered.get(trustFor), fp))
    return `Trusted this pull request's project settings: they are the ones you asked to remember for ${repositoryIn(trustFor)}.`;
  // Main says whose worktree it made; whether its settings are the ones trusted there is read from the files here.
  if (
    worktreeOf !== null &&
    (inWorktrees(remembered, cwd, worktreeOf) ||
      isRemembered(remembered, worktreeOf, worktreeFingerprint(cwd, worktreeOf)))
  )
    return `Trusted this worktree's project settings: they are the ones you asked to remember for ${worktreeOf}.`;
  if (planTrusted.get(cwd) === fp) return "Trusted this folder's project settings for this plan.";
  if (worktreeOf !== null && isRemembered(planTrusted, worktreeOf, worktreeFingerprint(cwd, worktreeOf)))
    return `Trusted this worktree's project settings for this plan (${worktreeOf}).`;
  if (trustedBefore === fp) return "Trusted this folder's project settings, as you did before in this session.";
  return null;
}
