import type { SprintFound, SprintName, Team, Work } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";

type SprintTrouble = { text: string; refused: boolean; offline: boolean; noAccess: boolean };

/** A sprint of the followed team as last read: `read` is null until one read worked, `error` says why the latest didn't. */
export type SprintState = {
  read: SprintFound | null;
  /** The sprint you went to; null for the current one. What was read may still be another. */
  wanted: string | null;
  at: string;
  reading: boolean;
  /** `refused`: only a new sign-in helps. `offline`: there is no network. `noAccess`: another team helps. */
  error: SprintTrouble | null;
};

const START: SprintState = { read: null, wanted: null, at: "", reading: true, error: null };

/** The sprint you are at, by its name in the team's list; undefined until a read gave the list. */
export const nameAt = ({ read, wanted }: SprintState): SprintName | undefined =>
  read?.sprints.find((s) => s.id === (wanted ?? read.sprint?.id));

/**
 * The team you follow, and a sprint of it, the current one until you go to another with `goTo`: read when `shown`, again
 * after another team is picked, and when asked with `readNow`. `signed` turns false as `work` starts over for another
 * account, whose sprint is read anew.
 */
export function useSprint(props: {
  bridge: SprintBridge;
  shown: boolean;
  work: Work;
  onError: (message: string) => void;
}) {
  const { bridge, shown, work, onError } = props;
  // Another account's work is read from the start.
  const signed = work.state !== "signed-out" && work.state !== "syncing";
  // undefined until main has said which.
  const [team, setTeam] = useState<Team | null | undefined>(undefined);
  const [state, setState] = useState<SprintState>(START);
  useEffect(
    () => bridge.onTeam(setTeam, (err) => onError(`Couldn't read which team you follow: ${errorText(err)}`)),
    [bridge, onError],
  );
  // Only the latest read counts: one for the team or the account before may answer after it.
  const latest = useRef(0);
  const wanted = useRef<string | null>(null);
  const readNow = useCallback(() => {
    latest.current += 1;
    const turn = latest.current;
    const settle = (next: (was: SprintState) => SprintState) => turn === latest.current && setState(next);
    const failed = (text: string, why: Partial<Omit<SprintTrouble, "text">> = {}) =>
      settle((was) => ({
        ...was,
        reading: false,
        error: { text, refused: false, offline: false, noAccess: false, ...why },
      }));
    setState((was) => ({ ...was, reading: true }));
    // What was read before never replaces what this read brings, whichever answers first.
    bridge.known().then(
      (known) => known && settle((was) => (was.read ? was : { ...was, ...known })),
      (err: unknown) => onError(`Couldn't show the sprint read before: ${errorText(err)}`),
    );
    bridge.read(wanted.current).then(
      (read) => {
        if ("refused" in read) failed(read.refused, { refused: true });
        else if ("offline" in read) failed(read.offline, { offline: true });
        else if ("noAccess" in read) failed(read.noAccess, { noAccess: true });
        else settle((was) => ({ ...was, read, at: new Date().toISOString(), reading: false, error: null }));
      },
      (err: unknown) => failed(errorText(err)),
    );
  }, [bridge, onError]);
  const goTo = useCallback(
    (id: string) => {
      wanted.current = id;
      setState((was) => ({ ...was, wanted: id, error: null }));
      readNow();
    },
    [readNow],
  );
  const followed = team === undefined ? undefined : `${team?.organization}/${team?.id}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another team or account makes what was read stale.
  useEffect(() => {
    latest.current += 1;
    wanted.current = null;
    setState(START);
  }, [signed, followed]);
  const ready = shown && signed && followed !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another team is another sprint.
  useEffect(() => {
    if (ready) readNow();
  }, [ready, followed, readNow]);
  // A new token for the same person shows as their work read without trouble: the sprint it was refused is read again.
  const refused = useRef(false);
  refused.current = ready && state.error?.refused === true;
  useEffect(() => {
    if (refused.current && work.state === "synced" && !work.signInRefused) readNow();
  }, [work, readNow]);
  // What was read knows better: a team in an organization the sign-in doesn't reach is none.
  return {
    ...{ state, team: state.read ? state.read.team : (team ?? null), readNow, signed, goTo },
    /** Whether it is known which team you follow, if any. */
    knowsTeam: state.read !== null || team !== undefined,
  };
}
