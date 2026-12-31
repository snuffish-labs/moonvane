// The window's sessions as the Reviews panel follows them. Apart from `runs.ts`, whose code waits for the first review:
// the window reads this as it opens.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { RunningTask } from "@moonvane/core/protocol";
import { createContext } from "react";
import type { ReviewSkills } from "../../shared/review-skills.js";
import type { WatchWaits } from "../chat/ChatColumn.js";
import type { SessionClient } from "../session/session-client.js";
import type { SessionSnapshot } from "../session/session-views.js";

export type PullKey = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** How a run goes: at work, waiting for your answer, over, or stopped before it was done. */
export type RunState = "works" | "waits" | "over" | "stopped";

export type Run = {
  id: string;
  skill: string;
  state: RunState;
  /** Its session runs, so it takes a message. */
  isRunning: boolean;
  /** Since when it is so, in ms since the epoch. */
  since: number;
  /** What works on though its turn is over, such as helpers. */
  goesOn: readonly RunningTask[];
  /** Why it stopped, where that is known. */
  error: string | undefined;
  claude: SessionClient;
};

export type SkillCalls = {
  skills: (pull: PullKey) => Promise<ReviewSkills>;
  /** Answers with the session's id. */
  start: (pull: PullKey, name: string, more: string) => Promise<string>;
  /** Has a run review again, also one whose session stopped. */
  again: (run: Run, message: string) => Promise<void>;
  /** Goes to its session. */
  open: (id: string) => void;
};

export type Started = Pick<SessionSnapshot, "info" | "ring" | "status" | "since">;

/** The window's sessions, and what the Reviews panel asks of it; null where none can start. */
export const SkillRuns = createContext<{
  sessions: readonly Started[];
  client: (id: string) => SessionClient;
  /** Since when each card of a session waits, and what Needs you holds of your answers. */
  waits: (id: string) => WatchWaits;
  calls: SkillCalls;
} | null>(null);
