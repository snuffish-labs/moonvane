import type { SprintRead, Team } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import { errorText } from "../../window/actions.js";

/** The followed team's sprint as last read: `read` is null until one read worked, `error` says why the latest didn't. */
export type SprintState = {
  read: Exclude<SprintRead, { refused: string }> | null;
  at: string;
  reading: boolean;
  /** `refused`: only a new sign-in helps. */
  error: { text: string; refused: boolean } | null;
};

const START: SprintState = { read: null, at: "", reading: true, error: null };

/**
 * The team you follow, and its sprint: read when `shown`, again after another team is picked, and when asked with
 * `readNow`. `signed` turns false between two sign-ins, and one account's sprint isn't kept for the next.
 */
export function useSprint(props: {
  bridge: SprintBridge;
  shown: boolean;
  signed: boolean;
  onError: (message: string) => void;
}) {
  const { bridge, shown, signed, onError } = props;
  // undefined until main has said which.
  const [team, setTeam] = useState<Team | null | undefined>(undefined);
  const [state, setState] = useState<SprintState>(START);
  useEffect(
    () => bridge.onTeam(setTeam, (err) => onError(`Couldn't read which team you follow: ${err.message}`)),
    [bridge, onError],
  );
  // Only the latest read counts: one for the team or the account before may answer after it.
  const latest = useRef(0);
  const readNow = useCallback(() => {
    latest.current += 1;
    const turn = latest.current;
    const settle = (next: (was: SprintState) => SprintState) => turn === latest.current && setState(next);
    const failed = (text: string, refused: boolean) =>
      settle((was) => ({ ...was, reading: false, error: { text, refused } }));
    setState((was) => ({ ...was, reading: true }));
    bridge.read().then(
      (read) => {
        if ("refused" in read) failed(read.refused, true);
        else settle(() => ({ read, at: new Date().toISOString(), reading: false, error: null }));
      },
      (err: unknown) => failed(errorText(err), false),
    );
  }, [bridge]);
  const followed = team === undefined ? undefined : `${team?.organization}/${team?.id}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another team or account makes what was read stale.
  useEffect(() => {
    latest.current += 1;
    setState(START);
  }, [signed, followed]);
  const ready = shown && signed && followed !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another team is another sprint.
  useEffect(() => {
    if (ready) readNow();
  }, [ready, followed, readNow]);
  // What was read knows better: a team in an organization the sign-in doesn't reach is none.
  return { state, team: state.read ? state.read.team : (team ?? null), readNow };
}
