import type { WorkSearch } from "@moonvane/azure-devops/protocol";
import type { CameFrom } from "../window/came-from.js";
import type { Editing } from "./item/Edit.js";
import type { Draft } from "./item/Reply.js";
import type { OpenItem } from "./item/WorkItemPage.js";

/** Where you are in a sprint. */
export type Place = {
  /** The team and its sprint: teams in one project share their sprints. */
  sprint: string | null;
  picked: string | null;
  /** What is done shows in the list. */
  doneShown: boolean;
  /** The board's columns you folded (true) or opened, by name. */
  folds: Readonly<Record<string, boolean>>;
  /** The board's columns whose items without tasks show under their line, by name. */
  bareShown: readonly string[];
  /** The picked task shows beside the board, since you clicked one. */
  besideShown: boolean;
};
export const START: Place = {
  sprint: null,
  picked: null,
  doneShown: false,
  folds: {},
  bareShown: [],
  besideShown: false,
};

/** What All items looks for, and the row last moved to, by its item's key. */
export type AllAt = WorkSearch & { picked: string | null };

/**
 * The run last moved to in Pipelines, by `runKey`, whether its page shows in place of the list, and whether what passed
 * long ago shows.
 */
export type RunsAt = { picked: string | null; open: boolean; oldShown: boolean };

export const threadKey = (d: { organization: string; id: number }) => `${d.organization}/${d.id}`;

/** The view's tabs. */
export type DevOpsTab = "work" | "sprint" | "threads" | "all" | "pipelines";
export const TAB_NAMES: Record<DevOpsTab, string> = {
  work: "My work",
  sprint: "Sprint",
  threads: "Threads",
  all: "All items",
  pipelines: "Pipelines",
};

/**
 * Work's tab and the item open over it, where you are in its sprint and in All items, and the discussion picked in
 * Threads and what you are writing to each item and in its texts, by `threadKey`.
 */
export type DevOpsAt = {
  tab: DevOpsTab;
  /** The item whose page shows in place of the list, last, after those it was opened from. */
  open: readonly OpenItem[];
  /** The row picked in My work, and the failed build whose row is unfolded there, by key. */
  picked: string | null;
  unfolded: string | null;
  /** What the first of them was opened from, when that was a pull request; null for the tab. */
  from: CameFrom | null;
  /** The link that gets the focus, as you came back to it: a pull request by its number, or a written one's address. */
  linked: number | string | null;
  place: Place;
  thread: string | null;
  all: AllAt;
  pipelines: RunsAt;
  drafts: Readonly<Record<string, Draft | undefined>>;
  edits: Readonly<Record<string, Editing | undefined>>;
};
export const DEVOPS_START: DevOpsAt = {
  tab: "work",
  open: [],
  picked: null,
  unfolded: null,
  from: null,
  linked: null,
  place: START,
  thread: null,
  all: { words: "", order: "created", done: false, picked: null },
  pipelines: { picked: null, open: false, oldShown: false },
  drafts: {},
  edits: {},
};
