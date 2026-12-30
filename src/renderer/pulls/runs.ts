// The review skills you started on the pull requests (plan RV3), as the window's sessions have them.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { groupTurns } from "../chat/turn.js";
import { errorText } from "../error-text.js";
import type { SessionClient } from "../session/session-client.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { samePull } from "./same-pull.js";

type PullKey = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** How a run goes: at work, waiting for your answer, over, or stopped before it was. */
type RunState = "works" | "waits" | "over" | "stopped";

export type Run = {
  id: string;
  skill: string;
  state: RunState;
  /** Since when it is so, in ms since the epoch. */
  since: number;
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

type Started = Pick<SessionSnapshot, "info" | "ring" | "status" | "since">;

/** The window's sessions, and what the Reviews panel asks of it; null where none can start. */
export const SkillRuns = createContext<{
  sessions: readonly Started[];
  client: (id: string) => SessionClient;
  calls: SkillCalls;
} | null>(null);

function stateOf({ info, ring }: Started): RunState {
  if (info.state === "stopped" || info.stoppedAt !== undefined) return "stopped";
  if (ring === "waiting") return "waits";
  // One that runs has yet to get its first message.
  return info.state === "starting" || ring === "working" || info.turns === undefined ? "works" : "over";
}

/** When its turn at work began, which `since` doesn't know after a restart. */
const begunAt = (claude: SessionClient) => {
  const info = groupTurns(claude.getSnapshot().messages).at(-1)?.info;
  return info?.endedAt === undefined ? info?.startedAt : info.endedAt;
};

/** The runs on one pull request, the last started of each skill. */
export function useRuns(pull: PullKey): { runs: readonly Run[]; calls: SkillCalls | null } {
  const all = useContext(SkillRuns);
  if (!all) return { runs: [], calls: null };
  const runs = new Map<string, Run>();
  for (const s of all.sessions) {
    const { id, skill, error } = s.info;
    if (!skill || !samePull(skill.pull, pull)) continue;
    const claude = all.client(id);
    const run = { id, skill: skill.name, state: stateOf(s), since: begunAt(claude) ?? s.since, error, claude };
    runs.set(skill.name, run);
  }
  return { runs: [...runs.values()], calls: all.calls };
}

/** The skills you can start on it, read anew each time the panel opens; null until then. */
export function useSkills(pull: PullKey, calls: SkillCalls | null, isOpen: boolean) {
  const [read, setRead] = useState<{ skills: ReviewSkills } | { error: string } | null>(null);
  const { organization, repositoryId, id } = pull;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again as it opens, not at each draw.
  useEffect(() => {
    if (!isOpen || !calls) return;
    let isCurrent = true;
    calls.skills({ organization, repositoryId, id }).then(
      (skills) => isCurrent && setRead({ skills }),
      (err: unknown) => isCurrent && setRead({ error: `Couldn't read your review skills: ${errorText(err)}` }),
    );
    return () => {
      isCurrent = false;
    };
  }, [isOpen, organization, repositoryId, id]);
  return read;
}
