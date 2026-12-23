// Claude's part in a plan that isn't a file yet: it drafts one from a goal and changes one as
// asked, read-only. No Electron import, so tests run it with only the read-only host's process faked.

import type { PlanDraft } from "@moonvane/core/plan";
import {
  changeOf,
  changeReadRequest,
  draftOf,
  draftReadRequest,
  editedDraftOf,
  type PlanChange,
} from "@moonvane/core/plan-draft";
import { type ReadOnlyRequest, readOnlyReplyOf } from "@moonvane/core/read-only";
import type { Log } from "../app/log.js";

/** Upper bound on a goal or a change the page sends (16 KiB), as on a question to an earlier phase. */
export const MAX_WORDS = 16_384;
/** A goal (256 KiB) comes with what its work item says too: the whole discussion, or a failed build's log. */
export const MAX_GOAL = 262_144;

export type PlanDraftsDeps = {
  /** Asks Claude's read-only host in its own process; `parse` checks its one answer, `signal` stops the process. */
  ask<T>(request: ReadOnlyRequest, parse: (value: unknown) => T, signal: AbortSignal): Promise<T>;
  /** Checks that `cwd` is a folder main handed out (`KnownFolders`). */
  folder(cwd: unknown): string;
  log: Pick<Log, "error">;
};

/** What the user wrote, checked where it enters main. */
function wordsOf(value: unknown, what: string, max = MAX_WORDS): string {
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  if (value.length > max) throw new Error(`${what} is longer than ${max} characters`);
  const words = value.trim();
  if (!words) throw new Error(`${what} is empty`);
  return words;
}

/** Runs the window's one draft or change at a time. */
export class PlanDrafts {
  readonly #deps: PlanDraftsDeps;
  #running: AbortController | null = null;

  constructor(deps: PlanDraftsDeps) {
    this.#deps = deps;
  }

  /** Has Claude read the folder and draft a plan for `goal` (`plan:draft`); null when it was cancelled. */
  async draft(cwd: unknown, goal: unknown): Promise<PlanDraft | null> {
    const words = wordsOf(goal, "The plan's goal", MAX_GOAL);
    const request = draftReadRequest({ cwd: this.#deps.folder(cwd), goal: words });
    return this.#ask(request, "drafting a plan", (output) => draftOf(output, words));
  }

  /** Has Claude change `draft` as `asked` in the user's words (`plan:change`); null when it was cancelled. */
  async change(cwd: unknown, draft: unknown, asked: unknown): Promise<PlanChange | null> {
    const words = wordsOf(asked, "The change to the plan");
    const plan = editedDraftOf(draft);
    if (plan.goal !== null) wordsOf(plan.goal, "The plan's goal", MAX_GOAL);
    const request = changeReadRequest({ cwd: this.#deps.folder(cwd), draft: plan, asked: words });
    return this.#ask(request, "changing a plan", (output) => changeOf(output, plan.goal));
  }

  /** Stops the draft or change under way, if there is one (`plan:draft-cancel`). */
  cancel(): void {
    this.#running?.abort();
  }

  async #ask<T>(request: ReadOnlyRequest, doing: string, parse: (output: unknown) => T): Promise<T | null> {
    // A page that reloaded can't cancel the draft it lost, so a new one takes its place instead of being refused.
    this.cancel();
    const running = new AbortController();
    this.#running = running;
    try {
      return await this.#deps.ask(request, (reply) => parse(readOnlyReplyOf(reply).structuredOutput), running.signal);
    } catch (err) {
      if (running.signal.aborted) return null;
      this.#deps.log.error(`${doing} in ${request.cwd}`, err);
      throw err;
    } finally {
      if (this.#running === running) this.#running = null;
    }
  }
}
