// What waits for you besides pull requests, in the shapes both hosts share (decision 2110): a mention in a discussion, and
// a failed build with why it failed.

/**
 * Text as its author wrote it. The window builds it from allowed elements, never from its HTML.
 * `kept`: the text as Azure DevOps has it, when that names people by their id there and `text` shows them otherwise.
 */
export type RichText = { format: "html" | "markdown"; text: string; kept?: string };

/** `id` is theirs in the organization, to name them by; `avatar` names their picture, as a pull request's author's does. */
export type WorkItemPerson = { name: string; id?: string; avatar?: string; email?: string; you?: true };

export type ItemComment = {
  id: number;
  author: WorkItemPerson;
  text: RichText;
  /** ISO time. */
  created: string;
  edited: boolean;
  /** It names someone, maybe you. */
  mentions?: true;
  mentionsYou?: true;
};

/**
 * A discussion on a work item, an issue or a pull request that mentions you, or on an open item of yours (plans DO8 and
 * GH10), as the sync reads it.
 */
export type ReadDiscussion = {
  organization: string;
  project: string;
  id: number;
  type: string;
  title: string;
  /** Oldest first. */
  comments: ItemComment[];
  /** Who it waits for: you, when you are mentioned and haven't written since; others, when you asked last. */
  waits: "you" | "others" | "nobody";
  /** Who it is with: who wrote that comment, or, when you did, who wrote before you; you, when nobody else has. */
  with: WorkItemPerson;
  /** The comment that says so, its words on one line. */
  comment: { id: number; author: WorkItemPerson; text: string; created: string };
  /** Its page where it lives. */
  url: string;
  /** GitHub alone sends these: its repository's id, and that it is on a pull request. */
  repositoryId?: string;
  pull?: true;
};

export type Discussion = ReadDiscussion & {
  /**
   * The mention that waits for you: `new` when it was written after MoonVane first read them, which Needs you lists until you
   * answer, and `aside` when you said Not now to it. Null when none waits.
   */
  mention: "new" | "old" | "aside" | null;
};

/** Says Not now to the mention that waits in a discussion, or takes that back. */
export type SetAside = { organization: string; id: number; comment: number; aside: boolean };

/** The step a build failed in. `log`: the lines around its errors, and `cut` when there are more. `page`: what its address adds to the build's. */
export type FailedStep = { name: string; log: string; cut: boolean; page: string };

/** A failed build on a branch of your own (plan DO17), the latest of its pipeline there. */
export type FailedBuild = {
  organization: string;
  project: string;
  repositoryId: string;
  repository: string;
  /** 0 for a check GitHub gives no number. */
  id: number;
  pipeline: string;
  branch: string;
  /** Your open pull request it ran for, or null. */
  pull: number | null;
  /** The work items it is for, by number. */
  items: number[];
  commit: string;
  /** ISO time. */
  finished: string;
  /** The build's page where it ran. */
  url: string;
  /** A check that another service ran, whose log only its own page has. */
  elsewhere?: true;
  /** Null when no step failed, such as for a pipeline that couldn't start; else why the step couldn't be read. */
  step: FailedStep | { error: string } | null;
};

/** Why a build failed, as Claude reads its log. `title` follows "The build failed:". */
export type BuildCause = { title: string; why: string };

/** How far Claude's read of a failed build's log is. */
export type CauseState =
  { state: "reading" } | { state: "read"; cause: BuildCause } | { state: "failed"; error: string };

/** A failed build with its cause: null when Claude isn't asked, as with no log or with its code kept from Claude. */
export type ExplainedBuild = FailedBuild & { cause: CauseState | null };
