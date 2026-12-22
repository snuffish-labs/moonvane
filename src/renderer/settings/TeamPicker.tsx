// Settings › Accounts' Your team (plan DO3): the Azure DevOps team whose sprint you follow.

import type { Team, TeamChoice, TeamChoices } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";

const nameOf = (team: Team) => `${team.project} / ${team.name}`;

function aboutOf({ yours }: TeamChoice): string {
  if (!yours) return "You aren't in it";
  if ("error" in yours) return `You are in it. Its sprint couldn't be read: ${yours.error}`;
  if (yours.sprint === null) return "You are in it. Works without sprints";
  return `You are in it. ${yours.sprint}, ${yours.people} ${yours.people === 1 ? "person" : "people"}`;
}

export function TeamRow({ team, picking, onChange }: { team: Team | null; picking: boolean; onChange: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  // Following a team takes away the button that had focus; Change is where to go on from.
  const before = useRef(team?.id);
  useEffect(() => {
    if (team && team.id !== before.current && document.activeElement === document.body) {
      row.current?.querySelector("button")?.focus();
    }
    before.current = team?.id;
  }, [team]);
  return (
    <div ref={row} className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">Your team</span>
        <span className="kd-settings-note">
          {team ? nameOf(team) : "Pick the team whose sprint you follow. You can switch in DevOps at any time."}
        </span>
      </div>
      {team && (
        <Button variant="secondary" aria-expanded={picking} onClick={onChange}>
          {picking ? "Cancel" : "Change"}
        </Button>
      )}
    </div>
  );
}

/** The teams to pick from, while there is one to pick. */
export function TeamList({
  open,
  ...pick
}: {
  open: boolean;
  read: () => Promise<TeamChoices>;
  onFollow: (team: Team) => Promise<void>;
}) {
  return (
    open && (
      <section className="kd-settings-group" aria-label="Teams">
        <Teams {...pick} />
      </section>
    )
  );
}

/** Your teams, and the others once asked for. */
function Teams({ read, onFollow }: { read: () => Promise<TeamChoices>; onFollow: (team: Team) => Promise<void> }) {
  // null while Azure DevOps is asked.
  const [choices, setChoices] = useState<TeamChoices | { error: string } | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(() => {
    setChoices(null);
    read().then(setChoices, (err: unknown) => setChoices({ error: err instanceof Error ? err.message : String(err) }));
  }, [read]);
  useEffect(ask, [ask]);

  if (choices === null || "error" in choices) {
    return (
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-text">
            {choices ? (
              <span className="kd-settings-note kd-settings-error">{choices.error}</span>
            ) : (
              <span className="kd-settings-note">Asking Azure DevOps for the teams…</span>
            )}
          </span>
          {choices && (
            <Button variant="secondary" onClick={ask}>
              Try again
            </Button>
          )}
        </div>
      </div>
    );
  }
  const { teams, failures } = choices;
  const yours = teams.filter((t) => t.yours !== null);
  const shown = everyone || yours.length === 0 ? teams : yours;
  const follow = ({ organization, projectId, project, id, name }: TeamChoice) => {
    setError(null);
    onFollow({ organization, projectId, project, id, name }).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  };
  return (
    <>
      {error && (
        <p className="kd-settings-error" role="alert">
          {error}
        </p>
      )}
      <div className="kd-settings-rows">
        {teams.length === 0 && failures.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">Azure DevOps shows you no teams.</span>
          </div>
        )}
        {shown.map((t, i) => (
          <div key={`${t.organization}/${t.id}`} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{nameOf(t)}</span>
              <span className="kd-settings-note">{aboutOf(t)}</span>
            </div>
            <Button
              variant={i === 0 ? "primary" : "secondary"}
              aria-label={`Follow ${nameOf(t)}`}
              onClick={() => follow(t)}
            >
              Follow
            </Button>
          </div>
        ))}
        {failures.map((f) => (
          <div key={f.organization} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">Couldn't read the teams in {f.organization}</span>
              <span className="kd-settings-note kd-settings-error">{f.error}</span>
            </div>
            <Button variant="secondary" onClick={ask}>
              Try again
            </Button>
          </div>
        ))}
        {shown.length < teams.length && (
          <div className="kd-settings-row">
            <span className="kd-settings-text kd-settings-note">Teams you aren't in can be followed too.</span>
            <Button variant="secondary" onClick={() => setEveryone(true)}>
              Show {teams.length - shown.length} more
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
