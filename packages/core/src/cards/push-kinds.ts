// What a `git push` does, as far as its words and the repository say before it runs: which branch goes where, and
// whether it overwrites or deletes one. Always on such a card covers the same kind of push, not every push.

import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { Kind } from "../protocol.js";
import { UNKNOWN } from "./shell-commands.js";

/** Git took too long or broke off, so what a call would do isn't known. */
export class NoAnswer extends Error {}

/** What git says in `cwd`; null when it says no, or isn't there. */
function git(cwd: string, ...args: string[]): string | null {
  const { status, stdout, error } = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 2000 });
  if (status === 0) return stdout.trim();
  if (status === null && (error as NodeJS.ErrnoException | undefined)?.code !== "ENOENT") throw new NoAnswer();
  return null;
}

/** The branch checked out in `cwd`; null for none, as in a folder that isn't a repository. */
export const branchIn = (cwd: string): string | null => git(cwd, "symbolic-ref", "--short", "-q", "HEAD") || null;

/** The folder where git keeps the repository of `cwd`, one for all its worktrees; null outside one, or when git doesn't say. */
export function repositoryIn(cwd: string): string | null {
  try {
    const folder = git(cwd, "rev-parse", "--git-common-dir");
    return folder === null ? null : realpathSync(resolve(cwd, folder));
  } catch (err) {
    if (err instanceof NoAnswer) return null;
    throw err;
  }
}

/** Settings that make a push send more than its words say. */
const SENDS_MORE = /^(remote\..*\.(push|mirror)|push\.(default matching|recursesubmodules (?!no|check)))/i;
const SENDS_MORE_IF = ["push.followTags", "submodule.recurse"];

const LONG: Record<string, "force" | "delete" | null> = {
  ...{ "--set-upstream": null, "--quiet": null, "--verbose": null, "--progress": null, "--no-progress": null },
  ...{ "--porcelain": null, "--atomic": null, "--dry-run": null },
  ...{ "--force": "force", "--force-with-lease": "force", "--force-if-includes": "force", "--delete": "delete" },
};
const SHORT: Record<string, "force" | "delete" | null> = {
  u: null,
  q: null,
  v: null,
  n: null,
  f: "force",
  d: "delete",
};

/** The options of a push, and what is left of its words; null for an option that isn't known here. */
function optionsOf(args: string[]): { does: Set<"force" | "delete">; rest: string[] } | null {
  const does = new Set<"force" | "delete">();
  const rest: string[] = [];
  for (const arg of args) {
    if (!arg.startsWith("-")) {
      rest.push(arg);
      continue;
    }
    const given = arg.startsWith("--") ? [LONG[arg.replace(/=.*/, "")]] : [...arg.slice(1)].map((one) => SHORT[one]);
    if (given.length === 0) return null;
    for (const one of given) {
      if (one === undefined) return null;
      if (one) does.add(one);
    }
  }
  return { does, rest };
}

type Sent = { to: string; does: "push" | "force" | "delete" };

/** A `<from>:<to>` taken apart; null for a pattern, and for what isn't a branch. */
function endsOf(spec: string, own: string | null) {
  const [whole, plus, from = "", to] = /^(\+?)([^:*^~?[\\]*)(?::([^:*^~?[\\]*))?$/.exec(spec) ?? [];
  const isHead = from === "HEAD" || from === "@";
  const branch = (to ?? (isHead ? own : from))?.replace(/^refs\/heads\//, "") ?? "";
  if (whole === undefined || /^(refs\/.*|HEAD|)$/.test(branch)) return null;
  // Given alone it goes where git's settings say: null for HEAD.
  const alone = to === undefined ? { name: isHead ? null : branch } : undefined;
  return { branch, alone, forced: plus === "+", deletes: from === "" };
}

/** What one `<from>:<to>` sends to which branch; null when that can't be told. */
function sentBy(spec: string, own: string | null, does: Set<"force" | "delete">, cwd: string): Sent | null {
  const ends = endsOf(spec, own);
  if (ends === null) return null;
  const { branch, alone, forced, deletes } = ends;
  if (deletes || does.has("delete")) return { to: branch, does: "delete" };
  if (alone && !goesToItsName(alone.name, cwd)) return null;
  return { to: branch, does: forced || does.has("force") ? "force" : "push" };
}

/**
 * Whether `name`, given alone, or HEAD for null, goes to the branch of that name: it can be a tag too, and
 * `push.default` can send it to its upstream, whatever that is called.
 */
const goesToItsName = (name: string | null, cwd: string): boolean =>
  !/^(upstream|tracking)$/i.test(git(cwd, "config", "push.default") ?? "") &&
  (name === null ||
    (git(cwd, "show-ref", "--verify", `refs/heads/${name}`) !== null &&
      git(cwd, "show-ref", "--verify", `refs/tags/${name}`) === null));

type Follows = {
  own: string;
  upstream: string | null;
  /** Whether git gives a branch without an upstream one of its own name. */
  makes: boolean;
  /** Whether it goes to another remote than the upstream's. */
  elsewhere: boolean;
};

/** The branch that `push.default` is `how` sends to; null when git refuses, or sends every branch. */
function byDefault(how: string, { own, upstream, makes, elsewhere }: Follows): string | null {
  const simple = how === "simple";
  if (how === "current") return own;
  if (!simple && how !== "upstream" && how !== "tracking") return null;
  if (upstream === null) return makes ? own : null;
  if (elsewhere) return simple ? own : null;
  return simple && upstream !== own ? null : upstream;
}

/** Where a push that names no branch goes, as git's `push.default` has it; null when its settings leave that open. */
function followed(named: string | undefined, own: string | null, cwd: string): { remote: string; to: string } | null {
  if (own === null) return null;
  const setting = (name: string) => git(cwd, "config", name) || null;
  const from = setting(`branch.${own}.remote`);
  const upstream = setting(`branch.${own}.merge`)?.replace(/^refs\/heads\//, "") ?? null;
  const remote = named ?? setting(`branch.${own}.pushRemote`) ?? setting("remote.pushDefault") ?? from ?? "origin";
  const how = setting("push.default")?.toLowerCase() ?? "simple";
  const makes = git(cwd, "config", "--type=bool", "push.autoSetupRemote") === "true";
  const to = byDefault(how, { own, upstream, makes, elsewhere: remote !== from });
  return to === null ? null : { remote, to };
}

/** Branches that are never a session's own, whatever the repository's default is. */
const MAINS = new Set(["main", "master", "trunk"]);

/** An address without its sign-in, as one reads it. */
const addressOf = (url: string): string =>
  url
    .replace(/^[a-z+]+:\/\/([^/@]*@)?/i, "")
    .replace(/^[^/@:]+@([^:/]+):/, "$1/")
    .replace(/\.git$/, "");

/**
 * The repositories that the remotes in `cwd` are, and which of them `gh` was told to use; null when there is none. `only`
 * is the one that `gh` works in there, when that is plain.
 */
export function remotesIn(cwd: string): (Kind & { only: string | null }) | null {
  const said = git(cwd, "config", "--get-regexp", "^remote\\..*\\.(url|gh-resolved)$");
  if (!said) return null;
  const rows = said.split("\n").map((row) => {
    const [name = "", ...value] = row.split(" ");
    return { name, at: addressOf(value.join(" ")) };
  });
  const urls = [...new Set(rows.filter(({ name }) => name.endsWith(".url")).map(({ at }) => at))];
  // `base` is what `gh` writes for the remote itself; anything else names another repository.
  const elsewhere = rows.some(({ name, at }) => name.endsWith(".gh-resolved") && at !== "base");
  const only = urls.length === 1 && !elsewhere ? (urls[0] ?? null) : null;
  return { key: JSON.stringify(rows.map(({ name, at }) => [name, at])), text: urls.join(" or "), only };
}

const WORDS = {
  push: { own: "pushes of a session's own branch", other: (to: string) => `pushes to ${to}` },
  force: { own: "force pushes of a session's own branch", other: (to: string) => `force pushes to ${to}` },
  delete: { own: "deleting a session's own branch", other: (to: string) => `deleting ${to}` },
};

/** What a push with `words` after its options sends, and to which remote; null when that can't be told. */
function sentTo(words: string[], does: Set<"force" | "delete">, own: string | null, cwd: string) {
  const [named, ...specs] = words;
  if (specs.length > 0) return { remote: named ?? "", sent: specs.map((spec) => sentBy(spec, own, does, cwd)) };
  const goes = does.has("delete") ? null : followed(named, own, cwd);
  return goes && { remote: goes.remote, sent: [sentBy(`HEAD:${goes.to}`, own, does, cwd)] };
}

function kindOf({ to, does }: Sent, isOwn: boolean, at: string): Kind {
  const { own, other } = WORDS[does];
  return {
    key: JSON.stringify(["git push", does, isOwn ? null : to, at]),
    text: `${isOwn ? own : other(to)} ${does === "delete" || !isOwn ? "on" : "to"} ${at}`,
  };
}

/** The kinds of push that `git push` with `args` in `cwd` is, one for each branch; null when that can't be told. */
export function pushKinds(args: string[], cwd: string): Kind[] | null {
  const options = args.some((arg) => arg.includes(UNKNOWN)) ? null : optionsOf(args);
  if (options === null) return null;
  const settings = git(cwd, "config", "--get-regexp", "^(remote|push)\\.");
  if (settings?.split("\n").some((line) => SENDS_MORE.test(line))) return null;
  if (SENDS_MORE_IF.some((name) => git(cwd, "config", "--type=bool", name) === "true")) return null;
  const own = branchIn(cwd);
  const goes = sentTo(options.rest, options.does, own, cwd);
  if (goes === null) return null;
  const { remote } = goes;
  // The address and not the name, since a remote can be pointed elsewhere.
  const url = git(cwd, "remote", "get-url", "--push", "--all", remote);
  if (!url) return null;
  const at = url.split("\n").map(addressOf).join(" and ");
  const head = git(cwd, "symbolic-ref", "--short", "-q", `refs/remotes/${remote}/HEAD`)?.slice(remote.length + 1);
  // A remote that wasn't cloned doesn't say which branch is its default: any could be, so each is then named.
  const isOwn = (to: string) => head !== undefined && to === own && to !== head && !MAINS.has(to);
  const kinds = goes.sent.flatMap((one) => (one ? [kindOf(one, isOwn(one.to), at)] : []));
  return kinds.length === goes.sent.length ? kinds : null;
}
