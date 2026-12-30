// The order to push a coordinator's sessions in, one for each repository it works in, as main works it out from git and
// gives it to its Landing page.

import type { Pull } from "@moonvane/pulls/protocol";

/** Where MoonVane can open pull requests. */
export type LandingHost = "github" | "azure";

/** What each host is called, and where in it a pull request is. */
export const HOSTS: Record<LandingHost, { name: string; on: string }> = {
  github: { name: "GitHub", on: "on GitHub" },
  azure: { name: "Azure DevOps", on: "in Azure DevOps" },
};

/** Why a session stands where it does. A session is named by its id. */
export type Why =
  /** It merges cleanly on the branch the work lands on, after the sessions in `after`. */
  | { is: "clean"; after: string[] }
  /** The same, and nothing else changes anything in the folder `only`, which holds all it changed. */
  | { is: "anywhere"; only: string }
  /** Its branch holds commits of those in `on`, which go before it. */
  | { is: "built-on"; on: string[] }
  /** Its branch holds commits of those in `on`, which an order of yours puts after it. */
  | { is: "before-base"; on: string[] }
  /** It would conflict in `files`: with the sessions in `with`, with the branch itself (`target`), or with neither alone, so only in this place. */
  | { is: "conflict"; with: string[]; target: boolean; files: string[] }
  /** The branch the work lands on has all it holds. */
  | { is: "nothing" }
  /** Its worktree is gone, so there is nothing to read. */
  | { is: "gone" }
  /** Git couldn't read or compare its folder, and what git said. */
  | { is: "unread"; problem: string };

export type LandingRow = {
  /** The session's id. */
  session: string;
  /** The branch checked out in its worktree; null on a detached HEAD, and when the worktree is gone. */
  branch: string | null;
  /** The commit it is at, which is what a push sends; null when the worktree is gone or couldn't be read. */
  tip: string | null;
  /** That isn't the branch MoonVane made the worktree for, which is the only one it pushes. */
  strayed?: true;
  /** The sessions whose commits its branch holds too, wherever they stand; absent for none. */
  holds?: string[];
  /** Null when git couldn't say (`Landing.problem`). For one you left out: how it would stand there if it went. */
  why: Why | null;
  /** You left it out, so nothing of it is sent or waits to be, until you put it back. */
  leftOut?: true;
  /** `origin` has `tip` on the branch, as last fetched or pushed; `at` when MoonVane pushed it, else null. */
  pushed?: { at: number | null };
  /**
   * Its pull request: `open`, as a `draft` as far as MoonVane knows, or completed or abandoned with nothing new on the
   * branch since. `at` when MoonVane opened it, else null.
   */
  pull?: { key: Pick<Pull, "organization" | "repositoryId" | "id">; open: boolean; draft: boolean; at: number | null };
  /** The last push stopped here, and what git or the host said; with `pushed`, something after its push failed. */
  failed?: string;
  /** With `failed`: only because the repository allows no drafts, so one can be opened ready for review. */
  noDrafts?: true;
};

export type Landing = {
  /** The coordinator's folder in the repository whose sessions these are. */
  folder: string;
  /** The branch the work lands on, without the remote's name; null when it couldn't be read. */
  onto: string | null;
  /** You moved a session, so the order is yours. */
  yours: boolean;
  /** The address `origin` pushes to, without a sign-in; null when there is none. */
  to: string | null;
  /** Where that is; null for a host on which MoonVane opens no pull requests. */
  host: LandingHost | null;
  /** You are signed in there, so a push opens a draft pull request for each too. */
  pulls: boolean;
  /** The repository on GitHub, `owner/name`, while you don't track it: its pull requests are in no list here. */
  untracked?: string;
  /** In the order to push in. */
  rows: LandingRow[];
  /** The session whose branch is being pushed now. */
  pushing?: string;
  /** Why git couldn't tell how they merge: the rows then stand as they were ordered last, else as they started. */
  problem?: string;
};

/** What stands on the page as you press Push in this order: main pushes nothing when any of it is no longer so. */
export type Shown = Pick<Landing, "folder" | "onto" | "to" | "pulls"> & {
  /** The sessions this push leaves out: you left them out, or they or one they are built on can't go yet. */
  leaves: string[];
  /** You pressed the button that opens them ready for review, where the repository allows no drafts. */
  ready?: true;
  /** `opens`: a pull request is opened for it. */
  rows: (Pick<LandingRow, "session" | "branch" | "tip" | "leftOut"> & { opens: boolean })[];
};

export const shownIn = ({ folder, onto, to, pulls, rows }: Landing, leaves: readonly string[] = []): Shown => ({
  ...{ folder, onto, to, pulls },
  leaves: [...new Set([...leaves, ...rows.flatMap((row) => (row.leftOut ? [row.session] : []))])],
  rows: rows.map((row) => ({
    ...{ session: row.session, branch: row.branch, tip: row.tip, ...(row.leftOut && { leftOut: true }) },
    opens: leftOf(row, { pulls }).open,
  })),
});

/** What a press still sends of a row: its branch, and its pull request where `pulls` says that they are opened. */
export const leftOf = ({ pushed, pull, why, leftOut }: LandingRow, { pulls }: Pick<Landing, "pulls">) => ({
  push: !leftOut && !pushed && why?.is !== "nothing",
  open: !leftOut && pulls && !pull && why?.is !== "nothing",
});

/** Its branch is pushed and has had no pull request, also where MoonVane can't open one. */
export const lacksPull = (row: LandingRow) => row.pushed !== undefined && leftOf(row, { pulls: true }).open;

/** `untracked`: its repository on GitHub, `owner/name`, while its pull requests are in no list here. */
export type OpenPull = { key: NonNullable<LandingRow["pull"]>["key"]; draft: boolean; untracked?: string };

/** Where a session's work is on its way out from its coordinator's Landing. */
export type WayOut = {
  /** What it holds doesn't wait to go: you left it out there, or its branch is built on one you left out. */
  stays?: "left-out" | "built-on";
  /** What the button there does next for it: push its branch, or only open its pull request; null for neither. */
  next: "push" | "open" | null;
  /** How many others that button sends. */
  others: number;
  /** The button opens pull requests there too. */
  opens: boolean;
  /** What to sign in to before it can: until then nobody knows whether you opened its pull request yourself. */
  signIn?: string;
  /** The last press stopped at it, and what git or the host said. */
  failed?: string;
  /** Its pull request while that is open. */
  pull?: OpenPull;
};

/** The sessions you left out whose commits the branch of `row` holds and no remote has, so that it can't go either. */
export const waitsOn = ({ holds = [] }: LandingRow, rows: readonly LandingRow[]): string[] =>
  holds.filter((id) => rows.some((one) => one.session === id && one.leftOut && !one.pushed));

function nextOf(row: LandingRow, { host, rows }: Landing): WayOut["next"] {
  if (waitsOn(row, rows).length > 0) return null;
  if (row.why === null || row.why.is === "gone" || row.why.is === "unread") return null;
  if (leftOf(row, { pulls: false }).push) return "push";
  return host !== null && lacksPull(row) ? "open" : null;
}

/** That of a row; undefined while there is nothing of it to send and never was. */
export function wayOutOf(row: LandingRow, landing: Landing): WayOut | undefined {
  const { pushed, pull, failed, leftOut } = row;
  const { host, pulls, rows, untracked } = landing;
  const next = nextOf(row, landing);
  const builtOn = waitsOn(row, rows).length > 0 && "built-on";
  const stays = leftOut ? "left-out" : builtOn;
  if (next === null && !pushed && !pull?.open && !stays) return undefined;
  return {
    ...(stays && { stays }),
    ...{ next, opens: host !== null && pulls, ...(host !== null && !pulls && { signIn: HOSTS[host].name }) },
    others: rows.filter((one) => one !== row && nextOf(one, landing) !== null).length,
    ...(failed !== undefined && { failed }),
    ...(pull?.open && { pull: { key: pull.key, draft: pull.draft, ...(untracked !== undefined && { untracked }) } }),
  };
}

/** Whether some of a session's work is still to be pushed: a branch isn't out when another one has its commits. One that stays has none. */
export const isToPush = ({
  wayOut,
  workLeft,
}: {
  wayOut?: WayOut | undefined;
  workLeft?: { commits: number } | null;
}): boolean => !wayOut?.stays && (wayOut?.next === "push" || (workLeft?.commits ?? 0) > 0);

/** Whether it counts among what goes out: one that stays doesn't, unless its pull request is open already. */
export const isCounted = (wayOut: WayOut | undefined): boolean => !wayOut?.stays || wayOut.pull !== undefined;

/** The session that goes on with the work of `s` in its worktree: the one the newest handoff there started, else itself. */
export function goesOnIn<T extends { cwd: string; state: string; handoff?: { at: number } }>(
  s: T,
  all: readonly T[],
): T {
  // It has no worktree yet, and its folder is its coordinator's.
  if (s.state === "queued") return s;
  const from = (one: T) => (one.cwd === s.cwd && one.handoff?.at) || 0;
  return all.reduce((last, one) => (from(one) > from(last) ? one : last), s);
}

/**
 * The sessions the work of coordinator `id` is in now, one for each piece of it: of those that went on from one another
 * in a worktree, such as the phases of a plan, only the last.
 */
export const worksOf = <T extends { cwd: string; state: string; startedBy?: string; handoff?: { at: number } }>(
  list: readonly T[],
  id: string,
): T[] => [...new Set(list.filter((s) => s.startedBy === id).map((s) => goesOnIn(s, list)))];

/** The sessions coordinator `id` started, without those that go on in the worktree of an earlier one. */
export const firstsOf = <T extends { cwd: string; state: string; startedBy?: string; handoff?: { at: number } }>(
  list: readonly T[],
  id: string,
): T[] => {
  const its = list.filter((s) => s.startedBy === id);
  return its.filter((s) => !s.handoff || its.find((o) => o.state !== "queued" && o.cwd === s.cwd) === s);
};

/** Whether everything in a session's folder is committed; not when that couldn't be read. */
export const isCommitted = ({ workLeft }: { workLeft?: { files: number } | null }): boolean =>
  workLeft === undefined || (workLeft !== null && workLeft.files === 0);
