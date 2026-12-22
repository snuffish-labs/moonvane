// A session about to start from a work item (plan DO10): the item and its parent, read now, as what home fills in.

import type { FailedBuild, FailedStep, WorkItemDetails, WorkItemKey } from "@moonvane/azure-devops/protocol";
import type { SessionItem } from "../../../main/sessions/sessions.js";
import type { BuildsBridge, ItemsBridge } from "../../../shared/ipc.js";
import { buildPart, type ContextPart, contextOf } from "./context.js";

export type ItemDraft = {
  /** Null for a build of a branch that no item of yours is named in. */
  item: SessionItem | null;
  project: string;
  /** What home asks: "Start #91085". */
  title: string;
  /** The message it starts with, until the user writes another. */
  words: string;
  /** What Claude gets to read; the user can take parts away. */
  parts: ContextPart[];
  /** Where a session from this project started last; null when that isn't known. */
  folder: string | null;
  /** What Azure DevOps wouldn't give, so it isn't among the parts. */
  missing: string[];
};

const firstWords = ({ id, title }: Pick<SessionItem, "id" | "title">) => `Do #${id}, ${title.replace(/[\s.]+$/, "")}.`;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The item's parent with all that is written in it, or why there is none though it has one. */
async function parentOf(
  { organization, related }: WorkItemDetails,
  read: ItemsBridge["read"],
): Promise<{ parent: WorkItemDetails | null; error: string | null }> {
  if ("error" in related) return { parent: null, error: `What it belongs to couldn't be read: ${related.error}` };
  if (!related.parent) return { parent: null, error: null };
  const { id } = related.parent;
  return read({ organization, id }).then(
    (parent) => ({ parent, error: null }),
    (err: unknown) => ({ parent: null, error: `#${id}, which it belongs to, couldn't be read: ${errorText(err)}` }),
  );
}

/** Reads the item for a session to start from; rejects when it can't be read. */
export async function draftFrom(key: WorkItemKey, items: Pick<ItemsBridge, "read" | "start">): Promise<ItemDraft> {
  const details = await items.read(key);
  const { organization, id, project, title, comments, pulls } = details;
  const item = { organization, id, project, title };
  const [{ parent, error }, { folder, discussions }] = await Promise.all([
    parentOf(details, items.read),
    items.start(item),
  ]);
  const missing = [
    ...(error ? [error] : []),
    ...(discussions && "error" in comments ? [`The discussion couldn't be read: ${comments.error}`] : []),
    ...pulls.flatMap((p) => ("error" in p ? [`Pull request !${p.id} couldn't be read: ${p.error}`] : [])),
  ];
  return {
    item,
    project,
    title: `Start #${id}`,
    words: firstWords(item),
    folder,
    missing,
    parts: contextOf(details, parent, discussions),
  };
}

/** Reads a failed build's log, and the item its branch names if it is one of yours, for a session that fixes it. */
export async function draftFromBuild(
  build: FailedBuild,
  key: WorkItemKey | null,
  items: Pick<ItemsBridge, "read" | "start">,
  builds: BuildsBridge,
): Promise<ItemDraft> {
  const { organization, project, branch } = build;
  const [{ folder, discussions }, from] = await Promise.all([
    items.start({ organization, project }),
    key ? draftFrom(key, items) : null,
  ]);
  const missing = [...(from?.missing ?? [])];
  let why = discussions ? "which failed before a step ran" : "without its log, as Settings say";
  let log: FailedStep | null = null;
  try {
    if (discussions) log = await builds.log(build);
  } catch (err) {
    missing.push(`The build's log couldn't be read: ${errorText(err)}`);
    why = "without its log";
  }
  return {
    item: from?.item ?? null,
    project,
    title: "Fix the build",
    words: `The build on ${branch} failed. Find the cause, fix it, and run what failed again.`,
    folder,
    parts: [buildPart(build, log, why), ...(from?.parts ?? [])],
    missing,
  };
}
