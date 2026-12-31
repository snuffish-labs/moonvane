// The review skills you started on the pull requests (plan RV3), as the window's sessions have them.

import type { TurnInfo } from "@moonvane/core/protocol";
import { useContext, useEffect, useState } from "react";
import type { SkillRun } from "../../main/sessions/sessions.js";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { awaited } from "../../shared/still-runs.js";
import { groupTurns } from "../chat/turn.js";
import { errorText } from "../error-text.js";
import type { SessionClient } from "../session/session-client.js";
import { samePull } from "./same-pull.js";
import { type PullKey, type Run, type RunState, type SkillCalls, SkillRuns, type Started } from "./skill-runs.js";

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
export const useRuns = (pull: PullKey) => useRunsOn((skill) => skill.pull !== undefined && samePull(skill.pull, pull));

/** The runs whose skill reviews what `isOn` says, the last started of each skill. */
export function useRunsOn(isOn: (skill: SkillRun) => boolean): { runs: readonly Run[]; calls: SkillCalls | null } {
  const all = useContext(SkillRuns);
  if (!all) return { runs: [], calls: null };
  const runs = new Map<string, Run>();
  for (const s of all.sessions) {
    const { id, skill, error } = s.info;
    if (!skill || !isOn(skill)) continue;
    const claude = all.client(id);
    const turn = lastTurn(claude);
    const state = stateOf(s, turn);
    const since = (state === "works" ? turn?.startedAt : turn?.endedAt) ?? s.since;
    const goesOn = isRunning(s) ? awaited(s.info.background) : [];
    runs.set(skill.name, { id, skill: skill.name, state, isRunning: isRunning(s), since, goesOn, error, claude });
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
