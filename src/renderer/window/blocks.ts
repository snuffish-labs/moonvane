// What the sidebar's list is made of: workspaces, and when it is grouped a heading per repository over its own, with one
// more where workspaces share a branch (decision 2470). Your groups stand over those (decision 2811).

import { fullName } from "../../shared/place.js";
import type { Group } from "../../shared/workspaces.js";
import type { WorkLeft } from "../../ui/components/SessionRow.js";
import { topsOf } from "./sessions.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

export interface Heading {
  kind: "group" | "project" | "branch" | "idle";
  /** None for the idle ones, whose line counts them. */
  name: string;
  /** What the branch's folder holds that isn't committed or pushed, once for all who work there. */
  workLeft?: WorkLeft | undefined;
  /** A group with no workspace in it, not even one that stands over all headings now. */
  empty?: boolean;
}

/** What stands in the list as one and moves as one: a workspace with the one under it, or a heading with all it heads. */
export interface Block {
  /** Its first workspace's, or the heading's own. */
  id: string;
  rows: readonly WorkspaceEntry[];
  heading?: Heading;
  /** What stands under a heading. */
  parts?: readonly Block[];
}

/** Each workspace, with the one that stands under it. */
export function alone(rows: readonly WorkspaceEntry[]): Block[] {
  const under = (row: WorkspaceEntry) => rows.find((r) => r.id === row.under?.row);
  return rows.flatMap((row) =>
    under(row) ? [] : [{ id: row.id, rows: [row, ...rows.filter((r) => under(r) === row)] }],
  );
}

/** Where a workspace is: its first session is, so it stays put while you go between its tabs. */
const at = ({ rows }: Block) => rows[0]?.sessions[0]?.at;

/** The folder and branch a workspace is on, as one word; null for no branch to name, and for sessions on different ones. */
function branchOf(block: Block): string | null {
  const [row] = block.rows;
  if (!row) return null;
  const on = topsOf(row.sessions).map(({ at }) => (at?.branch === undefined ? null : `${at.folder}#${at.branch}`));
  return on.every((b) => b === on[0]) ? (on[0] ?? null) : null;
}

/** The blocks by `key`, in the order each first stands in; those without one are left out. */
function by(blocks: readonly Block[], key: (block: Block) => string | null | undefined): Map<string, Block[]> {
  const found = new Map<string, Block[]>();
  for (const block of blocks) {
    const k = key(block);
    if (k) found.set(k, [...(found.get(k) ?? []), block]);
  }
  return found;
}

/** Whether a workspace stands under `heading`, or would if it weren't idle. */
export const belongs = (block: Block, heading: Block) =>
  heading.id === at(block)?.repository.id || heading.id === branchOf(block);

const rowsOf = (blocks: readonly Block[]) => blocks.flatMap((b) => b.rows);

/** Those of one repository, with a heading over the ones that share a branch, where the first of them stands. */
function onBranches(blocks: readonly Block[]): Block[] {
  const shared = by(blocks, branchOf);
  return blocks.flatMap((block) => {
    const id = branchOf(block);
    const on = id === null ? undefined : shared.get(id);
    if (id === null || !on || on.length < 2) return [block];
    if (on[0] !== block) return [];
    const rows = rowsOf(on);
    const there = rows
      .flatMap((r) => r.sessions)
      .filter(({ at }) => at && !at.elsewhere && id === `${at.folder}#${at.branch}`);
    // One that only reads, first in the folder, has no count.
    const workLeft = there.map((s) => s.workLeft).find((left) => left !== undefined);
    return [{ id, rows, parts: on, heading: { kind: "branch", name: at(block)?.branch ?? "", workLeft } }];
  });
}

/**
 * The list grouped by repository, each where its first workspace stands. Those that `lifted` says stay over all of them,
 * and so does one whose repository isn't known, such as a session that is starting.
 */
export function byProject(blocks: readonly Block[], lifted: (block: Block) => boolean): Block[] {
  const over = (b: Block) => lifted(b) || !at(b);
  const projects = [...by(blocks, (b) => (over(b) ? null : at(b)?.repository.id)).values()];
  const names = projects.map((p) => p[0] && at(p[0])?.repository.name);
  const grouped = projects.flatMap((its): Block[] => {
    const repository = its[0] && at(its[0])?.repository;
    if (!repository) return [];
    const twice = names.filter((n) => n === repository.name).length > 1;
    const parts = onBranches(its);
    const name = twice ? fullName(repository) : repository.name;
    return [{ id: repository.id, rows: rowsOf(parts), parts, heading: { kind: "project", name } }];
  });
  return [...blocks.filter(over), ...grouped];
}

/** The group a workspace is in; undefined for none of `groups`. */
export const groupIn = (block: Block, groups: readonly Group[]): string | undefined =>
  groups.find(({ id }) => block.rows.some((r) => r.group === id))?.id;

/**
 * Each of your `groups` over those of `blocks` that are in it, or are by themselves over all headings as `lifted` says;
 * and the rest of the blocks.
 */
export function inGroups(blocks: readonly Block[], groups: readonly Group[], lifted: (block: Block) => boolean) {
  const under = (b: Block) => (lifted(b) ? undefined : groupIn(b, groups));
  const grouped = groups.map(({ id, name }): Block => {
    const parts = blocks.filter((b) => under(b) === id);
    const empty = !blocks.some((b) => groupIn(b, groups) === id);
    return { id, rows: rowsOf(parts), parts, heading: { kind: "group", name, empty } };
  });
  return { grouped, rest: blocks.filter((b) => under(b) === undefined) };
}

/** The id of the block with the workspaces that are folded away while idle. */
export const IDLE = "idle";

/** The list with the blocks `away` under one line at its end, when there are any. */
export const withIdle = (blocks: readonly Block[], away: readonly Block[]): readonly Block[] =>
  away.length === 0
    ? blocks
    : [...blocks, { id: IDLE, rows: rowsOf(away), parts: away, heading: { kind: "idle", name: "" } }];

/**
 * The row with only the sessions `shows` says of those listed under one, and each that one of them stands under. A group
 * or split counts all of its own in its row, so it keeps them.
 */
function kept(row: WorkspaceEntry, shows: (session: SessionEntry) => boolean): WorkspaceEntry {
  const has = (s: SessionEntry): boolean =>
    shows(s) || row.sessions.some((under) => under.startedBy === s.id && has(under));
  const [lead, other] = topsOf(row.sessions);
  return other ? row : { ...row, sessions: row.sessions.filter((s) => s === lead || has(s)) };
}

/**
 * The blocks with only the rows that have a session `shows` says, and only the headings that then head some, or that
 * `stays` says.
 */
export const some = (
  blocks: readonly Block[],
  shows: (session: SessionEntry) => boolean,
  stays: (heading: Block) => boolean,
): Block[] =>
  blocks.flatMap((b) => {
    if (!b.parts) {
      if (!b.rows.some((r) => r.sessions.some(shows))) return [];
      return [{ ...b, rows: b.rows.map((r) => kept(r, shows)) }];
    }
    const parts = some(b.parts, shows, stays);
    return parts.length > 0 || stays(b) ? [{ ...b, parts, rows: rowsOf(parts) }] : [];
  });

/** The workspaces that no folded heading hides, which the keys go by. */
export const listed = (blocks: readonly Block[], folded: ReadonlySet<string>): WorkspaceEntry[] =>
  blocks.flatMap((b) => {
    if (b.heading && folded.has(b.id)) return [];
    return b.parts ? listed(b.parts, folded) : b.rows;
  });

/** What a session's row says under the headings `over` it: where it is, less what they say already. */
function saidOf(session: SessionEntry, [project, branch]: readonly Block[]): SessionEntry {
  const { at, item, workLeft, ...rest } = session;
  // A session of another repository can share a workspace with one of this.
  if (!project || at?.repository.id !== project.id) return session;
  const onBranch = branch !== undefined && branch.id === `${at.folder}#${at.branch}`;
  const where = [item && `#${item.id}`, onBranch ? undefined : at.branch].filter(Boolean).join(", ");
  return {
    ...rest,
    ...{ at, where },
    ...(item && { item }),
    // The branch's heading has the count for all who work there, and another branch's isn't said here.
    ...(workLeft !== undefined && !onBranch && !at.elsewhere && { workLeft }),
  };
}

export function said(row: WorkspaceEntry, over: readonly Block[]): WorkspaceEntry {
  if (over.length === 0) return row;
  const sessions = row.sessions.map((s) => saidOf(s, over));
  return { ...row, sessions, focus: sessions[row.sessions.indexOf(row.focus)] ?? row.focus };
}
