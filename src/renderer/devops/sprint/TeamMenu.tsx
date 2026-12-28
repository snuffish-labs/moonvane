// The team in Work's head (board sprint, menu Team): your other teams, or any in Settings.

import type { Team, TeamChoice, TeamChoices } from "@moonvane/azure-devops/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorText } from "../../error-text.js";

const nameOf = (team: Team) => `${team.project} / ${team.name}`;

/** A team's sprint and size; nothing when they couldn't be read, which following it tells. */
function aboutOf(yours: TeamChoice["yours"]): string {
  if (!yours || "error" in yours) return "";
  if (yours.sprint === null) return "Works without sprints";
  return `${yours.sprint}, ${yours.people} ${yours.people === 1 ? "person" : "people"}`;
}

export function TeamMenu(props: {
  team: Team;
  /** What its button says; the team's name without it. */
  name?: string;
  teams: () => Promise<TeamChoices>;
  open: boolean;
  onOpen: (open: boolean) => void;
  onFollow: (team: Team) => void;
  onSettings: () => void;
}) {
  const { team, name = team.name, teams, open, onOpen, onFollow, onSettings } = props;
  // null while Azure DevOps is asked, which starts when the menu opens.
  const [yours, setYours] = useState<{ teams: TeamChoice[]; errors: string[] } | null>(null);
  const read = useRef(false);
  read.current = yours !== null && yours.errors.length === 0;
  useEffect(() => {
    if (!open || read.current) return;
    setYours(null);
    teams().then(
      ({ teams: all, failures }) =>
        setYours({
          teams: all.filter((t) => t.yours !== null),
          errors: failures.map((f) => `Couldn't read the teams in ${f.organization}. ${f.error}`),
        }),
      (err: unknown) => setYours({ teams: [], errors: [errorText(err)] }),
    );
  }, [open, teams]);
  return (
    <Menu open={open} onOpenChange={onOpen}>
      <MenuTrigger className="kd-button kd-work-team" data-variant="quiet" aria-label={`Team: ${nameOf(team)}`}>
        <span>{name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent className="kd-ctx" aria-label="Team" align="start" sideOffset={4}>
        <p className="kd-ctx-title" aria-hidden="true">
          Team
        </p>
        {yours === null && <p className="kd-sprint-menu-note">Asking Azure DevOps for your teams…</p>}
        {yours?.errors.map((e) => (
          <p key={e} className="kd-sprint-menu-note">
            {e}
          </p>
        ))}
        {yours?.teams.map(({ yours: about, ...t }) => (
          <MenuItem
            key={`${t.organization}/${t.id}`}
            className="kd-ctx-item"
            value={`${t.organization}/${t.id}`}
            label={nameOf(t)}
            aria-current={t.id === team.id || undefined}
            onSelect={() => onFollow(t)}
          >
            <span>
              {nameOf(t)}
              <small className="kd-sprint-about">{aboutOf(about)}</small>
            </span>
            {t.id === team.id && <span aria-hidden="true">✓</span>}
          </MenuItem>
        ))}
        <MenuSeparator className="kd-ctx-rule" />
        <MenuItem className="kd-ctx-item" value="settings" onSelect={onSettings}>
          <span>Another team…</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
