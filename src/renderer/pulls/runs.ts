// The review skills you started on the pull requests (plan RV3), as the window's sessions have them.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { TurnInfo } from "@moonvane/core/protocol";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { groupTurns } from "../chat/turn.js";
import { errorText } from "../error-text.js";
import type { SessionClient } from "../session/session-client.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { samePull } from "./same-pull.js";

type PullKey = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** How a run goes: at work, waiting for your answer, over, or stopped before it was done. */
type RunState = "works" | "waits" | "over" | "stopped";

export type Run = {
  id: string;
  skill: string;
  state: RunState;
  /** Its session runs, so it takes a message. */
  isRunning: boolean;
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

/** The last turn of its session, whose times `since` doesn't know after a restart. */
const lastTurn = (claude: SessionClient) => groupTurns(claude.getSnapshot().messages).at(-1)?.info ?? undefined;

const isRunning = ({ info }: Started) => info.state !== "stopped" && info.stoppedAt === undefined;

function stateOf(started: Started, turn: TurnInfo | undefined): RunState {
  const { info, ring } = started;
  if (!isRunning(started)) return "stopped";
  if (ring === "waiting") return "waits";
  // One that has run no turn has yet to get its command.
  if (info.state === "starting" || ring === "working" || (info.turns === undefined && !turn?.end)) return "works";
  // You stopped it, it ended in an error, or MoonVane quit under it.
  return info.cut !== undefined || (turn?.end ?? "done") !== "done" ? "stopped" : "over";
}

/** The runs on one pull request, the last started of each skill. */
export function useRuns(pull: PullKey): { runs: readonly Run[]; calls: SkillCalls | null } {
  const all = useContext(SkillRuns);
  if (!all) return { runs: [], calls: null };
  const runs = new Map<string, Run>();
  for (const s of all.sessions) {
    const { id, skill, error } = s.info;
    if (!skill || !samePull(skill.pull, pull)) continue;
    const claude = all.client(id);
    const turn = lastTurn(claude);
    const state = stateOf(s, turn);
    const since = (state === "works" ? turn?.startedAt : turn?.endedAt) ?? s.since;
    runs.set(skill.name, { id, skill: skill.name, state, isRunning: isRunning(s), since, error, claude });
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
